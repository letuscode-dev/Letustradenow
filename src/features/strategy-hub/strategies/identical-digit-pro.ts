import type { EngineSettings, EngineStrategy, EngineTick, StrategySignal } from '../engine/types';

export const IDENTICAL_DIGIT_PRO_ID = 'identical-digit-pro';

const readNumber = (settings: EngineSettings['strategy_settings'], key: string, fallback: number) => {
    const value = Number(settings[key]);
    return Number.isFinite(value) ? value : fallback;
};

const oneTradePerStreak = (settings: EngineSettings['strategy_settings']) => settings.one_trade_per_identical_digit_streak !== false;

export type IdenticalDigitProAnalysis = {
    barrier: number | null;
    current_digit: number | null;
    current_parity: 'even' | 'odd' | null;
    identical: boolean;
    previous_digit: number | null;
    signal: StrategySignal | null;
    streak: number;
    waiting_condition: string;
};

type IdenticalDigitTick = Pick<EngineTick, 'digit' | 'epoch' | 'quote'>;

const getStreakStart = (ticks: readonly IdenticalDigitTick[], digit: number) => {
    let start = ticks.length - 1;
    while (start > 0 && ticks[start - 1].digit === digit) start -= 1;
    return ticks[start]?.epoch || 0;
};

export const getIdenticalDigitProAnalysis = (
    ticks: readonly IdenticalDigitTick[],
    settings: EngineSettings['strategy_settings']
): IdenticalDigitProAnalysis => {
    const current = ticks[ticks.length - 1];
    const previous = ticks[ticks.length - 2];
    if (!current || !previous) {
        return {
            barrier: null,
            current_digit: current?.digit ?? null,
            current_parity: current ? (current.digit % 2 === 0 ? 'even' : 'odd') : null,
            identical: false,
            previous_digit: previous?.digit ?? null,
            signal: null,
            streak: current ? 1 : 0,
            waiting_condition: 'Waiting for two consecutive identical digits.',
        };
    }

    const identical = previous.digit === current.digit;
    const parity = current.digit % 2 === 0 ? 'even' : 'odd';
    let streak = 1;
    for (let index = ticks.length - 2; index >= 0 && ticks[index].digit === current.digit; index -= 1) streak += 1;
    if (!identical) {
        return {
            barrier: null,
            current_digit: current.digit,
            current_parity: parity,
            identical,
            previous_digit: previous.digit,
            signal: null,
            streak,
            waiting_condition: 'Waiting for identical consecutive digits.',
        };
    }

    const even = parity === 'even';
    const barrier = readNumber(settings, even ? 'over_barrier' : 'under_barrier', even ? 2 : 7);
    const signal: StrategySignal = {
        barrier,
        contract_type: even ? 'DIGITOVER' : 'DIGITUNDER',
        id: oneTradePerStreak(settings)
            ? `${IDENTICAL_DIGIT_PRO_ID}:${current.digit}:${getStreakStart(ticks, current.digit)}`
            : `${IDENTICAL_DIGIT_PRO_ID}:${current.epoch}:${current.quote}`,
    };

    return {
        barrier,
        current_digit: current.digit,
        current_parity: parity,
        identical,
        previous_digit: previous.digit,
        signal,
        streak,
        waiting_condition: even ? 'Identical even digits detected.' : 'Identical odd digits detected.',
    };
};

export const validateIdenticalDigitProSettings = (settings: EngineSettings['strategy_settings']) => {
    const over = readNumber(settings, 'over_barrier', 2);
    const under = readNumber(settings, 'under_barrier', 7);
    if (!Number.isInteger(over) || over < 0 || over > 8) return 'Over barrier must be a whole digit from 0 to 8.';
    if (!Number.isInteger(under) || under < 1 || under > 9) return 'Under barrier must be a whole digit from 1 to 9.';
    return null;
};

export const IDENTICAL_DIGIT_PRO_STRATEGY: EngineStrategy = {
    configuration_fields: [
        { default_value: '2', id: 'over_barrier', label: 'Over barrier', max: 8, min: 0, step: 1, type: 'number' },
        { default_value: '7', id: 'under_barrier', label: 'Under barrier', max: 9, min: 1, step: 1, type: 'number' },
        {
            default_value: true,
            id: 'one_trade_per_identical_digit_streak',
            label: 'One trade per identical-digit streak',
            type: 'toggle',
        },
    ],
    description: 'Buys Digit Over after matching even digits, or Digit Under after matching odd digits.',
    evaluate_signal: context => getIdenticalDigitProAnalysis(context.ticks, context.settings.strategy_settings).signal,
    id: IDENTICAL_DIGIT_PRO_ID,
    name: 'Identical Digit Pro',
    required_tick_history: 2,
    validate_settings: validateIdenticalDigitProSettings,
};
