import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';

export const createSuddenSurgeDiffersStrategy = ({ symbol, windowSize = 10, minimumOccurrences = 3, duration = 1, random = Math.random }) => {
    const size = Number(windowSize);
    const minimum = Number(minimumOccurrences);
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market for Sudden Surge Differs.');
    if (windowSize == null || typeof windowSize === 'boolean' || (typeof windowSize === 'string' && !windowSize.trim()) ||
        !Number.isInteger(size) || size < 1 || size > 500) throw new Error('Window size must be an integer from 1 to 500 ticks per window.');
    if (minimumOccurrences == null || typeof minimumOccurrences === 'boolean' || (typeof minimumOccurrences === 'string' && !minimumOccurrences.trim()) ||
        !Number.isInteger(minimum) || minimum < 1 || minimum > size) throw new Error('Minimum occurrence threshold must be an integer between 1 and the window size.');
    const market = symbol.trim();
    const contractDuration = requireTickDuration(duration);
    const capacity = size * 2;
    const tickInterval = current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null;
    const reset = state => {
        state.digits = [];
        state.head = 0;
        state.olderCounts = Array(10).fill(0);
        state.newerCounts = Array(10).fill(0);
        state.lastEpoch = null;
    };
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        initialHistoryTicks: capacity, latestHistory: true, requireConsecutiveInitialHistory: true, tickInterval,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0 }),
        createDetector: () => { const state = { signalId: 0 }; reset(state); return state; },
        evaluate(state, digit, _risk, current, epoch, executable, available) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 || !Number.isInteger(epoch) ||
                (state.lastEpoch !== null && (epoch < state.lastEpoch || (epoch === state.lastEpoch && tickInterval(current) !== null)))) return null;
            state.lastEpoch = epoch;
            if (state.digits.length < capacity) {
                (state.digits.length < size ? state.olderCounts : state.newerCounts)[digit] += 1;
                state.digits.push(digit);
            } else {
                const oldest = state.digits[state.head];
                const promoted = state.digits[(state.head + size) % capacity];
                state.olderCounts[oldest] -= 1;
                state.olderCounts[promoted] += 1;
                state.newerCounts[promoted] -= 1;
                state.newerCounts[digit] += 1;
                state.digits[state.head] = digit;
                state.head = (state.head + 1) % capacity;
            }
            if (state.digits.length < capacity || !executable || !available) return null;
            let highest = 0;
            const candidates = [];
            for (let value = 0; value < 10; value++) {
                const count = state.newerCounts[value];
                if (state.olderCounts[value] || count < minimum) continue;
                if (count > highest) { highest = count; candidates.length = 0; }
                if (count === highest) candidates.push(value);
            }
            if (!candidates.length) return null;
            const barrier = candidates[Math.floor(random() * candidates.length)];
            return { tickIndex: ++state.signalId, barrier, occurrences: highest, symbol: market,
                contractType: 'DIGITDIFF', duration: contractDuration };
        },
        reset,
        recordSkip() {},
        recordPurchase: risk => { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) throw new Error('Invalid settlement');
            risk.totalProfit = round(risk.totalProfit + outcome.profit);
            if (outcome.result === 'won') risk.wins += 1; else risk.losses += 1;
        },
        statistics: risk => ({ trades: risk.trades, wins: risk.wins, losses: risk.losses, profit: risk.totalProfit }),
        formatPattern: signal => `Digit ${signal.barrier} appeared ${signal.occurrences} times in the latest window and was absent from the older window`,
        formatJournal: (event, currency) => formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Sudden Surge Differs'),
    };
};
