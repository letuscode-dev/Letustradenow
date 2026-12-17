export type StrategyConfigurationField = {
    id: string;
    label: string;
    max?: number;
    min?: number;
    step?: number;
    type: 'number' | 'select' | 'text' | 'toggle';
    values?: Array<{ label: string; value: string }>;
};

export type StrategyDefinition = {
    configuration_fields?: StrategyConfigurationField[];
    id: string;
    name: string;
};

/**
 * Phase 1 deliberately ships without an executable strategy. Future strategies
 * register their metadata here and are kept independent from Blockly/XML bots.
 */
export const STRATEGY_REGISTRY: readonly StrategyDefinition[] = [];
