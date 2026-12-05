import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

/** Each observed recurrence arms its own countdown, including overlapping ones. */
export const createDigitRecurrenceCountdownStrategy = ({ symbol, recoveryEnabled = 1, payoutPercent = 63,
    recoverySide = 'OVER', recoveryPrediction = 3, conditionSide = 'BELOW', conditionDigit = 5,
    conditionCount = 2, recoveryDuration = 1, maxStake = 0, maxLosses = 0, stopLoss = 0, takeProfit = 0 }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    if (!market) throw new Error('Select a market for Digit Differs.');
    const number = (value, label, min, max = Infinity, integer = false) => {
        if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) throw new Error(`${label} is invalid.`);
        const n = Number(value);
        if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) throw new Error(`${label} is invalid.`);
        return n;
    };
    const enabled = number(recoveryEnabled, 'Recovery enabled (0 or 1)', 0, 1, true) === 1;
    const payout = number(payoutPercent, 'Recovery payout percentage', Number.MIN_VALUE);
    const side = String(recoverySide || '').trim().toUpperCase();
    const comparison = String(conditionSide || '').trim().toUpperCase();
    if (!['OVER', 'UNDER'].includes(side)) throw new Error('Recovery side must be OVER or UNDER.');
    if (!['BELOW', 'ABOVE'].includes(comparison)) throw new Error('Condition side must be BELOW or ABOVE.');
    const prediction = number(recoveryPrediction, 'Recovery prediction', side === 'OVER' ? 0 : 1, side === 'OVER' ? 8 : 9, true);
    const threshold = number(conditionDigit, 'Condition digit', comparison === 'BELOW' ? 1 : 0, comparison === 'BELOW' ? 9 : 8, true);
    const count = number(conditionCount, 'Condition tick count', 1, 50, true);
    const duration = number(recoveryDuration, 'Recovery duration', 1, 10, true);
    const stakeLimit = number(maxStake, 'Maximum stake', 0);
    const lossLimit = number(maxLosses, 'Maximum consecutive losses', 0, Number.MAX_SAFE_INTEGER, true);
    const lossStop = number(stopLoss, 'Stop loss', 0);
    const profitStop = number(takeProfit, 'Take profit', 0);
    const tickInterval = current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null;
    const conditionMet = detector => detector.recent.length === count &&
        detector.recent.every(digit => comparison === 'BELOW' ? digit < threshold : digit > threshold);
    const recoverySignal = (detector, risk) => {
        risk.retryPending = false;
        return { tickIndex: ++detector.signalId, barrier: prediction, contractType: `DIGIT${side}`,
            duration, recovery: true, lastDigit: detector.recent[detector.recent.length - 1], symbol: market,
            timestamp: detector.lastTimestamp };
    };
    return {
        multiMarket: true, skipBusySignals: true, bufferEarlySettlements: true,
        resetOnUnverifiableDisconnect: true,
        monitorAllContracts: true, prioritizeExecution: true, reportPurchaseBeforeSettlement: true,
        staleBufferedAnalysisOnly: true, suppressSignalJournal: true, journalSkippedSignals: true, suppressSubmittedSignalJournal: true,
        tickInterval,
        createRisk: settings => {
            const risk = createMirrorRiskState({ stake: settings.stake, maxLosses: 1, profitThreshold: 1 });
            if (stakeLimit && risk.initialStake > stakeLimit) throw new Error('Initial stake exceeds the maximum stake.');
            if (enabled && !Number.isFinite(risk.initialStake * 100 / payout)) throw new Error('Recovery payout percentage produces an invalid stake.');
            return { ...risk, maxLosses: lossLimit, profitThreshold: profitStop, recovery: false, retryPending: false };
        },
        createDetector: () => ({ index: -1, signalId: 0, lastSeen: Array(10).fill(null), due: new Map(),
            recent: [], lastReceivedAt: null, lastTimestamp: null, lastTickLive: false }),
        evaluate(detector, digit, risk, current, timestamp, executable = true, available = true, receivedAt = Date.now()) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9) return [];
            detector.recent.push(digit);
            if (detector.recent.length > count) detector.recent.shift();
            detector.lastReceivedAt = receivedAt;
            detector.lastTimestamp = timestamp;
            detector.lastTickLive = executable;
            const index = ++detector.index;
            const due = detector.due.get(index) || [];
            detector.due.delete(index);
            const previous = detector.lastSeen[digit];
            if (previous !== null) {
                const elapsed = index - previous;
                const deadline = index + elapsed;
                const countdowns = detector.due.get(deadline) || [];
                countdowns.push({ digit, elapsed });
                detector.due.set(deadline, countdowns);
            }
            detector.lastSeen[digit] = index;
            if (risk.recovery) {
                if (executable && available && (risk.retryPending || conditionMet(detector))) return [recoverySignal(detector, risk)];
                return [];
            }
            return due.map(({ digit: barrier, elapsed }) => ({ tickIndex: ++detector.signalId,
                barrier, elapsed, lastDigit: digit, contractType: 'DIGITDIFF' }));
        },
        reset(detector) {
            detector.index = -1;
            detector.lastSeen.fill(null);
            detector.due.clear();
            detector.recent = [];
            detector.lastReceivedAt = null;
            detector.lastTimestamp = null;
            detector.lastTickLive = false;
        },
        invalidateLiveTick: detector => { detector.lastTickLive = false; },
        recordSkip() {},
        applySettlement(state, settlement, round) {
            if (!settlement || !['won', 'lost'].includes(settlement.result) || !Number.isFinite(settlement.profit) ||
                (settlement.result === 'won' && settlement.profit < 0) || (settlement.result === 'lost' && settlement.profit >= 0)) {
                throw new Error('A confirmed settlement with a consistent profit is required.');
            }
            state.totalProfit = round(state.totalProfit + settlement.profit);
            state.totalLoss = enabled ? Math.max(0, round(state.totalLoss - settlement.profit)) : 0;
            if (settlement.result === 'lost') { state.lossCount += 1; state.inARow += 1; }
            else state.inARow = 0;
            state.recovery = enabled && state.totalLoss > 0;
            state.retryPending = state.recovery && settlement.result === 'lost' && Boolean(settlement.signal?.recovery);
            state.stake = state.recovery ? Math.max(state.initialStake, round(state.totalLoss * 100 / payout)) : state.initialStake;
            if (!Number.isFinite(state.totalProfit) || !Number.isFinite(state.stake) || state.stake <= 0) {
                state.stopped = true; state.stopReason = 'Invalid calculated stake or profit';
            } else if (stakeLimit && state.stake > stakeLimit) {
                state.stopped = true; state.stopReason = 'Maximum stake exceeded';
            } else if (lossLimit && state.inARow >= lossLimit) {
                state.stopped = true; state.stopReason = 'Maximum consecutive losses reached';
            } else if (lossStop && state.totalProfit <= -lossStop) {
                state.stopped = true; state.stopReason = 'Stop loss reached';
            } else if (profitStop && state.totalProfit >= profitStop) {
                state.stopped = true; state.stopReason = 'Take profit reached';
            }
        },
        afterSettlement(detector, risk) {
            if (!risk.recovery || risk.stopped) return null;
            if (risk.retryPending) return recoverySignal(detector, risk);
            const age = Date.now() - detector.lastReceivedAt;
            const fresh = detector.lastReceivedAt !== null && age >= 0 && age < (tickInterval(market) ?? 1) * 1000;
            return fresh && detector.lastTickLive && conditionMet(detector) ? recoverySignal(detector, risk) : null;
        },
        formatPattern: signal => signal.recovery ? `Recovery ${side} ${signal.barrier}` : `Differs ${signal.barrier} after ${signal.elapsed} ticks`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal' && event.status === 'skipped') {
                return { message: `Digit Recurrence Countdown | SKIPPED | Market: ${event.symbol} | Differs ${event.barrier} | ${event.reason}`, className: 'journal__text--warn' };
            }
            if (event.type === 'signal' && event.status === 'submitted') {
                return { message: `Digit Recurrence Countdown | BUY REQUEST SENT — awaiting confirmation | Market: ${event.symbol} | Differs ${event.barrier} | Countdown: ${event.elapsed} ticks | Stake: ${event.stake} ${currency}`, className: 'journal__text' };
            }
            const formatted = formatTradeEventJournal(event, currency, 'Digit Recurrence Countdown');
            if (event.type === 'purchase' && event.signal?.recovery) {
                formatted.message = formatted.message.replace('Digit Differs barrier:', `${side} barrier:`);
            }
            const current = event.symbol || event.signal?.symbol;
            return { ...formatted, message: `${formatted.message}${current ? ` | Market: ${current}` : ''}` };
        },
    };
};
