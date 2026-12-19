import { hasValidStakePrecision } from '../stake/stake-precision';
import { COMBINED_DIGIT_MOMENTUM_ID } from '../strategies/combined-digit-momentum';
import { OVER_UNDER_BOT_ID } from '../strategies/over-under-bot';

export const isPayoutRecoveryStrategy = (strategyId: string) => strategyId === COMBINED_DIGIT_MOMENTUM_ID || strategyId === OVER_UNDER_BOT_ID;

export type StrategyHubConfig = {
    compound_profit: boolean;
    duration: string;
    initial_stake: string;
    martingale: boolean;
    martingale_multiplier: string;
    max_martingale_steps: string;
    maximum_consecutive_losses: string;
    maximum_stake: string;
    market: string;
    stop_loss: string;
    strategy_id: string;
    strategy_settings: Record<string, boolean | string>;
    take_profit: string;
};

export const STRATEGY_HUB_PREFERENCES_KEY = 'strategy-hub-preferences-v1';

export const DEFAULT_STRATEGY_HUB_CONFIG: StrategyHubConfig = {
    compound_profit: false,
    duration: '2',
    initial_stake: '0.50',
    martingale: false,
    martingale_multiplier: '2.0',
    max_martingale_steps: '',
    maximum_consecutive_losses: '',
    maximum_stake: '',
    market: '',
    stop_loss: '',
    strategy_id: '',
    strategy_settings: {},
    take_profit: '',
};

const isPositiveNumber = (value: string) => Number.isFinite(Number(value)) && Number(value) > 0;
const isOptionalPositiveNumber = (value: string) => value === '' || isPositiveNumber(value);
const isOptionalWholeNumber = (value: string) => value === '' || (Number.isInteger(Number(value)) && Number(value) >= 0);
const isOptionalPositiveWholeNumber = (value: string) => value === '' || (Number.isInteger(Number(value)) && Number(value) > 0);

export const validateStrategyHubConfig = (config: StrategyHubConfig, currency = 'USD') => ({
    duration: Number.isInteger(Number(config.duration)) && Number(config.duration) > 0,
    initial_stake: isPositiveNumber(config.initial_stake) && hasValidStakePrecision(Number(config.initial_stake), currency),
    martingale_multiplier: isPayoutRecoveryStrategy(config.strategy_id) || !config.martingale || Number(config.martingale_multiplier) >= 1,
    max_martingale_steps: isOptionalWholeNumber(config.max_martingale_steps),
    maximum_consecutive_losses: isOptionalPositiveWholeNumber(config.maximum_consecutive_losses),
    maximum_stake: isOptionalPositiveNumber(config.maximum_stake),
    stop_loss: isOptionalPositiveNumber(config.stop_loss),
    staking_systems: isPayoutRecoveryStrategy(config.strategy_id) || !(config.martingale && config.compound_profit),
    take_profit: isOptionalPositiveNumber(config.take_profit),
});

export const isStrategyHubConfigValid = (config: StrategyHubConfig, currency = 'USD') =>
    Object.values(validateStrategyHubConfig(config, currency)).every(Boolean);

export const loadStrategyHubPreferences = (): StrategyHubConfig => {
    try {
        const saved = window.localStorage.getItem(STRATEGY_HUB_PREFERENCES_KEY);
        if (!saved) return { ...DEFAULT_STRATEGY_HUB_CONFIG };

        const parsed = JSON.parse(saved) as Partial<StrategyHubConfig>;
        return { ...DEFAULT_STRATEGY_HUB_CONFIG, ...parsed };
    } catch {
        return { ...DEFAULT_STRATEGY_HUB_CONFIG };
    }
};

export const saveStrategyHubPreferences = (config: StrategyHubConfig) => {
    try {
        window.localStorage.setItem(STRATEGY_HUB_PREFERENCES_KEY, JSON.stringify(config));
    } catch {
        // Local preferences are optional and must never disrupt market analysis.
    }
};
