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
});
