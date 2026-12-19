import { COMBINED_DIGIT_MOMENTUM_STRATEGY } from '../../strategies/combined-digit-momentum';
import { TradingEngine } from '../trading-engine';
import type { EngineStrategy, TradingGateway } from '../types';

describe('momentum execution timing with a mock gateway', () => {
    it.each([
        ['combined', [1, 2, 3, 4, 6]],
        ['cluster', [8, 6, 9, 4, 7]],
        ['directional', [1, 3, 5]],
    ])('%s measures tick-to-signal and signal-to-request', async (mode, digits) => {
        let signalAt = 0;
        let requestAt = 0;
        const strategy: EngineStrategy = { ...COMBINED_DIGIT_MOMENTUM_STRATEGY, evaluate_signal: context => {
            const signal = COMBINED_DIGIT_MOMENTUM_STRATEGY.evaluate_signal(context);
            if (signal) signalAt = performance.now();
            return signal;
        } };
        const gateway: TradingGateway = {
            supports_direct_purchase: true,
            purchase_direct: () => { requestAt = performance.now(); return Promise.resolve({ buy_price: 0.5, contract_id: '1', payout: 0.7, purchase_time: 1 }); },
            purchase: jest.fn(), request_proposal: jest.fn(), reconcile_contract: jest.fn(), subscribe_contract: () => ({ unsubscribe: jest.fn() }),
        };
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [strategy] });
        await engine.start(strategy.id, { compound_profit: false, currency: 'USD', duration: 1, duration_unit: 't', initial_stake: 0.5, martingale: false, martingale_multiplier: 1, symbol: '1HZ100V', strategy_settings: { momentum_mode: mode as string } }, { balance: 100, currency: 'USD', is_virtual: true, loginid: 'VRT1' });
        let tickAt = 0;
        (digits as number[]).forEach((digit, index) => {
            tickAt = performance.now();
            engine.ingest_tick({ digit, epoch: index + 1, quote: 100 + digit / 100, received_at: tickAt });
        });
        expect(signalAt).toBeGreaterThanOrEqual(tickAt);
        expect(requestAt).toBeGreaterThanOrEqual(signalAt);
        console.info(`[${mode} mock latency] tick-to-signal ${(signalAt - tickAt).toFixed(3)} ms; signal-to-request ${(requestAt - signalAt).toFixed(3)} ms`);
        await Promise.resolve();
        engine.dispose();
    });
});
