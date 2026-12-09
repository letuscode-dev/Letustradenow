import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';

export const createFrequencyGroupDiffersStrategy = ({ symbol, windowSize = 1000, duration = 1 }) => {
    const size = Number(windowSize);
    if (typeof symbol !== 'string' || !symbol.trim() || windowSize == null || typeof windowSize === 'boolean' ||
        (typeof windowSize === 'string' && !windowSize.trim()) || !Number.isInteger(size) || size < 1 || size > 1000) {
        throw new Error('Select a market and a history window between 1 and 1000 ticks.');
    }
    const market = symbol.trim();
    const contractDuration = requireTickDuration(duration);
    const clear = state => {
        state.digits = [];
        state.counts = Array(10).fill(0);
        state.groupA = [];
        state.groupB = [];
        state.lastEpoch = null;
    };
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        initialHistoryTicks: size, latestHistory: true, requireConsecutiveInitialHistory: true,
        tickInterval: current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0 }),
        createDetector: () => { const state = { signalId: 0 }; clear(state); return state; },
        evaluate(state, digit, _risk, current, epoch, executable, available) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 ||
                !Number.isInteger(epoch) || (state.lastEpoch !== null && epoch <= state.lastEpoch)) return null;
            state.lastEpoch = epoch;
            state.digits.push(digit);
            state.counts[digit] += 1;
            if (state.digits.length > size) state.counts[state.digits.shift()] -= 1;
            if (state.digits.length < size) return null;
            const ranked = Array.from({ length: 10 }, (_, value) => value)
                .sort((left, right) => state.counts[left] - state.counts[right] || left - right);
            state.groupA = ranked.slice(0, 5);
            state.groupB = ranked.slice(5);
            if (!executable || !available) return null;
            const position = state.groupA.indexOf(digit);
            if (position < 0) return null;
            return { tickIndex: ++state.signalId, trigger: digit, position: position + 1,
                barrier: state.groupB[position], contractType: 'DIGITDIFF', duration: contractDuration };
        },
        reset: clear,
        recordSkip() {},
        recordPurchase: risk => { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) throw new Error('Invalid settlement');
            risk.totalProfit = round(risk.totalProfit + outcome.profit);
            if (outcome.result === 'won') risk.wins += 1; else risk.losses += 1;
        },
        statistics: risk => ({ trades: risk.trades, wins: risk.wins, losses: risk.losses, profit: risk.totalProfit }),
        formatPattern: signal => `Group A digit ${signal.trigger} at position ${signal.position} → Differs ${signal.barrier}`,
        formatJournal: (event, currency) => formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Digit Frequency Group Pairs — Differs'),
    };
};
