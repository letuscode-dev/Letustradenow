import { useEffect, useState } from 'react';
import { IS_STRATEGY_EXECUTION_AVAILABLE } from '../execution/strategy-execution';
import { STRATEGY_REGISTRY } from '../strategies/registry';
import { TradingEngine, type TradingEngineSnapshot } from './trading-engine';

/** The dashboard configures an authenticated gateway only after login. */
export const strategyHubEngine = new TradingEngine({
    execution_enabled: IS_STRATEGY_EXECUTION_AVAILABLE,
    strategies: STRATEGY_REGISTRY,
});

export const useStrategyHubEngine = (): TradingEngineSnapshot => {
    const [snapshot, setSnapshot] = useState(() => strategyHubEngine.snapshot);

    useEffect(() => strategyHubEngine.subscribe(() => setSnapshot(strategyHubEngine.snapshot)), []);

    return snapshot;
};
