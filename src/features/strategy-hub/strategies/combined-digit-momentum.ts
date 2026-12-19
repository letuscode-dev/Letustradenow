import type { EngineSettings, EngineStrategy, EngineTick, StrategySignal } from '../engine/types';
import { PayoutRecovery } from './payout-recovery';

export const COMBINED_DIGIT_MOMENTUM_ID = 'combined-digit-momentum';
type Settings = EngineSettings['strategy_settings'];
type Tick = Pick<EngineTick, 'digit' | 'epoch' | 'quote'>;
const isValidDigit = (digit: number) => Number.isInteger(digit) && digit >= 0 && digit <= 9;
export type MomentumMode = 'combined' | 'cluster' | 'directional';
export const getMomentumMode = (settings: Settings): MomentumMode => settings.momentum_mode === 'cluster' || settings.momentum_mode === 'directional' ? settings.momentum_mode : 'combined';
export const momentumModeLabel = (settings: Settings) => ({ combined: 'Combined Momentum', cluster: 'Cluster Only', directional: 'Directional Only' })[getMomentumMode(settings)];
const clusterWindow = (settings: Settings) => Number(settings.cluster_window ?? '5');
const clusterMinimum = (settings: Settings) => Number(settings.cluster_minimum ?? '4');
const validClusterSettings = (settings: Settings) => Number.isInteger(clusterWindow(settings)) && clusterWindow(settings) >= 1 && clusterWindow(settings) <= 1000 && Number.isInteger(clusterMinimum(settings)) && clusterMinimum(settings) >= 1 && clusterMinimum(settings) <= clusterWindow(settings);
const signalForTick = (tick: Tick, contract_type: 'DIGITOVER' | 'DIGITUNDER', barrier: number): StrategySignal => ({ contract_type, barrier, id: `${COMBINED_DIGIT_MOMENTUM_ID}:${tick.epoch}:${tick.quote}` });

export const getCombinedDigitMomentumAnalysis = (ticks: readonly Tick[], settings: Settings) => {
    const recent = ticks.slice(-5);
    const digits = recent.map(tick => tick.digit);
    const counts = { over2: 0, over3: 0, under7: 0, under6: 0 };
    for (const digit of digits) {
        if (digit > 2) counts.over2++;
        if (digit > 3) counts.over3++;
        if (digit < 7) counts.under7++;
        if (digit < 6) counts.under6++;
    }
    let status = 'Waiting for Sufficient Ticks';
    let direction = 'Waiting';
    let strength = 'Waiting';
    let signal: StrategySignal | null = null;
    if (digits.length === 5 && digits.every(digit => Number.isInteger(digit) && digit >= 0 && digit <= 9)) {
        const [, , d3, d4, d5] = digits;
        const ascending = d3 < d4 && d4 < d5;
        const descending = d3 > d4 && d4 > d5;
        direction = ascending ? 'Upward' : descending ? 'Downward' : 'Mixed';
        const strongUp = ascending && d5 >= 7 && counts.over3 >= 4;
        const strongDown = descending && d5 <= 2 && counts.under6 >= 4;
        const moderateUp = ascending && d5 >= 4 && counts.over2 >= 3;
        const moderateDown = descending && d5 <= 5 && counts.under7 >= 3;
        strength = strongUp || strongDown ? 'Strong' : moderateUp || moderateDown ? 'Moderate' : 'Unconfirmed';
        status = strength === 'Strong' || strength === 'Moderate'
            ? `${strength} ${direction} Momentum`
            : direction === 'Mixed' ? 'Mixed Momentum' : 'Waiting for Confirmation';
        if (strongUp && settings.enable_over_3 !== false) signal = { contract_type: 'DIGITOVER', barrier: 3 };
        else if (strongDown && settings.enable_under_6 !== false) signal = { contract_type: 'DIGITUNDER', barrier: 6 };
        else if (moderateUp && settings.enable_over_2 !== false) signal = { contract_type: 'DIGITOVER', barrier: 2 };
        else if (moderateDown && settings.enable_under_7 !== false) signal = { contract_type: 'DIGITUNDER', barrier: 7 };
        if (signal) signal.id = `${COMBINED_DIGIT_MOMENTUM_ID}:${recent[4].epoch}:${recent[4].quote}`;
    }
    return { counts, digits, direction, signal, status, strength };
};

/** Evaluate only the trading signal on the live tick path; the UI uses the full analysis above. */
export const evaluateCombinedDigitMomentumSignal = (ticks: readonly Tick[], settings: Settings): StrategySignal | null => {
    const start = ticks.length - 5;
    if (start < 0) return null;
    const a = ticks[start].digit;
    const b = ticks[start + 1].digit;
    const c = ticks[start + 2].digit;
    const d = ticks[start + 3].digit;
    const e = ticks[start + 4].digit;
    if (!isValidDigit(a) || !isValidDigit(b) || !isValidDigit(c) || !isValidDigit(d) || !isValidDigit(e)) return null;

    // Boolean comparisons are converted to 0/1 to count qualifying digits without allocating arrays.
    let signal: StrategySignal | null = null;
    if (c < d && d < e) {
        if (settings.enable_over_3 !== false && e >= 7 && +(a > 3) + +(b > 3) + +(c > 3) + +(d > 3) + +(e > 3) >= 4) {
            signal = { contract_type: 'DIGITOVER', barrier: 3 };
        } else if (settings.enable_over_2 !== false && e >= 4 && +(a > 2) + +(b > 2) + +(c > 2) + +(d > 2) + +(e > 2) >= 3) {
            signal = { contract_type: 'DIGITOVER', barrier: 2 };
        }
    } else if (c > d && d > e) {
        if (settings.enable_under_6 !== false && e <= 2 && +(a < 6) + +(b < 6) + +(c < 6) + +(d < 6) + +(e < 6) >= 4) {
            signal = { contract_type: 'DIGITUNDER', barrier: 6 };
        } else if (settings.enable_under_7 !== false && e <= 5 && +(a < 7) + +(b < 7) + +(c < 7) + +(d < 7) + +(e < 7) >= 3) {
            signal = { contract_type: 'DIGITUNDER', barrier: 7 };
        }
    }
    if (signal) signal.id = `${COMBINED_DIGIT_MOMENTUM_ID}:${ticks[start + 4].epoch}:${ticks[start + 4].quote}`;
    return signal;
};

export const evaluateDirectionalMomentum = (ticks: readonly Tick[], settings: Settings): StrategySignal | null => {
    if (ticks.length < 3) return null;
    const a = ticks[ticks.length - 3].digit;
    const b = ticks[ticks.length - 2].digit;
    const last = ticks[ticks.length - 1];
    const c = last.digit;
    if (!isValidDigit(a) || !isValidDigit(b) || !isValidDigit(c)) return null;
    if (a < b && b < c) {
        if (c >= 7 && settings.enable_over_3 !== false) return signalForTick(last, 'DIGITOVER', 3);
        if (c >= 4 && settings.enable_over_2 !== false) return signalForTick(last, 'DIGITOVER', 2);
    } else if (a > b && b > c) {
        if (c <= 2 && settings.enable_under_6 !== false) return signalForTick(last, 'DIGITUNDER', 6);
        if (c <= 5 && settings.enable_under_7 !== false) return signalForTick(last, 'DIGITUNDER', 7);
    }
    return null;
};

const getClusterCounts = (ticks: readonly Tick[], window: number) => {
    const counts = { over2: 0, over3: 0, under7: 0, under6: 0 };
    for (let i = ticks.length - window; i < ticks.length; i++) {
        const digit = ticks[i].digit;
        if (!isValidDigit(digit)) return null;
        if (digit > 2) counts.over2++;
        if (digit > 3) counts.over3++;
        if (digit < 7) counts.under7++;
        if (digit < 6) counts.under6++;
    }
    return counts;
};

export const evaluateClusterMomentum = (ticks: readonly Tick[], settings: Settings): StrategySignal | null => {
    if (!validClusterSettings(settings) || ticks.length < clusterWindow(settings)) return null;
    const counts = getClusterCounts(ticks, clusterWindow(settings));
    if (!counts) return null;
    const minimum = clusterMinimum(settings);
    const over = settings.enable_over_3 !== false && counts.over3 >= minimum ? 3 : settings.enable_over_2 !== false && counts.over2 >= minimum ? 2 : null;
    const under = settings.enable_under_6 !== false && counts.under6 >= minimum ? 6 : settings.enable_under_7 !== false && counts.under7 >= minimum ? 7 : null;
    if (over != null && under != null && counts.over2 === counts.under7) return null;
    const last = ticks[ticks.length - 1];
    if (over != null && (under == null || counts.over2 > counts.under7)) return signalForTick(last, 'DIGITOVER', over);
    if (under != null) return signalForTick(last, 'DIGITUNDER', under);
    return null;
};

export const evaluateMomentum = (ticks: readonly Tick[], settings: Settings) => {
    const mode = getMomentumMode(settings);
    if (mode === 'cluster') return evaluateClusterMomentum(ticks, settings);
    if (mode === 'directional') return evaluateDirectionalMomentum(ticks, settings);
    return evaluateCombinedDigitMomentumSignal(ticks, settings);
};

export const getMomentumAnalysis = (ticks: readonly Tick[], settings: Settings) => {
    const mode = getMomentumMode(settings);
    if (mode === 'combined') return { mode, ...getCombinedDigitMomentumAnalysis(ticks, settings) };
    if (mode === 'cluster') {
        const window = validClusterSettings(settings) ? clusterWindow(settings) : 5;
        const digits = ticks.slice(-window).map(tick => tick.digit);
        const counts = getClusterCounts(ticks, Math.min(window, ticks.length)) || { over2: 0, over3: 0, under7: 0, under6: 0 };
        const signal = evaluateClusterMomentum(ticks, settings);
        return { mode, digits, counts, window, signal, direction: signal ? (signal.contract_type === 'DIGITOVER' ? 'Upward' : 'Downward') : 'None', status: signal ? 'Signal ready' : 'Waiting for confirmation' };
    }
    const digits = ticks.slice(-3).map(tick => tick.digit);
    const valid = digits.length === 3 && digits.every(isValidDigit);
    const direction = valid && digits[0] < digits[1] && digits[1] < digits[2] ? 'Ascending' : valid && digits[0] > digits[1] && digits[1] > digits[2] ? 'Descending' : valid ? 'Mixed' : 'Waiting';
    const signal = evaluateDirectionalMomentum(ticks, settings);
    return { mode, digits, direction, signal, status: signal ? 'Signal ready' : 'Waiting for confirmation', strength: signal ? (signal.barrier === 3 || signal.barrier === 6 ? 'Strong' : 'Moderate') : 'Unconfirmed' };
};

const options = [
    { id: 'enable_over_2', label: 'Enable Over 2' },
    { id: 'enable_over_3', label: 'Enable Over 3' },
    { id: 'enable_under_7', label: 'Enable Under 7' },
    { id: 'enable_under_6', label: 'Enable Under 6' },
];

export const COMBINED_DIGIT_MOMENTUM_STRATEGY: EngineStrategy = {
    configuration_fields: [
        { default_value: 'combined', id: 'momentum_mode', label: 'Momentum Mode', type: 'select', values: [{ label: 'Combined Momentum (Default)', value: 'combined' }, { label: 'Cluster Only', value: 'cluster' }, { label: 'Directional Only', value: 'directional' }] },
        { default_value: '5', id: 'cluster_window', label: 'Analysis window (ticks)', type: 'number', min: 1, max: 1000, step: 1 },
        { default_value: '4', id: 'cluster_minimum', label: 'Minimum qualifying digits', type: 'number', min: 1, max: 1000, step: 1 },
        ...options.map(option => ({ ...option, default_value: true, type: 'toggle' as const })),
        { default_value: true, id: 'payout_recovery', label: 'Payout-Based Recovery', type: 'toggle' },
        { default_value: true, id: 'instant_recovery_mode', label: 'Instant Recovery Mode (after confirmed loss)', type: 'toggle' },
    ],
    description: 'Selects digit over or under contracts using five-digit momentum and cluster confirmation.',
    defer_signal_notifications: true,
    create_recovery: settings => new PayoutRecovery(settings.currency, settings.strategy_settings.payout_recovery !== false),
    evaluate_signal: context => evaluateMomentum(context.ticks, context.settings.strategy_settings),
    get_reporting_name: settings => `Combined Digit Momentum | ${momentumModeLabel(settings)}`,
    live_setting_ids: ['momentum_mode', 'cluster_window', 'cluster_minimum'],
    id: COMBINED_DIGIT_MOMENTUM_ID,
    instant_recovery_setting: 'instant_recovery_mode',
    name: 'Combined Digit Momentum',
    required_tick_history: 1,
    require_latest_tick: true,
    get_tick_history_limit: settings => getMomentumMode(settings) === 'cluster' && validClusterSettings(settings) ? clusterWindow(settings) : getMomentumMode(settings) === 'directional' ? 3 : 5,
    validate_settings: settings => !options.some(option => settings[option.id] !== false) ? 'Enable at least one contract type.' : getMomentumMode(settings) === 'cluster' && !validClusterSettings(settings) ? 'Enter a whole-number analysis window from 1 to 1000 and a minimum between 1 and the window.' : null,
};
