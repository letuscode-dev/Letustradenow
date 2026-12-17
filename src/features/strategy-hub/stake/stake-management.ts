import type { EngineSettings } from '../engine/types';

export type StakeState = {
    current_stake: number;
    martingale_level: number;
};

export type ConfirmedSettlement = {
    profit_loss: number;
    status: 'lost' | 'won';
};

export const INITIAL_STAKE_STATE: StakeState = { current_stake: 0, martingale_level: 0 };

export const validateStakeSettings = (settings: Pick<EngineSettings, 'compound_profit' | 'initial_stake' | 'martingale' | 'martingale_multiplier' | 'max_martingale_steps' | 'max_stake'>) => {
    if (!Number.isFinite(settings.initial_stake) || settings.initial_stake <= 0) return 'Initial stake must be positive.';
    if (settings.martingale && settings.compound_profit) return 'Martingale and profit compounding cannot run together.';
    if (settings.martingale && (!Number.isFinite(settings.martingale_multiplier) || settings.martingale_multiplier < 1)) {
        return 'Martingale multiplier must be at least one.';
    }
    if (settings.max_stake != null && settings.max_stake <= 0) return 'Maximum stake must be positive.';
    return null;
};

export const getInitialStakeState = (settings: Pick<EngineSettings, 'initial_stake'>): StakeState => ({
    current_stake: settings.initial_stake,
    martingale_level: 0,
});

/** Changes stake only after a confirmed win/loss. Errors and rejected buys leave state untouched. */
export const applyConfirmedSettlementToStake = (
    state: StakeState,
    settlement: ConfirmedSettlement,
    settings: Pick<EngineSettings, 'compound_profit' | 'initial_stake' | 'martingale' | 'martingale_multiplier' | 'max_martingale_steps' | 'max_stake'>
) => {
    const validation_error = validateStakeSettings(settings);
    if (validation_error) return { error: validation_error, state };

    if (settlement.status === 'won') {
        const compounded = settings.compound_profit ? settings.initial_stake + Math.max(0, settlement.profit_loss) : settings.initial_stake;
        const next_stake = settings.max_stake == null ? compounded : Math.min(compounded, settings.max_stake);
        return { state: { current_stake: next_stake, martingale_level: 0 } };
    }

    if (!settings.martingale) return { state: getInitialStakeState(settings) };

    const next_level = state.martingale_level + 1;
    if (settings.max_martingale_steps != null && next_level > settings.max_martingale_steps) {
        return { error: 'Maximum Martingale steps reached.', state };
    }

    const next_stake = state.current_stake * settings.martingale_multiplier;
    if (settings.max_stake != null && next_stake > settings.max_stake) {
        return { error: 'Maximum stake reached.', state };
    }

    return { state: { current_stake: next_stake, martingale_level: next_level } };
};
