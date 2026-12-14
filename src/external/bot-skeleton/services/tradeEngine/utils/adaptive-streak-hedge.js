import { createAdaptiveStreakHedgeRuntime } from './adaptive-streak-hedge-runtime';
import { formatTradeEventJournal } from './trade-event-journal';

export const LOWER_ZONE = 'lower';
export const UPPER_ZONE = 'upper';
export const DANGER_ZONE = 'danger';
export const REVERSAL = 'reversal';
export const CONTINUATION = 'continuation';
export const AUTOMATIC = 'automatic';

const requiredNumber = (value, label, min, max, integer = false) => {
    if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) throw new Error(`${label} is required.`);
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max || (integer && !Number.isInteger(parsed))) throw new Error(`${label} is invalid.`);
    return parsed;
};

const requiredFlag = (value, label) => {
    if (typeof value !== 'boolean') throw new Error(`${label} must be true or false.`);
    return value;
};

const strategyChoice = (value, label, choices) => {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is invalid.`);
    const raw = value.trim().toLowerCase();
    const normalized = raw === 'auto' ? AUTOMATIC : raw;
    if (!choices.includes(normalized)) throw new Error(`${label} is invalid.`);
    return normalized;
};

const roundStake = value => Math.round((value + Number.EPSILON) * 100) / 100;

export const digitZone = digit => {
    if (!Number.isInteger(digit) || digit < 0 || digit > 9) return null;
    if (digit <= 3) return LOWER_ZONE;
    if (digit >= 6) return UPPER_ZONE;
    return DANGER_ZONE;
};

export const normalizeAdaptiveStreakHedgeSettings = ({ totalStake = 1, hedgeAllocation = 70, streakLength = 4,
    strategyMode = AUTOMATIC, initialStrategy = CONTINUATION, takeProfit = 0, stopLoss = 0, consecutiveLossLimit = 0,
    martingaleMultiplier = 2, martingaleEnabled = false } = {}) => {
    const stake = requiredNumber(totalStake, 'Total stake', 0.01, 1000000);
    const allocation = requiredNumber(hedgeAllocation, 'Primary hedge allocation', 50, 99.99);
    const length = requiredNumber(streakLength, 'Streak length', 2, 100, true);
    const profit = requiredNumber(takeProfit, 'Take profit', 0, 1000000000);
    const loss = requiredNumber(stopLoss, 'Stop loss', 0, 1000000000);
    const lossLimit = requiredNumber(consecutiveLossLimit, 'Consecutive loss limit', 0, 1000000, true);
    const multiplier = requiredNumber(martingaleMultiplier, 'Martingale multiplier', 1, 1000);
    return {
        totalStake: stake,
        hedgeAllocation: allocation,
        streakLength: length,
        strategyMode: strategyChoice(strategyMode, 'Strategy selection', [AUTOMATIC, REVERSAL, CONTINUATION]),
        initialStrategy: strategyChoice(initialStrategy, 'Initial strategy', [REVERSAL, CONTINUATION]),
        takeProfit: profit,
        stopLoss: loss,
        consecutiveLossLimit: lossLimit,
        martingaleMultiplier: multiplier,
        martingaleEnabled: requiredFlag(martingaleEnabled, 'Enable martingale'),
    };
};

/** The heavily weighted leg expresses the selected directional hypothesis. */
export const hedgeLegsFor = ({ zone, strategy, totalStake, hedgeAllocation }) => {
    if (![LOWER_ZONE, UPPER_ZONE].includes(zone)) throw new Error('A hedge can only follow a lower- or upper-zone streak.');
    if (![REVERSAL, CONTINUATION].includes(strategy)) throw new Error('Unknown adaptive streak strategy.');
    const stake = requiredNumber(totalStake, 'Total stake', 0.01, 1000000);
    const primaryAllocation = requiredNumber(hedgeAllocation, 'Primary hedge allocation', 50, 99.99) / 100;
    const continuationUnder = zone === LOWER_ZONE;
    const primaryUnder = strategy === CONTINUATION ? continuationUnder : !continuationUnder;
    const primaryStake = roundStake(stake * primaryAllocation);
    const secondaryStake = roundStake(stake - primaryStake);
    if (primaryStake <= 0 || secondaryStake <= 0) throw new Error('Total stake is too small for the selected hedge allocation.');
    const underStake = primaryUnder ? primaryStake : secondaryStake;
    const overStake = primaryUnder ? secondaryStake : primaryStake;
    return [{ side: 'under', contractType: 'DIGITUNDER', barrier: 4, stake: underStake },
        { side: 'over', contractType: 'DIGITOVER', barrier: 5, stake: overStake }];
};

/** Fail before streaming if the selected market cannot quote both hedge legs. */
export const validateAdaptiveStreakHedgeContracts = response => {
    if (response?.error) throw new Error(response.error.message || 'Unable to check Digit Over/Under availability.');
    const available = response?.contracts_for?.available;
    if (!Array.isArray(available)) throw new Error('Unable to verify Digit Over/Under availability on the selected market.');
    for (const type of ['DIGITUNDER', 'DIGITOVER']) {
        const supportsOneTick = available.some(item => {
            if (item?.contract_type !== type || (item.start_type && item.start_type !== 'spot')) return false;
            if (item.expiry_type && item.expiry_type !== 'tick') return false;
            const choices = item.duration_choices;
            return !Array.isArray(choices) || choices.includes(1);
        });
        if (!supportsOneTick) throw new Error(`${type} is not available for a one-tick contract on the selected market.`);
    }
};

export const createAdaptiveStreakHedgeStrategy = options => {
    const config = normalizeAdaptiveStreakHedgeSettings(options);
    const symbol = options?.symbol;
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market for Adaptive Streak Reversal and Continuation Hedge Bot.');
    const market = symbol.trim();
    const status = event => event.reason ? ` | ${event.reason}` : '';
    return {
        config: { ...config, symbol: market },
        createRuntime: createAdaptiveStreakHedgeRuntime,
        multiMarket: true,
        monitorAllContracts: true,
        capturePrecision: true,
        staleBufferedAnalysisOnly: true,
        resetOnUnverifiableDisconnect: true,
        dashboardKey: 'adaptiveStreakHedgeDashboard',
        dashboardEvent: 'adaptive_streak_hedge.dashboard',
        deferDashboardUpdates: true,
        deferProgressStatistics: true,
        tickInterval: current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null,
        formatJournal: (event, currency) => {
            if (event.type === 'signal') return { message: `Adaptive Streak Hedge | ${event.strategy} selected after ${event.zone} streak #${event.streakId} | Under 4 ${event.underStake} + Over 5 ${event.overStake} ${currency}${status(event)}`, className: 'journal__text' };
            if (event.type === 'purchase') return { message: `Adaptive Streak Hedge | paired hedge #${event.pairId} bought | Under 4 ID ${event.underId}, Over 5 ID ${event.overId}${status(event)}`, className: 'journal__text--success' };
            if (event.type === 'settlement') return { message: `Adaptive Streak Hedge | hedge #${event.pairId} ${event.result.toUpperCase()} | Net ${event.profit} ${currency} | Session ${event.totalProfit} ${currency}${status(event)}`, className: event.profit > 0 ? 'journal__text--success' : event.profit < 0 ? 'journal__text--error' : 'journal__text' };
            if (event.type === 'purchase_error' || event.type === 'expiry_mismatch') return { message: `Adaptive Streak Hedge | SAFETY STOP â€” ${event.reason}`, className: 'journal__text--error' };
            if (event.type === 'stop') return { message: `Adaptive Streak Hedge | stopped â€” ${event.reason}`, className: 'journal__text--warn' };
            return formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Adaptive Streak Hedge');
        },
    };
};
