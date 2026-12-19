import { toEngineSettings } from '../engine-settings';
import {
    DEFAULT_STRATEGY_HUB_CONFIG,
    isStrategyHubConfigValid,
    loadStrategyHubPreferences,
    saveStrategyHubPreferences,
    STRATEGY_HUB_PREFERENCES_KEY,
    validateStrategyHubConfig,
} from '../strategy-config';

describe('Strategy Hub configuration', () => {
    beforeEach(() => window.localStorage.clear());

    it('starts with a safe configuration for a future execution engine', () => {
        expect(DEFAULT_STRATEGY_HUB_CONFIG.initial_stake).toBe('0.50');
        expect(DEFAULT_STRATEGY_HUB_CONFIG.duration).toBe('2');
        expect(DEFAULT_STRATEGY_HUB_CONFIG.martingale).toBe(false);
        expect(DEFAULT_STRATEGY_HUB_CONFIG.compound_profit).toBe(false);
        expect(isStrategyHubConfigValid(DEFAULT_STRATEGY_HUB_CONFIG)).toBe(true);
    });

    it('validates numeric inputs and stores only local non-sensitive preferences', () => {
        const invalid = { ...DEFAULT_STRATEGY_HUB_CONFIG, duration: '0', initial_stake: '-1' };

        expect(validateStrategyHubConfig(invalid).duration).toBe(false);
        expect(validateStrategyHubConfig(invalid).initial_stake).toBe(false);

        saveStrategyHubPreferences({ ...DEFAULT_STRATEGY_HUB_CONFIG, market: '1HZ100V' });
        expect(JSON.parse(window.localStorage.getItem(STRATEGY_HUB_PREFERENCES_KEY) || '{}').market).toBe('1HZ100V');
        expect(loadStrategyHubPreferences().market).toBe('1HZ100V');
    });

    it('persists the selected momentum mode and cluster settings across reloads', () => {
        saveStrategyHubPreferences({ ...DEFAULT_STRATEGY_HUB_CONFIG, strategy_id: 'combined-digit-momentum', strategy_settings: { momentum_mode: 'cluster', cluster_window: '8', cluster_minimum: '6' } });
        expect(loadStrategyHubPreferences().strategy_settings).toEqual({ momentum_mode: 'cluster', cluster_window: '8', cluster_minimum: '6' });
    });

    it('validates the initial stake using account currency precision', () => {
        const fractional = { ...DEFAULT_STRATEGY_HUB_CONFIG, initial_stake: '0.501' };
        expect(validateStrategyHubConfig(fractional, 'USD').initial_stake).toBe(false);
        expect(validateStrategyHubConfig(fractional, 'BTC').initial_stake).toBe(true);
    });

    it('maps dashboard values into typed engine settings without creating an execution session', () => {
        const settings = toEngineSettings(
            { ...DEFAULT_STRATEGY_HUB_CONFIG, market: '1HZ100V', maximum_stake: '5', stop_loss: '2' },
            'USD'
        );

        expect(settings).toMatchObject({
            currency: 'USD',
            duration: 2,
            initial_stake: 0.5,
            max_stake: 5,
            session_stop_loss: 2,
            symbol: '1HZ100V',
        });
    });

    it('ignores global Martingale and compounding for Combined Digit Momentum without changing Identical Digit Pro', () => {
        const config = { ...DEFAULT_STRATEGY_HUB_CONFIG, strategy_id: 'combined-digit-momentum', martingale: true, martingale_multiplier: '0', compound_profit: true };
        expect(isStrategyHubConfigValid(config)).toBe(true);
        expect(toEngineSettings(config, 'USD')).toMatchObject({ martingale: false, martingale_multiplier: 1, compound_profit: false });
        expect(toEngineSettings({ ...config, strategy_id: 'identical-digit-pro' }, 'USD')).toMatchObject({ martingale: true, martingale_multiplier: 0, compound_profit: true });
    });

    it('persists the Over/Under contract and ignores the global multiplier for that strategy', () => {
        const config = { ...DEFAULT_STRATEGY_HUB_CONFIG, strategy_id: 'over-under-bot', strategy_settings: { contract_selection: 'under6', payout_recovery: true }, martingale: true, martingale_multiplier: '0', compound_profit: true };
        saveStrategyHubPreferences(config);
        expect(loadStrategyHubPreferences().strategy_settings).toEqual(config.strategy_settings);
        expect(isStrategyHubConfigValid(config)).toBe(true);
        expect(toEngineSettings(config, 'USD')).toMatchObject({ martingale: false, martingale_multiplier: 1, compound_profit: false });
    });
});
