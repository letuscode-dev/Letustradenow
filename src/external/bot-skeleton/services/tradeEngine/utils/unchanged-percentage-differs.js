import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';
import { createRollingDigitFrequency } from './rolling-digit-frequency';

export const createUnchangedPercentageDiffersStrategy = ({ symbol, windowSize = 100, duration = 1 }) => {
    const size = Number(windowSize);
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market for Unchanged Percentage — Digit Differs.');
    if (windowSize == null || typeof windowSize === 'boolean' || (typeof windowSize === 'string' && !windowSize.trim()) ||
        !Number.isInteger(size) || size < 1 || size > 1000) throw new Error('Historical window must be an integer from 1 to 1000 ticks.');
    const market = symbol.trim(), contractDuration = requireTickDuration(duration);
    const interval = /^1HZ\d+V$/.test(market) ? 1 : /^R_\d+$/.test(market) ? 2 : null;
    const tickInterval = current => current === market ? interval : null;
    const progress = Object.freeze({ type: 'matrix_progress' });
    const reset = state => {
        state.window = createRollingDigitFrequency(size); state.lastEpoch = null;
        state.incoming = null; state.outgoing = null; state.previousCount = null; state.currentCount = null;
        state.status = 'Collecting historical ticks';
    };
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        initialHistoryTicks: size, latestHistory: true, historyPageSize: 1000, historyRetryAttempts: 3,
        abortOnHistoryFailure: true, requireConsecutiveInitialHistory: false, tickInterval,
        dashboardKey: 'unchangedPercentageDashboard', dashboardEvent: 'unchanged_percentage.dashboard', deferDashboardUpdates: true,
        deferProgressStatistics: true, coalesceProgressEvents: true,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0 }),
        createDetector: () => { const state = { signalId: 0 }; reset(state); return state; },
        evaluate(state, digit, _risk, current, epoch, executable, available) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 || !Number.isInteger(epoch) ||
                (state.lastEpoch !== null && (epoch < state.lastEpoch || (epoch === state.lastEpoch && interval !== null)))) return null;
            state.lastEpoch = epoch;
            const complete = state.window.ready, before = state.window.counts[digit], removed = state.window.pushFast(digit);
            const ready = complete || state.window.ready;
            state.incoming = digit; state.outgoing = removed;
            state.previousCount = complete ? before : null;
            state.currentCount = ready ? state.window.counts[digit] : null;
            if (!ready) state.status = 'Collecting historical ticks';
            else if (!complete) state.status = 'Waiting for the next tick to compare';
            else if (!executable) state.status = 'Historical or stale tick';
            else if (!available) state.status = 'Purchase or contract already active';
            else if (before !== state.currentCount) state.status = 'Skipped: incoming digit frequency increased';
            else {
                state.status = 'Entry signal submitted: incoming digit frequency unchanged';
                return { tickIndex: ++state.signalId, symbol: market, contractType: 'DIGITDIFF', barrier: digit,
                    duration: contractDuration, digit, outgoing: removed, previousCount: before };
            }
            return null;
        },
        reset, recordSkip() {}, recordPurchase: risk => { risk.trades++; },
        onSettlement: state => { state.status = 'Waiting for the next fresh tick after settlement'; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) throw new Error('Invalid settlement');
            risk.totalProfit = round(risk.totalProfit + outcome.profit);
            if (!Number.isFinite(risk.totalProfit)) throw new Error('Invalid calculated profit.');
            if (outcome.result === 'won') { risk.wins++; risk.stake = risk.initialStake; } else risk.losses++;
        },
        progressEvent: (_state, _risk, tick) => tick.observedLive ? progress : null,
        statistics: (risk, state) => ({ incoming: state.incoming, outgoing: state.outgoing,
            previous: state.previousCount === null ? null : 100 * state.previousCount / size,
            current: state.currentCount === null ? null : 100 * state.currentCount / size,
            status: state.status, reason: state.status, stake: risk.stake, profit: risk.totalProfit }),
        formatPattern: signal => `Digit ${signal.digit} remains at ${signal.previousCount} occurrences after removing digit ${signal.outgoing}`,
        formatJournal: (event, currency) => formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Unchanged Percentage — Digit Differs'),
    };
};
