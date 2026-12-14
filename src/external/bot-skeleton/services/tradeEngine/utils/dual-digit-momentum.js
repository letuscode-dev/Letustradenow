import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';
import { createRollingDigitFrequency } from './rolling-digit-frequency';

export const createDualDigitMomentumStrategy = ({ symbol, windowSize = 100, duration = 1, tradeDirection = 'BOTH' }) => {
    const valid = value => value != null && typeof value !== 'boolean' && !(typeof value === 'string' && !value.trim());
    const size = Number(windowSize);
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market for Dual Digit Momentum.');
    if (!['BOTH', 'OVER', 'UNDER'].includes(tradeDirection)) throw new Error('Choose Both, Over 2 only, or Under 7 only.');
    if (!valid(windowSize) || !Number.isInteger(size) || size < 1 || size > 1000) {
        throw new Error('Historical window must be an integer from 1 to 1000 ticks.');
    }
    const market = symbol.trim(), contractDuration = requireTickDuration(duration);
    const interval = /^1HZ\d+V$/.test(market) ? 1 : /^R_\d+$/.test(market) ? 2 : null;
    const tickInterval = current => current === market ? interval : null;
    const directionEnabled = digit => digit <= 3 ? tradeDirection !== 'OVER' : digit >= 6 && tradeDirection !== 'UNDER';
    const reset = state => {
        state.window = createRollingDigitFrequency(size);
        state.lastEpoch = null; state.reason = 'Collecting historical ticks';
        state.lastIncreasingDigit = null; state.confirmedPair = null;
        state.revision = 0; state.rowsRevision = -1; state.cachedRows = [];
    };
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        initialHistoryTicks: size, latestHistory: true, historyPageSize: 1000, historyRetryAttempts: 3,
        abortOnHistoryFailure: true, requireConsecutiveInitialHistory: false, tickInterval,
        dashboardKey: 'dualDigitMomentumDashboard', dashboardEvent: 'dual_digit_momentum.dashboard', deferDashboardUpdates: true,
        deferProgressStatistics: true,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0 }),
        createDetector: () => { const state = { signalId: 0 }; reset(state); return state; },
        evaluate(state, digit, _risk, current, epoch, executable, available) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 || !Number.isInteger(epoch) ||
                (state.lastEpoch !== null && (epoch < state.lastEpoch || (epoch === state.lastEpoch && interval !== null)))) return null;
            state.lastEpoch = epoch;
            const update = state.window.push(digit);
            state.revision++;
            if (!update.ready) { state.reason = 'Collecting historical ticks'; return null; }
            if (!update.hasComparison) { state.reason = 'Waiting for the next tick to compare'; return null; }
            const difference = state.window.delta(digit), previous = state.lastIncreasingDigit;
            state.confirmedPair = difference > 0 && previous !== null && previous !== digit ? [previous, digit] : null;
            state.lastIncreasingDigit = difference > 0 ? digit : null;
            if (!executable) state.reason = 'Historical or stale tick';
            else if (!available) state.reason = 'Purchase or contract already active';
            else if (difference <= 0) state.reason = 'No digit percentage increased';
            else if (!state.confirmedPair) state.reason = 'Waiting for two distinct consecutive increasing digits';
            else if (digit === 4 || digit === 5) state.reason = 'Digits 4 and 5 do not trigger trades';
            else if (!directionEnabled(digit)) state.reason = `${digit >= 6 ? 'Over 2' : 'Under 7'} is disabled by the selected trade direction`;
            else {
                const isOver = digit >= 6;
                state.reason = `Digits ${previous} and ${digit} increased consecutively; ${digit} qualifies for ${isOver ? 'Over 2' : 'Under 7'}`;
                return { tickIndex: ++state.signalId, symbol: market, contractType: isOver ? 'DIGITOVER' : 'DIGITUNDER',
                    barrier: isOver ? 2 : 7, duration: contractDuration, digit, previousIncreasingDigit: previous, momentum: 100 * difference / size };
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
        statistics: (risk, state) => {
            if (state.rowsRevision !== state.revision) {
                state.cachedRows = !state.window.ready ? [] : Array.from({ length: 10 }, (_, digit) => {
                    const difference = state.window.delta(digit), current = state.window.counts[digit];
                    return { digit, previous: difference === null ? null : 100 * (current - difference) / size,
                        current: 100 * current / size, momentum: difference === null ? null : 100 * difference / size,
                        eligible: directionEnabled(digit) && difference > 0 && state.confirmedPair?.[1] === digit,
                        direction: digit <= 3 ? 'Under 7' : digit >= 6 ? 'Over 2' : null };
                });
                state.rowsRevision = state.revision;
            }
            return { rows: state.cachedRows, tradeDirection, confirmedPair: state.confirmedPair,
                lastIncreasingDigit: state.lastIncreasingDigit, reason: state.reason, stake: risk.stake, profit: risk.totalProfit };
        },
        formatPattern: signal => `Digits ${signal.previousIncreasingDigit} and ${signal.digit} increased consecutively; momentum ${signal.momentum.toFixed(2)} percentage points`,
        formatJournal: (event, currency) => {
            const result = formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Dual Digit Momentum — Over 2 & Under 7');
            if (event.type === 'purchase') result.message = result.message.replace('Digit Differs barrier:', `${event.signal.contractType === 'DIGITOVER' ? 'Digit Over' : 'Digit Under'} barrier:`);
            return result;
        },
    };
};
