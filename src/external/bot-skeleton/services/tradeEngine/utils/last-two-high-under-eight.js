import { mirrorTickDigit } from './mirror-deriv-stream';
import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

const value = item => item == null || item === '' ? 'unavailable' : String(item);
const isDigit = digit => Number.isInteger(digit) && digit >= 0 && digit <= 9;

const settlementDigit = outcome => {
    const readDigit = price => typeof price === 'string' && !price.trim()
        ? null : mirrorTickDigit(price, outcome?.signal?.pipSize);
    const exitSpotDigit = readDigit(outcome?.exitSpot);
    if (exitSpotDigit !== null) return exitSpotDigit;
    if (typeof outcome?.exitTickDisplay === 'string') {
        const text = outcome.exitTickDisplay.trim().replace(/,/g, '');
        if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text[text.length - 1]);
    }
    return readDigit(outcome?.exitTick);
};

const contractSettlementDigit = (contract, signal) => {
    const direct = settlementDigit({
        exitSpot: contract?.exit_spot,
        exitTick: contract?.exit_tick,
        exitTickDisplay: contract?.exit_tick_display_value,
        signal,
    });
    if (direct !== null) return direct;
    const time = contract?.exit_spot_time ?? contract?.exit_tick_time;
    const last = contract?.tick_stream?.[contract.tick_stream.length - 1];
    if (time == null || time === '' || last?.epoch == null || last.epoch === '' || Number(time) !== Number(last.epoch)) return null;
    return settlementDigit({ exitTick: last.tick, exitTickDisplay: last.tick_display_value, signal });
};

const summary = (stats, currency) =>
    `Trades: ${stats.trades} | Wins: ${stats.wins} | Losses: ${stats.losses} | Win rate: ${stats.winRate.toFixed(1)}% | Net profit/loss: ${stats.profit} ${currency}`;

/**
 * Watches each supplied Volatility market independently. A live high pair
 * (8 or 9 followed by 8 or 9) buys a one-tick Digit Under 8 contract on the
 * market that produced it. The mirror runtime permits one open contract at a
 * time, so later pairs are deliberately skipped until that contract settles.
 */
export const createLastTwoHighUnderEightStrategy = ({ symbols }) => {
    if (!Array.isArray(symbols) || !symbols.length || symbols.some(symbol => typeof symbol !== 'string' || !symbol.trim())) {
        throw new Error('At least one Volatility market is required.');
    }
    const marketSet = new Set(symbols.map(symbol => symbol.trim()));

    return {
        multiMarket: true,
        skipBusySignals: true,
        bufferEarlySettlements: true,
        monitorAllContracts: true,
        prioritizeExecution: true,
        reportPurchaseBeforeSettlement: true,
        resetOnUnverifiableDisconnect: true,
        staleBufferedAnalysisOnly: true,
        capturePrecision: true,
        tickInterval: symbol => (/^1HZ\d+V$/.test(symbol) ? 1 : /^R_\d+$/.test(symbol) ? 2 : null),
        createRisk: settings => ({
            // This fixed-stake bot runs until the user stops it. Its counters
            // are for reporting only; it does not apply a recovery progression.
            ...createMirrorRiskState({
                stake: settings.stake,
                maxLosses: Number.MAX_SAFE_INTEGER,
                profitThreshold: Number.MAX_VALUE,
            }),
            trades: 0,
            wins: 0,
            losses: 0,
        }),
        createDetector: () => ({
            signalId: 0,
            markets: new Map([...marketSet].map(symbol => [symbol, { previousDigit: null }])),
        }),
        evaluate(detector, digit, _risk, symbol, _timestamp, _executable, _available, _receivedAt, pipSize) {
            const market = detector.markets.get(symbol);
            if (!market || !isDigit(digit)) return null;

            const previousDigit = market.previousDigit;
            market.previousDigit = digit;
            if (previousDigit === null || previousDigit <= 7 || digit <= 7) return null;

            return {
                tickIndex: ++detector.signalId,
                previousDigit,
                currentDigit: digit,
                pipSize,
                contractType: 'DIGITUNDER',
                barrier: 8,
                duration: 1,
            };
        },
        reset(detector, symbol) {
            if (symbol) {
                const market = detector.markets.get(symbol);
                if (market) market.previousDigit = null;
                return;
            }
            detector.markets.forEach(market => { market.previousDigit = null; });
        },
        recordSkip() {},
        recordPurchase(risk) {
            risk.trades += 1;
        },
        isSettlementReady: (contract, signal) => contractSettlementDigit(contract, signal) !== null,
        getSettlementDigit: contractSettlementDigit,
        applySettlement(risk, outcome, round) {
            const digit = outcome?.settlementDigit ?? settlementDigit(outcome);
            const won = digit !== null && digit < 8;
            if (digit === null || !['won', 'lost'].includes(outcome?.result) || !Number.isFinite(outcome?.profit) ||
                (won ? outcome.result !== 'won' : outcome.result !== 'lost') ||
                (won ? outcome.profit < 0 : outcome.profit >= 0)) {
                throw new Error('The actual settlement digit, result and profit do not agree.');
            }
            const totalProfit = round(risk.totalProfit + outcome.profit);
            if (!Number.isFinite(totalProfit)) throw new Error('Invalid calculated profit.');
            risk.totalProfit = totalProfit;
            if (won) risk.wins += 1;
            else risk.losses += 1;
            risk.stake = risk.initialStake;
        },
        statistics: risk => ({
            trades: risk.trades,
            wins: risk.wins,
            losses: risk.losses,
            profit: risk.totalProfit,
            winRate: risk.wins + risk.losses ? 100 * risk.wins / (risk.wins + risk.losses) : 0,
        }),
        formatPattern: signal => `Last digits ${signal.previousDigit} → ${signal.currentDigit} → Under 8`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal') {
                const action = event.status === 'submitted' ? 'BUY REQUESTED' : 'SKIPPED';
                return {
                    message: `Two High Digits Under 8 | ${action} | Market: ${event.symbol} | Last digits: ${event.previousDigit} → ${event.currentDigit} | Under 8 | Duration: 1 tick${event.reason ? ` | ${event.reason}` : ''}`,
                    className: event.status === 'submitted' ? 'journal__text' : 'journal__text--warn',
                };
            }
            if (event.type === 'purchase') {
                return {
                    message: `Two High Digits Under 8 | CONTRACT BOUGHT | Market: ${event.signal.symbol} | ID: ${event.contractId} | Last digits: ${event.signal.previousDigit} → ${event.signal.currentDigit} | Under 8 | Duration: 1 tick | Stake: ${value(event.stake)} ${currency} | Quoted payout: ${value(event.quotedPayout)} ${currency} | ${summary(event.statistics, currency)}`,
                    className: 'journal__text--success',
                };
            }
            if (event.type === 'settlement') {
                return {
                    message: `Two High Digits Under 8 | ${event.result.toUpperCase()} | Market: ${event.signal.symbol} | ID: ${event.contract_id} | Under 8 | Settlement digit: ${value(event.settlementDigit ?? settlementDigit(event))} | Net profit/loss: ${event.profit} ${currency} | ${summary(event.statistics, currency)}`,
                    className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error',
                };
            }
            if (event.type === 'stop') {
                return {
                    message: `Two High Digits Under 8 | STOPPED — ${event.reason} | ${summary(event.statistics, currency)}`,
                    className: 'journal__text--warn',
                };
            }
            return formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Two High Digits Under 8');
        },
    };
};
