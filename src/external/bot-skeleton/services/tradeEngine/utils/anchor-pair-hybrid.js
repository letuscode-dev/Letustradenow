import { createMirrorRiskState } from './mirror-risk';
import { mirrorTickDigit } from './mirror-deriv-stream';
import { formatTradeEventJournal } from './trade-event-journal';

const parity = digit => digit % 2 === 0 ? 'Even' : 'Odd';
const amount = value => value == null || value === '' ? 'unavailable' : String(value);
const summary = (stats, currency) => `Trades: ${stats.trades} | Settled: ${stats.wins + stats.losses} | Wins: ${stats.wins} | Losses: ${stats.losses} | Win rate: ${stats.winRate.toFixed(1)}% | Net profit/loss: ${stats.profit} ${currency}`;

const settlementDigit = outcome => {
    // The current API identifies the actual settlement price as exit_spot.
    // Its string representation may omit trailing zeroes, so apply market precision.
    const exitSpotDigit = mirrorTickDigit(outcome.exitSpot, outcome.signal?.pipSize);
    if (exitSpotDigit !== null) return exitSpotDigit;
    if (typeof outcome.exitTickDisplay === 'string') {
        const text = outcome.exitTickDisplay.trim().replace(/,/g, '');
        if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text[text.length - 1]);
    }
    return mirrorTickDigit(outcome.exitTick, outcome.signal?.pipSize);
};

export const createAnchorPairHybridStrategy = ({ symbol }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    if (!market) throw new Error('Select a market before starting the bot.');
    const clearCycle = detector => {
        detector.window = [];
        detector.cycles = Array.from({ length: 10 }, () => ({ seen: false, follow: null }));
        detector.pendingDigit = null;
    };
    return {
        demoOnly: true, multiMarket: true, skipBusySignals: true, bufferEarlySettlements: true,
        monitorAllContracts: true, prioritizeExecution: true, reportPurchaseBeforeSettlement: true,
        resetOnUnverifiableDisconnect: true, staleBufferedAnalysisOnly: true, capturePrecision: true,
        tickInterval: current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake, maxLosses: 1, profitThreshold: 1 }),
            trades: 0, wins: 0, losses: 0 }),
        createDetector: () => ({ signalId: 0, window: [], cycles: Array.from({ length: 10 }, () => ({ seen: false, follow: null })), pendingDigit: null,
            inTrade: false, awaitFreshTick: false, ignoreThroughEpoch: null }),
        evaluate(detector, digit, _risk, current, timestamp, executable = true, available = true, _receivedAt, pipSize) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 || detector.inTrade) return null;
            if (detector.awaitFreshTick) {
                if (!executable || !available) return null;
                if (detector.ignoreThroughEpoch !== null &&
                    (!Number.isInteger(timestamp) || timestamp <= detector.ignoreThroughEpoch)) return null;
                detector.awaitFreshTick = false;
                detector.ignoreThroughEpoch = null;
            }
            if (detector.pendingDigit !== null) detector.cycles[detector.pendingDigit].follow = parity(digit);
            const cycle = detector.cycles[digit];
            const window = detector.window.slice();
            const parts = window.map(parity);
            let reversal = null;
            if (parts.join(',') === 'Even,Even,Odd,Odd') reversal = 'Even';
            if (parts.join(',') === 'Odd,Odd,Even,Even') reversal = 'Odd';
            const follow = cycle.follow;
            let reason;
            if (!cycle.seen) reason = 'First anchor; waiting for its next tick';
            else if (window.length < 4) reason = 'Fewer than four preceding ticks';
            else if (!reversal) reason = 'No two-pair reversal pattern';
            else if (!follow || reversal !== follow) reason = 'Follow-through and reversal signals disagree';
            else if (!executable) reason = 'Historical or stale tick';
            else if (!available) reason = 'A contract is pending or the connection is paused';
            else reason = 'Signals agree';
            const entryPassed = reason === 'Signals agree';
            const signal = { tickIndex: ++detector.signalId, entryPassed, reason, window, follow, reversal,
                lastDigit: digit, pipSize, contractType: entryPassed ? `DIGIT${reversal.toUpperCase()}` : undefined };
            cycle.seen = true;
            cycle.follow = null;
            detector.pendingDigit = digit;
            if (entryPassed) detector.inTrade = true;
            detector.window.push(digit);
            if (detector.window.length > 4) detector.window.shift();
            return signal;
        },
        reset: clearCycle,
        recordSkip() {},
        recordPurchase: state => { state.trades += 1; },
        applySettlement(state, settlement, round) {
            if (!settlement || !['won', 'lost'].includes(settlement.result) || !Number.isFinite(settlement.profit) ||
                (settlement.result === 'won' && settlement.profit < 0) || (settlement.result === 'lost' && settlement.profit >= 0)) {
                throw new Error('A confirmed settlement with a consistent profit is required.');
            }
            state.totalProfit = round(state.totalProfit + settlement.profit);
            if (!Number.isFinite(state.totalProfit)) throw new Error('Invalid calculated profit');
            if (settlement.result === 'won') state.wins += 1;
            else state.losses += 1;
            state.stake = state.initialStake;
        },
        onSettlement(detector, _risk, outcome) {
            clearCycle(detector);
            detector.inTrade = false;
            detector.awaitFreshTick = true;
            const epoch = outcome?.exitTime;
            detector.ignoreThroughEpoch = epoch != null && epoch !== '' && Number.isInteger(Number(epoch)) && Number(epoch) >= 0
                ? Number(epoch) : null;
        },
        statistics: state => ({ trades: state.trades, wins: state.wins, losses: state.losses, profit: state.totalProfit,
            winRate: state.wins + state.losses ? 100 * state.wins / (state.wins + state.losses) : 0 }),
        formatPattern: signal => `${signal.reversal} after anchor ${signal.lastDigit}`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal') {
                const action = event.status === 'submitted' ? `BUY REQUESTED ${event.reversal}` : 'SKIP';
                return { message: `Anchor Pair Hybrid | ${action} | Market: ${event.symbol} | Anchor: ${event.lastDigit} | Previous four: ${event.window.length ? event.window.join(', ') : 'unavailable'} | Follow-through: ${event.follow || 'unavailable'} | Reversal: ${event.reversal || 'unavailable'} | Reason: ${event.reason || (event.status === 'submitted' ? 'Signals agree' : event.status)}`,
                    className: event.status === 'submitted' ? 'journal__text' : 'journal__text--warn' };
            }
            if (event.type === 'purchase') {
                return { message: `Anchor Pair Hybrid | CONTRACT BOUGHT | ID: ${event.contractId} | ${event.signal.contractType === 'DIGITEVEN' ? 'Even' : 'Odd'} | Stake: ${amount(event.stake)} ${currency} | Quoted payout: ${amount(event.quotedPayout)} ${currency} | ${summary(event.statistics, currency)}`, className: 'journal__text--success' };
            }
            if (event.type === 'settlement') {
                return { message: `Anchor Pair Hybrid | ${event.result.toUpperCase()} | ID: ${event.contract_id} | Stake: ${amount(event.stake)} ${currency} | Quoted payout: ${amount(event.quotedPayout)} ${currency} | Settlement digit: ${amount(settlementDigit(event))} | Net profit/loss: ${event.profit} ${currency} | ${summary(event.statistics, currency)}`,
                    className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error' };
            }
            if (event.type === 'stop') return { message: `Anchor Pair Hybrid | STOPPED — ${event.reason} | ${summary(event.statistics, currency)}`, className: 'journal__text--warn' };
            if (event.type === 'countdown_reset') return { message: `Anchor Pair Hybrid | SCAN RESET — ${event.reason} | Market: ${event.symbol}`, className: 'journal__text--warn' };
            return formatTradeEventJournal(event, currency, 'Anchor Pair Hybrid');
        },
    };
};
