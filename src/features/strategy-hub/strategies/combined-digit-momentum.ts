import type { EngineSettings, EngineStrategy, EngineTick, StrategySignal } from '../engine/types';
import { PayoutRecovery } from './payout-recovery';

export const COMBINED_DIGIT_MOMENTUM_ID = 'combined-digit-momentum';
type Settings = EngineSettings['strategy_settings'];
type Tick = Pick<EngineTick, 'digit' | 'epoch' | 'quote'>;
const isValidDigit = (digit: number) => Number.isInteger(digit) && digit >= 0 && digit <= 9;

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

const options = [
    { id: 'enable_over_2', label: 'Enable Over 2' },
    { id: 'enable_over_3', label: 'Enable Over 3' },
    { id: 'enable_under_7', label: 'Enable Under 7' },
    { id: 'enable_under_6', label: 'Enable Under 6' },
];

export const COMBINED_DIGIT_MOMENTUM_STRATEGY: EngineStrategy = {
    configuration_fields: [
        ...options.map(option => ({ ...option, default_value: true, type: 'toggle' as const })),
        { default_value: true, id: 'payout_recovery', label: 'Payout-Based Recovery', type: 'toggle' },
        { default_value: true, id: 'instant_recovery_mode', label: 'Instant Recovery Mode (after confirmed loss)', type: 'toggle' },
    ],
    description: 'Selects digit over or under contracts using five-digit momentum and cluster confirmation.',
    defer_signal_notifications: true,
    create_recovery: settings => new PayoutRecovery(settings.currency, settings.strategy_settings.payout_recovery !== false),
    evaluate_signal: context => evaluateCombinedDigitMomentumSignal(context.ticks, context.settings.strategy_settings),
    id: COMBINED_DIGIT_MOMENTUM_ID,
    instant_recovery_setting: 'instant_recovery_mode',
    name: 'Combined Digit Momentum',
    required_tick_history: 5,
    require_latest_tick: true,
    tick_history_limit: 5,
    validate_settings: settings => options.some(option => settings[option.id] !== false) ? null : 'Enable at least one contract type.',
};
