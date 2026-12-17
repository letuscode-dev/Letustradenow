import type { EngineStrategy } from '../engine/types';

export type StrategyConfigurationField = {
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
 * Phase 2 deliberately ships without a strategy. Future definitions only
 * analyse ticks and return a signal; the engine owns every purchase and risk
 * decision independently from Blockly/XML bots.
 */
export const STRATEGY_REGISTRY: readonly StrategyDefinition[] = [];
