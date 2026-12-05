import { createMirrorRiskState } from './mirror-risk';
import { mirrorTickDigit } from './mirror-deriv-stream';
import { formatTradeEventJournal } from './trade-event-journal';

const actualDigit = (exitSpot, exitDisplay, exitTick, pipSize) => {
    const spotDigit = typeof exitSpot === 'string' && !exitSpot.trim() ? null : mirrorTickDigit(exitSpot, pipSize);
    if (spotDigit !== null) return spotDigit;
    if (typeof exitDisplay === 'string') {
        const text = exitDisplay.trim().replace(/,/g, '');
        if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text[text.length - 1]);
    }
    return typeof exitTick === 'string' && !exitTick.trim() ? null : mirrorTickDigit(exitTick, pipSize);
};
const contractDigit = (contract, signal) => {
    const direct = actualDigit(contract?.exit_spot, contract?.exit_tick_display_value, contract?.exit_tick, signal?.pipSize);
    if (direct !== null) return direct;
    const time = contract?.exit_spot_time ?? contract?.exit_tick_time;
    const last = contract?.tick_stream?.[contract.tick_stream.length - 1];
    if (time == null || last?.epoch == null || Number(time) !== Number(last.epoch)) return null;
    return actualDigit(null, last.tick_display_value, last.tick, signal?.pipSize);
};
const outcomeDigit = outcome => outcome.settlementDigit ?? actualDigit(outcome.exitSpot, outcome.exitTickDisplay, outcome.exitTick, outcome.signal?.pipSize);
const value = item => item == null || item === '' ? 'unavailable' : String(item);
const freshSide = () => ({ trades: 0, wins: 0, losses: 0, profit: 0 });
const sideName = signal => signal.contractType === 'DIGITOVER' ? 'Over 2' : 'Under 7';
const summaryPart = (name, stats, currency) => `${name}: ${stats.trades} trades | ${stats.winRate.toFixed(1)}% win rate | Net: ${stats.profit} ${currency}`;
const summary = (stats, currency) => [summaryPart('Over 2', stats.over, currency), summaryPart('Under 7', stats.under, currency),
    summaryPart('Combined', stats.combined, currency)].join(' | ');
const withRate = stats => ({ ...stats, winRate: stats.wins + stats.losses ? 100 * stats.wins / (stats.wins + stats.losses) : 0 });

export const createBoundaryBounceStrategy = ({ symbol }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    if (!market) throw new Error('Select a market before starting Boundary Bounce.');
    return {
        multiMarket: true, skipBusySignals: true, bufferEarlySettlements: true,
        monitorAllContracts: true, prioritizeExecution: true, reportPurchaseBeforeSettlement: true,
        resetOnUnverifiableDisconnect: true, staleBufferedAnalysisOnly: true, capturePrecision: true,
        suppressSignalJournal: true,
        tickInterval: current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake, maxLosses: 1, profitThreshold: 1 }),
            over: freshSide(), under: freshSide() }),
        createDetector: () => ({ signalId: 0, window: [] }),
        evaluate(detector, digit, _risk, current, _timestamp, _executable, _available, _receivedAt, pipSize) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9) return null;
            detector.window.push(digit);
            if (detector.window.length > 3) detector.window.shift();
            if (detector.window.length < 3) return null;
            const [first, second, last] = detector.window;
            const over = last === 4 && first <= 3 && second <= 3;
            const under = last === 5 && first >= 6 && second >= 6;
            if (!over && !under) return null;
            return { tickIndex: ++detector.signalId, window: detector.window.slice(), pipSize,
                contractType: over ? 'DIGITOVER' : 'DIGITUNDER', barrier: over ? 2 : 7, duration: 1 };
        },
        reset(detector) { detector.window = []; },
        recordSkip() {},
        recordPurchase(state, signal) { (signal.contractType === 'DIGITOVER' ? state.over : state.under).trades += 1; },
        isSettlementReady: (contract, signal) => contractDigit(contract, signal) !== null,
        getSettlementDigit: contractDigit,
        applySettlement(state, outcome, round) {
            const digit = outcomeDigit(outcome);
            const isOver = outcome.signal.contractType === 'DIGITOVER';
            const wins = isOver ? digit > 2 : digit < 7;
            if (digit === null || (wins ? outcome.result !== 'won' : outcome.result !== 'lost') ||
                !Number.isFinite(outcome.profit) || (wins ? outcome.profit < 0 : outcome.profit >= 0)) {
                throw new Error('The actual settlement digit, result and profit do not agree.');
            }
            const side = isOver ? state.over : state.under;
            const sideProfit = round(side.profit + outcome.profit);
            const totalProfit = round(state.totalProfit + outcome.profit);
            if (!Number.isFinite(sideProfit) || !Number.isFinite(totalProfit)) throw new Error('Invalid calculated profit.');
            side.profit = sideProfit;
            state.totalProfit = totalProfit;
            if (wins) side.wins += 1;
            else side.losses += 1;
            state.stake = state.initialStake;
        },
        statistics: state => ({ over: withRate(state.over), under: withRate(state.under), combined: withRate({
            trades: state.over.trades + state.under.trades, wins: state.over.wins + state.under.wins,
            losses: state.over.losses + state.under.losses, profit: state.totalProfit,
        }) }),
        formatPattern: signal => `${signal.window.join(' → ')} → ${sideName(signal)}`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal' && event.status === 'submitted') {
                return { message: `Boundary Bounce | BUY REQUESTED | Market: ${event.symbol} | Trigger: ${event.window.join(' → ')} | ${sideName(event)} | Stake: ${event.stake} ${currency}`,
                    className: 'journal__text' };
            }
            if (event.type === 'purchase') {
                return { message: `Boundary Bounce | CONTRACT BOUGHT | Market: ${event.signal.symbol} | ID: ${event.contractId} | Trigger: ${event.signal.window.join(' → ')} | ${sideName(event.signal)} | Stake: ${value(event.stake)} ${currency} | Quoted total payout: ${value(event.quotedPayout)} ${currency} | ${summary(event.statistics, currency)}`,
                    className: 'journal__text--success' };
            }
            if (event.type === 'settlement') {
                return { message: `Boundary Bounce | ${event.result.toUpperCase()} | Market: ${event.signal.symbol} | ID: ${event.contract_id} | Trigger: ${event.signal.window.join(' → ')} | ${sideName(event.signal)} | Stake: ${event.stake} ${currency} | Quoted total payout: ${value(event.quotedPayout)} ${currency} | Settlement digit: ${value(outcomeDigit(event))} | Net profit/loss: ${event.profit} ${currency} | ${summary(event.statistics, currency)}`,
                    className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error' };
            }
            if (event.type === 'settlement_details_pending') return { message: `Boundary Bounce | WAITING FOR SETTLEMENT DIGIT | ID: ${event.contractId} | ${event.reason}`, className: 'journal__text--warn' };
            if (event.type === 'stop') return { message: `Boundary Bounce | STOPPED — ${event.reason} | ${summary(event.statistics, currency)}`, className: 'journal__text--warn' };
            return formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Boundary Bounce');
        },
    };
};
