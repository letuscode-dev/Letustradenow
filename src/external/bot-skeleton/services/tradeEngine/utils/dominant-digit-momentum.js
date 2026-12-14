import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';

export const createDominantDigitMomentumStrategy = ({ symbol, longWindow = 100, shortWindow = 20, triggerCount = 2,
    minimumOver = 70, minimumMomentum = 0, duration = 1 }) => {
    const valid = v => v != null && typeof v !== 'boolean' && !(typeof v === 'string' && !v.trim());
    const long = Number(longWindow), short = Number(shortWindow), triggers = Number(triggerCount),
        threshold = Number(minimumOver), momentumThreshold = Number(minimumMomentum);
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market for Dominant Digit Anchor Momentum.');
    if (![longWindow, shortWindow, triggerCount, minimumOver, minimumMomentum].every(valid) ||
        !Number.isInteger(long) || long < 2 || long > 1000 || !Number.isInteger(short) || short < 1 || short > long ||
        !Number.isInteger(triggers) || triggers < 1 || triggers > 7 || !Number.isFinite(threshold) || threshold < 0 || threshold > 100 ||
        !Number.isFinite(momentumThreshold) || momentumThreshold < 0 || momentumThreshold > 100) throw new Error('Invalid momentum window or threshold settings.');
    const market = symbol.trim(), contractDuration = requireTickDuration(duration);
    const interval = /^1HZ\d+V$/.test(market) ? 1 : /^R_\d+$/.test(market) ? 2 : null;
    const tickInterval = current => current === market ? interval : null;
    const denominator = short * long;
    const reset = state => {
        state.digits = []; state.head = 0; state.longCounts = Array(10).fill(0); state.shortCounts = Array(10).fill(0);
        state.lastEpoch = null; state.selected = []; state.overCount = 0; state.overPercent = null; state.reason = 'Collecting historical ticks';
        Object.defineProperty(state, 'rows', { configurable: true, enumerable: true, get() {
            if (state.digits.length < long) return [];
            return Array.from({ length: 7 }, (_, index) => {
                const digit = index + 3, numerator = state.shortCounts[digit] * long - state.longCounts[digit] * short;
                return { digit, long: 100 * state.longCounts[digit] / long, short: 100 * state.shortCounts[digit] / short,
                    momentum: 100 * numerator / denominator, numerator };
            });
        } });
    };
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        initialHistoryTicks: long, latestHistory: true, requireConsecutiveInitialHistory: true, tickInterval,
        dashboardKey: 'dominantMomentumDashboard', dashboardEvent: 'dominant_momentum.dashboard', deferDashboardUpdates: true,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0 }),
        createDetector: () => { const state = { signalId: 0 }; reset(state); return state; },
        evaluate(state, digit, _risk, current, epoch, executable, available) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 || !Number.isInteger(epoch) ||
                (state.lastEpoch !== null && (epoch < state.lastEpoch || (epoch === state.lastEpoch && interval !== null)))) return null;
            state.lastEpoch = epoch;
            const count = state.digits.length;
            if (count >= short) {
                const removed = state.digits[(state.head + count - short) % long];
                state.shortCounts[removed]--;
                if (removed >= 3) state.overCount--;
            }
            if (count === long) {
                state.longCounts[state.digits[state.head]]--;
                state.digits[state.head] = digit;
                state.head = (state.head + 1) % long;
            } else state.digits.push(digit);
            state.longCounts[digit]++; state.shortCounts[digit]++;
            if (digit >= 3) state.overCount++;
            if (state.digits.length < long) { state.reason = 'Collecting historical ticks'; return null; }
            // Insert at most seven candidates directly; equal scores retain ascending digit order.
            const selected = [], scores = [];
            for (let value = 3; value <= 9; value++) {
                const score = state.shortCounts[value] * long - state.longCounts[value] * short;
                if (score <= 0 || 100 * score / denominator < momentumThreshold) continue;
                let position = 0;
                while (position < scores.length && scores[position] >= score) position++;
                if (position < triggers) {
                    scores.splice(position, 0, score); selected.splice(position, 0, value);
                    if (selected.length > triggers) { scores.pop(); selected.pop(); }
                }
            }
            state.selected = selected;
            state.overPercent = 100 * state.overCount / short;
            if (!executable) state.reason = 'Historical or stale tick';
            else if (!available) state.reason = 'Purchase or contract already active';
            else if (state.overPercent < threshold) state.reason = 'Short-term Over 2 percentage below minimum';
            else if (!state.selected.length) state.reason = 'No digits meet the momentum threshold';
            else if (!state.selected.includes(digit)) state.reason = 'Current digit is not a selected trigger';
            else {
                state.reason = 'Selected trigger and short-term percentage meet entry conditions';
                return { tickIndex: ++state.signalId, symbol: market, contractType: 'DIGITOVER', barrier: 2,
                    duration: contractDuration, digit, overPercent: state.overPercent };
            }
            return null;
        },
        reset, recordSkip() {}, recordPurchase: risk => { risk.trades++; },
        onSettlement: state => { state.reason = 'Waiting for the next fresh tick after settlement'; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) throw new Error('Invalid settlement');
            risk.totalProfit = round(risk.totalProfit + outcome.profit);
            if (!Number.isFinite(risk.totalProfit)) throw new Error('Invalid calculated profit.');
            if (outcome.result === 'won') { risk.wins++; risk.stake = risk.initialStake; } else risk.losses++;
        },
        progressEvent: (_state, _risk, tick) => tick.observedLive ? { type: 'matrix_progress' } : null,
        statistics: (risk, state) => ({ rows: state.rows, selected: state.selected, overPercent: state.overPercent,
            reason: state.reason, stake: risk.stake, profit: risk.totalProfit }),
        formatPattern: signal => `Digit ${signal.digit}; short-term Over 2 ${signal.overPercent.toFixed(2)}%`,
        formatJournal: (event, currency) => formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Dominant Digit Anchor Momentum — Over 2'),
    };
};
