import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

const numberInRange = (value, label, min, max, integer = false) => {
    if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) throw new Error(`${label} is invalid.`);
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) throw new Error(`${label} is invalid.`);
    return n;
};

/** Rolling frequencies of last digits greater than 2 and greater than 4. */
export const createOverProbabilityRecoveryStrategy = ({ symbol, windowSize = 15, entryThreshold = 60, recoveryThreshold = 50 }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    if (!market) throw new Error('Select a market before starting Over Probability Recovery.');
    const size = numberInRange(windowSize, 'Tick window (1–1000)', 1, 1000, true);
    const entry = numberInRange(entryThreshold, 'Over 2 percentage (0–100)', 0, 100);
    const recovery = numberInRange(recoveryThreshold, 'Over 4 percentage (0–100)', 0, 100);
    const tickInterval = current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null;

    return {
        multiMarket: true, skipBusySignals: true, bufferEarlySettlements: true,
        monitorAllContracts: true, prioritizeExecution: true, reportPurchaseBeforeSettlement: true,
        resetOnUnverifiableDisconnect: true, staleBufferedAnalysisOnly: true, suppressSignalJournal: true,
        tickInterval,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake, maxLosses: 1, profitThreshold: 1 }),
            recovery: false, trades: 0, wins: 0, losses: 0 }),
        createDetector: () => ({ digits: Array(size), length: 0, next: 0, over2: 0, over4: 0, signalId: 0 }),
        evaluate(detector, digit, risk, current) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9) return null;
            if (detector.length === size) {
                const old = detector.digits[detector.next];
                if (old > 2) detector.over2 -= 1;
                if (old > 4) detector.over4 -= 1;
            } else detector.length += 1;
            detector.digits[detector.next] = digit;
            detector.next = (detector.next + 1) % size;
            if (digit > 2) detector.over2 += 1;
            if (digit > 4) detector.over4 += 1;
            if (detector.length < size) return null;
            const over2Percent = 100 * detector.over2 / size;
            const over4Percent = 100 * detector.over4 / size;
            const barrier = risk.recovery ? 4 : 2;
            const probability = risk.recovery ? over4Percent : over2Percent;
            const threshold = risk.recovery ? recovery : entry;
            if (probability < threshold) return null;
            return { tickIndex: ++detector.signalId, contractType: 'DIGITOVER', barrier, duration: 1,
                recovery: risk.recovery, probability, threshold, over2Percent, over4Percent, windowSize: size };
        },
        reset(detector) {
            detector.length = 0;
            detector.next = 0;
            detector.over2 = 0;
            detector.over4 = 0;
        },
        recordSkip() {},
        recordPurchase(risk) { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) {
                throw new Error('A confirmed settlement with a consistent profit is required.');
            }
            const total = round(risk.totalProfit + outcome.profit);
            if (!Number.isFinite(total)) throw new Error('Invalid calculated profit.');
            risk.totalProfit = total;
            if (outcome.result === 'won') risk.wins += 1;
            else risk.losses += 1;
            // Every loss keeps the bot in recovery; any win returns to entry.
            risk.recovery = outcome.result === 'lost';
            risk.stake = risk.initialStake;
        },
        statistics: risk => ({ trades: risk.trades, wins: risk.wins, losses: risk.losses, profit: risk.totalProfit }),
        formatPattern: signal => `Over ${signal.barrier}: ${signal.probability.toFixed(2)}% over ${signal.windowSize} ticks`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal' && event.status === 'submitted') return {
                message: `Over Probability Recovery | BUY REQUESTED | Market: ${event.symbol} | ${event.recovery ? 'Recovery' : 'Entry'} Over ${event.barrier} | Over 2: ${event.over2Percent.toFixed(2)}% | Over 4: ${event.over4Percent.toFixed(2)}% | Required: ${event.threshold}% | Window: ${event.windowSize} ticks | Stake: ${event.stake} ${currency}`,
                className: 'journal__text',
            };
            if (event.type === 'purchase') return {
                message: `Over Probability Recovery | CONTRACT BOUGHT | Market: ${event.signal.symbol} | ID: ${event.contractId} | ${event.signal.recovery ? 'Recovery' : 'Entry'} Over ${event.signal.barrier} | Duration: 1 tick | Stake: ${event.stake} ${currency}`,
                className: 'journal__text--success',
            };
            if (event.type === 'settlement') return {
                message: `Over Probability Recovery | ${event.result.toUpperCase()} | ID: ${event.contract_id} | Over ${event.signal.barrier} | Profit/loss: ${event.profit} ${currency} | Next mode: ${event.result === 'lost' ? 'Recovery Over 4' : 'Entry Over 2'}`,
                className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error',
            };
            return formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Over Probability Recovery');
        },
    };
};
