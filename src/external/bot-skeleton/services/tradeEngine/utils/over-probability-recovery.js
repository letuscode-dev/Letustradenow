import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

const numberInRange = (value, label, min, max, integer = false) => {
    if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) throw new Error(`${label} is invalid.`);
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) throw new Error(`${label} is invalid.`);
    return n;
};

/** Rolling frequencies of last digits greater than each configured barrier. */
export const createOverProbabilityRecoveryStrategy = ({ symbol, windowSize = 15, entryThreshold = 60, recoveryThreshold = 50, payoutPercent = 95, stopLoss = 0, takeProfit = 0, duration = 1, entryBarrier = 2, recoveryBarrier = 4 }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    if (!market) throw new Error('Select a market before starting Over Probability Recovery.');
    const size = numberInRange(windowSize, 'Tick window (1–1000)', 1, 1000, true);
    const entry = numberInRange(entryThreshold, 'Entry percentage (0–100)', 0, 100);
    const recovery = numberInRange(recoveryThreshold, 'Recovery percentage (0–100)', 0, 100);
    const ticks = numberInRange(duration, 'Duration in ticks (1–10)', 1, 10, true);
    const entryDigit = numberInRange(entryBarrier, 'Entry Over barrier (0–8)', 0, 8, true);
    const recoveryDigit = numberInRange(recoveryBarrier, 'Recovery Over barrier (0–8)', 0, 8, true);
    const payout = numberInRange(payoutPercent, 'Estimated net payout percentage', Number.MIN_VALUE, Number.MAX_VALUE);
    const lossLimit = numberInRange(stopLoss, 'Stop loss', 0, Number.MAX_VALUE);
    const profitLimit = numberInRange(takeProfit, 'Take profit', 0, Number.MAX_VALUE);
    const stopReasonFor = total => lossLimit > 0 && total <= -lossLimit ? 'Stop loss reached'
        : profitLimit > 0 && total >= profitLimit ? 'Take profit reached' : null;
    const tickInterval = current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null;
    const signalForWindow = (detector, risk) => {
        if (detector.length < size) return null;
        const entryPercent = 100 * detector.entryCount / size;
        const recoveryPercent = 100 * detector.recoveryCount / size;
        const barrier = risk.recovery ? recoveryDigit : entryDigit;
        const probability = risk.recovery ? recoveryPercent : entryPercent;
        const threshold = risk.recovery ? recovery : entry;
        if (probability < threshold) return null;
        return { tickIndex: ++detector.signalId, contractType: 'DIGITOVER', barrier, duration: ticks,
            recovery: risk.recovery, probability, threshold, entryPercent, recoveryPercent, windowSize: size,
            timestamp: detector.lastTimestamp, symbol: market };
    };

    return {
        multiMarket: true, skipBusySignals: true, bufferEarlySettlements: true,
        monitorAllContracts: true, prioritizeExecution: true, reportPurchaseBeforeSettlement: true,
        resetOnUnverifiableDisconnect: true, staleBufferedAnalysisOnly: true, suppressSignalJournal: true,
        initialHistoryTicks: tickInterval(market) === null ? 0 : size - 1,
        settlementPollMs: 1500,
        tickInterval,
        createRisk: settings => {
            const risk = createMirrorRiskState({ stake: settings.stake, maxLosses: 1, profitThreshold: 1 });
            if (!Number.isFinite(risk.initialStake + risk.initialStake * 100 / payout)) {
                throw new Error('Estimated net payout percentage produces an invalid recovery stake.');
            }
            return { ...risk, recovery: false, trades: 0, wins: 0, losses: 0 };
        },
        createDetector: () => ({ digits: Array(size), length: 0, next: 0, entryCount: 0, recoveryCount: 0, signalId: 0,
            lastTimestamp: null, lastReceivedAt: null, lastTickLive: false }),
        evaluate(detector, digit, risk, current, timestamp, executable = true, available = true, receivedAt = Date.now()) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9) return null;
            detector.lastTimestamp = timestamp;
            detector.lastReceivedAt = receivedAt;
            detector.lastTickLive = executable;
            if (detector.length === size) {
                const old = detector.digits[detector.next];
                if (old > entryDigit) detector.entryCount -= 1;
                if (old > recoveryDigit) detector.recoveryCount -= 1;
            } else detector.length += 1;
            detector.digits[detector.next] = digit;
            detector.next = (detector.next + 1) % size;
            if (digit > entryDigit) detector.entryCount += 1;
            if (digit > recoveryDigit) detector.recoveryCount += 1;
            // Keep the rolling counts current during an open contract or
            // history replay without creating signals that cannot be bought.
            if (!executable || !available) return null;
            return signalForWindow(detector, risk);
        },
        reset(detector) {
            detector.length = 0;
            detector.next = 0;
            detector.entryCount = 0;
            detector.recoveryCount = 0;
            detector.lastTimestamp = null;
            detector.lastReceivedAt = null;
            detector.lastTickLive = false;
        },
        invalidateLiveTick: detector => { detector.lastTickLive = false; },
        recordSkip() {},
        recordPurchase(risk) { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) {
                throw new Error('A confirmed settlement with a consistent profit is required.');
            }
            const total = round(risk.totalProfit + outcome.profit);
            const totalLoss = Math.max(0, round(risk.totalLoss - outcome.profit));
            const stopReason = stopReasonFor(total);
            // Target the outstanding loss plus the estimated profit on the
            // initial stake. Use actual settled profit to reduce the debt.
            const nextStake = !stopReason && totalLoss > 0 ? round(risk.initialStake + totalLoss * 100 / payout) : risk.initialStake;
            if (!Number.isFinite(total) || !Number.isFinite(totalLoss) || !Number.isFinite(nextStake) || nextStake <= 0) {
                throw new Error('Invalid calculated profit or recovery stake.');
            }
            risk.totalProfit = total;
            risk.totalLoss = totalLoss;
            if (outcome.result === 'won') risk.wins += 1;
            else risk.losses += 1;
            risk.recovery = totalLoss > 0;
            risk.stake = nextStake;
            if (stopReason) { risk.stopped = true; risk.stopReason = stopReason; }
        },
        afterSettlement(detector, risk, outcome) {
            const interval = tickInterval(market);
            const exitTime = outcome?.exitTime;
            const entryTime = outcome?.signal?.timestamp;
            const age = Date.now() - detector.lastReceivedAt;
            // A signal from before the contract's exit cannot describe the
            // current window. Never reuse historical, stale or unverified ticks.
            if (interval === null || !detector.lastTickLive || detector.lastReceivedAt == null ||
                !Number.isInteger(detector.lastTimestamp) || exitTime == null || exitTime === '' ||
                !Number.isInteger(Number(exitTime)) || detector.lastTimestamp < Number(exitTime) ||
                !Number.isInteger(entryTime) || detector.lastTimestamp <= entryTime ||
                age < 0 || age >= interval * 1000) return null;
            return signalForWindow(detector, risk);
        },
        statistics: risk => ({ trades: risk.trades, wins: risk.wins, losses: risk.losses, profit: risk.totalProfit }),
        formatPattern: signal => `Over ${signal.barrier}: ${signal.probability.toFixed(2)}% over ${signal.windowSize} ticks`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal' && event.status === 'submitted') return {
                message: `Over Probability Recovery | BUY REQUESTED | Market: ${event.symbol} | ${event.recovery ? 'Recovery' : 'Entry'} Over ${event.barrier} | Entry Over ${entryDigit}: ${event.entryPercent.toFixed(2)}% (minimum ${entry}%) | Recovery Over ${recoveryDigit}: ${event.recoveryPercent.toFixed(2)}% (minimum ${recovery}%) | Window: ${event.windowSize} ticks | Duration: ${event.duration} ticks | Stake: ${event.stake} ${currency} | Estimated recovery net payout: ${payout}% | Stop loss: ${lossLimit || 'off'} | Take profit: ${profitLimit || 'off'}`,
                className: 'journal__text',
            };
            if (event.type === 'purchase') return {
                message: `Over Probability Recovery | CONTRACT BOUGHT | Market: ${event.signal.symbol} | ID: ${event.contractId} | ${event.signal.recovery ? 'Recovery' : 'Entry'} Over ${event.signal.barrier} | Duration: ${event.duration} ticks | Stake: ${event.stake} ${currency}`,
                className: 'journal__text--success',
            };
            if (event.type === 'settlement') {
                const stopReason = stopReasonFor(event.totalProfit);
                return {
                    message: `Over Probability Recovery | ${event.result.toUpperCase()} | ID: ${event.contract_id} | Over ${event.signal.barrier} | Profit/loss: ${event.profit} ${currency} | Unrecovered loss: ${event.totalLoss} ${currency} | ${stopReason ? `Stopping: ${stopReason}` : `Next mode: ${event.totalLoss > 0 ? `Recovery Over ${recoveryDigit}` : `Entry Over ${entryDigit}`} | Next stake: ${event.nextStake} ${currency}`}`,
                    className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error',
                };
            }
            return formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Over Probability Recovery');
        },
    };
};
