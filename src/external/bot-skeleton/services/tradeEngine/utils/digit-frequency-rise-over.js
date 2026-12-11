import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';

export const createDigitFrequencyRiseOverStrategy = ({ symbol, windowSize = 1000, duration = 1 }) => {
    const size = Number(windowSize);
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market for Digit Frequency Rise Over 2.');
    if (windowSize == null || typeof windowSize === 'boolean' || (typeof windowSize === 'string' && !windowSize.trim()) ||
        !Number.isInteger(size) || size < 2 || size > 1000) throw new Error('Tick window must be an integer from 2 to 1000.');
    const market = symbol.trim();
    const contractDuration = requireTickDuration(duration);
    const tickInterval = current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null;
    const reset = state => {
        state.digits = [];
        state.head = 0;
        state.counts = Array(10).fill(0);
        state.lastDigit = null;
        state.lastEpoch = null;
    };
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        initialHistoryTicks: size, latestHistory: true, requireConsecutiveInitialHistory: true, tickInterval,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0, recovery: false }),
        createDetector: () => { const state = { signalId: 0 }; reset(state); return state; },
        evaluate(state, digit, risk, current, epoch, executable, available) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 || !Number.isInteger(epoch) ||
                (state.lastEpoch !== null && epoch <= state.lastEpoch)) return null;
            const previous = state.lastDigit;
            state.lastDigit = digit;
            state.lastEpoch = epoch;
            if (state.digits.length < size) state.digits.push(digit);
            else {
                state.counts[state.digits[state.head]] -= 1;
                state.digits[state.head] = digit;
                state.head = (state.head + 1) % size;
            }
            state.counts[digit] += 1;
            if (state.digits.length < size || previous === null || !executable || !available ||
                state.counts[previous] >= state.counts[digit]) return null;
            return { tickIndex: ++state.signalId, symbol: market, previousDigit: previous, currentDigit: digit,
                previousPercent: 100 * state.counts[previous] / size, currentPercent: 100 * state.counts[digit] / size,
                contractType: 'DIGITOVER', barrier: risk.recovery ? 3 : 2, duration: contractDuration };
        },
        reset,
        recordSkip() {},
        recordPurchase: risk => { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) throw new Error('Invalid settlement');
            risk.totalProfit = round(risk.totalProfit + outcome.profit);
            risk.recovery = outcome.result === 'lost';
            if (outcome.result === 'won') risk.wins += 1; else risk.losses += 1;
        },
        statistics: risk => ({ trades: risk.trades, wins: risk.wins, losses: risk.losses, profit: risk.totalProfit }),
        formatPattern: signal => `Digit ${signal.previousDigit}: ${signal.previousPercent.toFixed(2)}% < digit ${signal.currentDigit}: ${signal.currentPercent.toFixed(2)}%`,
        formatJournal: (event, currency) => {
            const entry = formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Digit Frequency Rise Over 2');
            if (event.type === 'purchase') entry.message = entry.message.replace('Digit Differs barrier:', 'Digit Over barrier:');
            return entry;
        },
    };
};
