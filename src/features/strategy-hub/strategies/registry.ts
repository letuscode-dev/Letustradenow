import type { EngineStrategy } from '../engine/types';
import { COMBINED_DIGIT_MOMENTUM_STRATEGY } from './combined-digit-momentum';
import { IDENTICAL_DIGIT_PRO_STRATEGY } from './identical-digit-pro';
import { OVER_UNDER_BOT_STRATEGY } from './over-under-bot';

export type StrategyConfigurationField = {
    default_value?: boolean | string;
    id: string;
    label: string;
    max?: number;
    min?: number;
    step?: number;
    type: 'number' | 'select' | 'text' | 'toggle';
    values?: Array<{ label: string; value: string }>;
};

export type StrategyDefinition = EngineStrategy;

/**
 * Strategies only analyse ticks and return signals. The shared engine owns
 * purchases, settlement, risk, staking, and lifecycle control.
 */
export const STRATEGY_REGISTRY: readonly StrategyDefinition[] = [IDENTICAL_DIGIT_PRO_STRATEGY, COMBINED_DIGIT_MOMENTUM_STRATEGY, OVER_UNDER_BOT_STRATEGY];
