import type { EngineSettings } from '../engine/types';
import type { StrategyHubConfig } from './strategy-config';

const optionalNumber = (value: string) => (value === '' ? undefined : Number(value));

/** Converts persisted dashboard inputs into the engine's typed, unit-safe settings. */
export const toEngineSettings = (config: StrategyHubConfig, currency: string): EngineSettings => ({
    compound_profit: config.compound_profit,
    currency: currency || 'USD',
    duration: Number(config.duration),
    duration_unit: 't',
    initial_stake: Number(config.initial_stake),
    martingale: config.martingale,
    martingale_multiplier: Number(config.martingale_multiplier),
    max_consecutive_losses: optionalNumber(config.maximum_consecutive_losses),
    max_martingale_steps: optionalNumber(config.max_martingale_steps),
    max_stake: optionalNumber(config.maximum_stake),
    session_stop_loss: optionalNumber(config.stop_loss),
    session_take_profit: optionalNumber(config.take_profit),
    symbol: config.market,
    strategy_settings: config.strategy_settings,
});
