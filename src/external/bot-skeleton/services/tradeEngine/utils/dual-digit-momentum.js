import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';

export const createDualDigitMomentumStrategy = ({ symbol, longWindow = 100, shortWindow = 20, minimumMomentum = 0, duration = 1, tradeDirection = 'BOTH' }) => {
    const valid = value => value != null && typeof value !== 'boolean' && !(typeof value === 'string' && !value.trim());
    const long = Number(longWindow), short = Number(shortWindow), threshold = Number(minimumMomentum);
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market for Dual Digit Momentum.');
    if (!['BOTH', 'OVER', 'UNDER'].includes(tradeDirection)) throw new Error('Choose Both, Over 2 only, or Under 7 only.');
    if (![longWindow, shortWindow, minimumMomentum].every(valid) || !Number.isInteger(long) || long < 2 || long > 1000 ||
        !Number.isInteger(short) || short < 1 || short > long || !Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
        throw new Error('Invalid momentum window or threshold settings.');
    }
    const market = symbol.trim(), contractDuration = requireTickDuration(duration), denominator = short * long;
    const interval = /^1HZ\d+V$/.test(market) ? 1 : /^R_\d+$/.test(market) ? 2 : null;
    const tickInterval = current => current === market ? interval : null;
    const score = (state, digit) => state.shortCounts[digit] * long - state.longCounts[digit] * short;
    const directionEnabled = digit => digit <= 3 ? tradeDirection !== 'OVER' : digit >= 6 && tradeDirection !== 'UNDER';
    const eligible = (state, digit) => {
        const numerator = score(state, digit);
        return directionEnabled(digit) && numerator > 0 && 100 * numerator / denominator >= threshold;
    };
    const reset = state => {
        state.digits = []; state.head = 0; state.longCounts = Array(10).fill(0); state.shortCounts = Array(10).fill(0);
        state.lastEpoch = null; state.reason = 'Collecting historical ticks';
        state.revision = 0; state.rowsRevision = -1; state.cachedRows = [];
    };
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        initialHistoryTicks: long, latestHistory: true, requireConsecutiveInitialHistory: true, tickInterval,
        dashboardKey: 'dualDigitMomentumDashboard', dashboardEvent: 'dual_digit_momentum.dashboard', deferDashboardUpdates: true,
        deferProgressStatistics: true,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0 }),
        createDetector: () => { const state = { signalId: 0 }; reset(state); return state; },
        evaluate(state, digit, _risk, current, epoch, executable, available) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 || !Number.isInteger(epoch) ||
                (state.lastEpoch !== null && (epoch < state.lastEpoch || (epoch === state.lastEpoch && interval !== null)))) return null;
            state.lastEpoch = epoch;
            const count = state.digits.length;
            if (count >= short) state.shortCounts[state.digits[(state.head + count - short) % long]]--;
            if (count === long) {
                state.longCounts[state.digits[state.head]]--;
                state.digits[state.head] = digit;
                state.head = (state.head + 1) % long;
            } else state.digits.push(digit);
            state.longCounts[digit]++; state.shortCounts[digit]++;
            state.revision++;
            if (state.digits.length < long) { state.reason = 'Collecting historical ticks'; return null; }
            if (!executable) state.reason = 'Historical or stale tick';
            else if (!available) state.reason = 'Purchase or contract already active';
            else if (digit === 4 || digit === 5) state.reason = 'Digits 4 and 5 do not trigger trades';
            else if (!directionEnabled(digit)) state.reason = `${digit >= 6 ? 'Over 2' : 'Under 7'} is disabled by the selected trade direction`;
            else {
                const numerator = score(state, digit), momentum = 100 * numerator / denominator;
                if (numerator <= 0 || momentum < threshold) {
                    state.reason = 'Digit momentum does not meet the threshold';
                    return null;
                }
                const isOver = digit >= 6;
                state.reason = `Digit ${digit} qualifies for ${isOver ? 'Over 2' : 'Under 7'}`;
                return { tickIndex: ++state.signalId, symbol: market, contractType: isOver ? 'DIGITOVER' : 'DIGITUNDER',
                    barrier: isOver ? 2 : 7, duration: contractDuration, digit, momentum };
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
                state.cachedRows = state.digits.length < long ? [] : Array.from({ length: 10 }, (_, digit) => ({
                    digit, long: 100 * state.longCounts[digit] / long, short: 100 * state.shortCounts[digit] / short,
                    momentum: 100 * score(state, digit) / denominator, eligible: eligible(state, digit),
                    direction: digit <= 3 ? 'Under 7' : digit >= 6 ? 'Over 2' : null,
                }));
                state.rowsRevision = state.revision;
            }
            return { rows: state.cachedRows, tradeDirection, reason: state.reason, stake: risk.stake, profit: risk.totalProfit };
        },
        formatPattern: signal => `Digit ${signal.digit}; momentum ${signal.momentum.toFixed(2)} percentage points`,
        formatJournal: (event, currency) => {
            const result = formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Dual Digit Momentum — Over 2 & Under 7');
            if (event.type === 'purchase') result.message = result.message.replace('Digit Differs barrier:', `${event.signal.contractType === 'DIGITOVER' ? 'Digit Over' : 'Digit Under'} barrier:`);
            return result;
        },
    };
};
