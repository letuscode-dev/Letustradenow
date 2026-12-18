import { prepareDigitContract } from '../../contract/contract-preparation';
import { extractTickDigit, RollingTickBuffer } from '../../market-data/rolling-tick-buffer';
import { checkPurchaseRisk } from '../../risk/risk-management';
import { applyConfirmedSettlementToStake, getInitialStakeState } from '../../stake/stake-management';
import { COMBINED_DIGIT_MOMENTUM_STRATEGY } from '../../strategies/combined-digit-momentum';
import { IDENTICAL_DIGIT_PRO_STRATEGY } from '../../strategies/identical-digit-pro';
import { TradingEngine } from '../trading-engine';
import type { ContractUpdate, EngineSettings, EngineStrategy, TradingAccount, TradingGateway } from '../types';

const account: TradingAccount = { balance: 100, currency: 'USD', is_virtual: true, loginid: 'VRT100' };
const settings: EngineSettings = {
    compound_profit: false,
    currency: 'USD',
    duration: 1,
    duration_unit: 't',
    initial_stake: 0.5,
    martingale: true,
    martingale_multiplier: 2,
    max_martingale_steps: 2,
    max_stake: 5,
    symbol: '1HZ100V',
    strategy_settings: {},
};
const tick = (epoch: number) => ({ digit: epoch % 10, epoch, quote: 100 + epoch / 100, received_at: 1 });
const flushEngine = () => new Promise<void>(resolve => setTimeout(resolve));
const strategy: EngineStrategy = {
    description: 'Test-only strategy',
    evaluate_signal: () => ({ barrier: 4, contract_type: 'DIGITOVER' }),
    id: 'test-strategy',
    name: 'Test strategy',
    required_tick_history: 1,
};

const createGateway = () => {
    const contractListeners = new Map<string, (update: ContractUpdate) => void>();
    const gateway: jest.Mocked<TradingGateway> = {
        purchase: jest.fn().mockResolvedValue({ buy_price: 0.5, contract_id: '42', payout: 0.95, purchase_time: 1 }),
        reconcile_contract: jest.fn().mockResolvedValue({ contract_id: '42', status: 'open' }),
        request_proposal: jest.fn().mockResolvedValue({ ask_price: 0.5, expires_at: Date.now() + 60000, id: 'proposal-42', payout: 0.95 }),
        subscribe_contract: jest.fn((contractId, listener) => {
            contractListeners.set(contractId, listener);
            return { unsubscribe: () => contractListeners.delete(contractId) };
        }),
        supports_direct_purchase: false,
    };

    return {
        emit: (update: ContractUpdate) => contractListeners.get(update.contract_id)?.(update),
        gateway,
    };
};

const startEngine = async (gateway: TradingGateway) => {
    const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [strategy], now: () => 10 });
    await expect(engine.start(strategy.id, settings, account)).resolves.toBe(true);
    return engine;
};

describe('central Strategy Hub trading engine', () => {
    it('dispatches a momentum proposal before notifying observers, then publishes the purchasing state', async () => {
        const { gateway } = createGateway();
        const order: string[] = [];
        let resolveProposal!: (value: { ask_price: number; expires_at: number; id: string; payout: number }) => void;
        gateway.request_proposal.mockImplementation(() => {
            order.push('proposal');
            return new Promise(resolve => { resolveProposal = resolve; });
        });
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [COMBINED_DIGIT_MOMENTUM_STRATEGY] });
        await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, settings, account);
        engine.subscribe(() => order.push(`notification:${engine.snapshot.state}`));
        [1, 2, 3, 4, 6].forEach((digit, index) => engine.ingest_tick({ ...tick(index + 1), digit }));
        expect(order[0]).toBe('proposal');
        expect(order).toContain('notification:PURCHASING');
        expect(gateway.request_proposal).toHaveBeenCalledTimes(1);
        await engine.stop();
        resolveProposal({ ask_price: 0.5, expires_at: Date.now() + 60000, id: 'proposal-42', payout: 0.95 });
        await flushEngine();
        expect(gateway.purchase).not.toHaveBeenCalled();
    });

    it('publishes a rejected momentum signal without dispatching a proposal', async () => {
        const { gateway } = createGateway();
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [COMBINED_DIGIT_MOMENTUM_STRATEGY] });
        await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, settings, account);
        await engine.set_account({ ...account, balance: 0.1 });
        const states: string[] = [];
        engine.subscribe(() => states.push(engine.snapshot.state));
        [1, 2, 3, 4, 6].forEach((digit, index) => engine.ingest_tick({ ...tick(index + 1), digit }));
        expect(gateway.request_proposal).not.toHaveBeenCalled();
        expect(states).toContain('ANALYSING');
        expect(engine.snapshot.events.some(event => event.level === 'warning')).toBe(true);
    });

    it('buys a fresh momentum signal, settles once, and waits for a new signal for recovery', async () => {
        const { emit, gateway } = createGateway();
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [COMBINED_DIGIT_MOMENTUM_STRATEGY], now: () => 10 });
        await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, { ...settings, strategy_settings: { instant_recovery_mode: false, payout_recovery: false } }, account);
        [1, 2, 3, 4, 6].forEach((digit, index) => engine.ingest_tick({ ...tick(index + 1), digit }));
        await flushEngine();
        expect(gateway.request_proposal).toHaveBeenCalledWith(expect.objectContaining({ barrier: 2, contract_type: 'DIGITOVER', amount: 0.5 }));
        expect(engine.snapshot.active_contract).toMatchObject({ account_id: 'VRT100', amount: 0.5, barrier: 2, contract_id: '42', contract_type: 'DIGITOVER' });
        engine.ingest_tick({ ...tick(6), digit: 8 });
        emit({ contract_id: '42', date_expiry: 7, is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        emit({ contract_id: '42', date_expiry: 7, is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(engine.snapshot.history).toHaveLength(1);
        expect(engine.snapshot.active_contract).toBeNull();
        expect(engine.snapshot.stake.current_stake).toBe(0.5);
        expect(gateway.purchase).toHaveBeenCalledTimes(1);
        [5, 5, 9, 8, 5].forEach((digit, index) => engine.ingest_tick({ ...tick(index + 7), digit }));
        await flushEngine();
        expect(gateway.request_proposal).toHaveBeenLastCalledWith(expect.objectContaining({ barrier: 7, contract_type: 'DIGITUNDER', amount: 0.5 }));
    });

    it('does not buy a momentum signal after a newer tick arrives during proposal', async () => {
        const { gateway } = createGateway();
        let resolveProposal!: (value: { ask_price: number; expires_at: number; id: string; payout: number }) => void;
        gateway.request_proposal.mockReturnValue(new Promise(resolve => { resolveProposal = resolve; }));
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [COMBINED_DIGIT_MOMENTUM_STRATEGY], now: () => 10 });
        await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, settings, account);
        [1, 2, 3, 4, 6, 8].forEach((digit, index) => engine.ingest_tick({ ...tick(index + 1), digit }));
        resolveProposal({ ask_price: 0.5, expires_at: Date.now() + 60000, id: 'proposal-42', payout: 0.95 });
        await flushEngine();
        expect(gateway.purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('ANALYSING');
    });

    it('requires five fresh momentum ticks after reconnecting', async () => {
        const { gateway } = createGateway();
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [COMBINED_DIGIT_MOMENTUM_STRATEGY], now: () => 10 });
        await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, settings, account);
        [1, 2, 3, 4].forEach((digit, index) => engine.ingest_tick({ ...tick(index + 1), digit }));
        await engine.on_connection_change(false);
        await engine.on_connection_change(true);
        engine.ingest_tick({ ...tick(5), digit: 6 });
        await flushEngine();
        expect(gateway.request_proposal).not.toHaveBeenCalled();
        [1, 2, 3, 4, 6].forEach((digit, index) => engine.ingest_tick({ ...tick(index + 6), digit }));
        await flushEngine();
        expect(gateway.request_proposal).toHaveBeenCalledTimes(1);
    });
    it('remains inert when production execution is disabled', async () => {
        const { gateway } = createGateway();
        const engine = new TradingEngine({ execution_enabled: false, gateway, strategies: [strategy] });

        await expect(engine.start(strategy.id, settings, account)).resolves.toBe(false);
        expect(engine.snapshot.state).toBe('IDLE');
        expect(gateway.request_proposal).not.toHaveBeenCalled();
        expect(gateway.purchase).not.toHaveBeenCalled();
    });

    it('prevents duplicate purchases during rapid incoming ticks', async () => {
        const { gateway } = createGateway();
        let resolvePurchase!: (value: { buy_price: number; contract_id: string; payout: number; purchase_time: number }) => void;
        gateway.purchase.mockReturnValue(new Promise(resolve => { resolvePurchase = resolve; }));
        const engine = await startEngine(gateway);

        engine.ingest_tick(tick(1));
        engine.ingest_tick(tick(2));
        await flushEngine();
        expect(gateway.request_proposal).toHaveBeenCalledTimes(1);
        expect(gateway.purchase).toHaveBeenCalledTimes(1);

        resolvePurchase({ buy_price: 0.5, contract_id: '42', payout: 0.95, purchase_time: 1 });
        await flushEngine();
        expect(engine.snapshot.active_contract_id).toBe('42');
    });

    it('settles a contract exactly once and only then advances Martingale', async () => {
        const { emit, gateway } = createGateway();
        const engine = await startEngine(gateway);

        engine.ingest_tick(tick(1));
        await flushEngine();
        emit({ contract_id: '42', date_expiry: 2, entry_spot: 100, exit_spot: 99, is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        emit({ contract_id: '42', date_expiry: 2, is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });

        expect(engine.snapshot.performance.total_trades).toBe(1);
        expect(engine.snapshot.performance.total_losses).toBe(1);
        expect(engine.snapshot.stake).toEqual({ current_stake: 1, martingale_level: 1 });
        expect(engine.snapshot.history).toHaveLength(1);
        expect(engine.snapshot.state).toBe('ANALYSING');
    });

    it('sends a currency-rounded recovery stake after a loss', async () => {
        const { emit, gateway } = createGateway();
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [strategy], now: () => 10 });
        await engine.start(strategy.id, { ...settings, martingale_multiplier: 1.35 }, account);
        engine.ingest_tick(tick(1));
        await flushEngine();
        emit({ contract_id: '42', date_expiry: 2, is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(engine.snapshot.stake.current_stake).toBe(0.68);
        engine.ingest_tick(tick(2));
        await flushEngine();
        expect(gateway.request_proposal).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 0.68 }));
        expect(gateway.purchase).toHaveBeenLastCalledWith('proposal-42', 0.68);
    });

    it('checks the normalized initial stake against balance and maximum limits', async () => {
        const { gateway } = createGateway();
        gateway.request_proposal.mockResolvedValue({ ask_price: 0.3, expires_at: Date.now() + 60000, id: 'proposal-42', payout: 0.55 });
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [strategy], now: () => 10 });
        await expect(engine.start(strategy.id, { ...settings, initial_stake: 0.1 + 0.2, max_stake: 0.3 }, { ...account, balance: 0.3 })).resolves.toBe(true);
        engine.ingest_tick(tick(1));
        await flushEngine();
        expect(gateway.request_proposal).toHaveBeenCalledWith(expect.objectContaining({ amount: 0.3 }));
    });

    it('does not send a purchase after Stop invalidates a pending proposal', async () => {
        const { gateway } = createGateway();
        let resolveProposal!: (value: { ask_price: number; expires_at: number; id: string; payout: number }) => void;
        gateway.request_proposal.mockReturnValue(new Promise(resolve => { resolveProposal = resolve; }));
        const engine = await startEngine(gateway);

        engine.ingest_tick(tick(1));
        await Promise.resolve();
        await engine.stop();
        resolveProposal({ ask_price: 0.5, expires_at: Date.now() + 60000, id: 'proposal-42', payout: 0.95 });
        await flushEngine();

        expect(gateway.purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it('clears pre-start ticks and enters only from fresh live identical digits', async () => {
        const { gateway } = createGateway();
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [IDENTICAL_DIGIT_PRO_STRATEGY], now: () => 10 });
        const identicalSettings = { ...settings, strategy_settings: { over_barrier: '2', under_barrier: '7', one_trade_per_identical_digit_streak: true } };

        engine.ingest_tick({ ...tick(2), digit: 2 });
        engine.ingest_tick({ ...tick(3), digit: 2 });
        await expect(engine.start(IDENTICAL_DIGIT_PRO_STRATEGY.id, identicalSettings, account)).resolves.toBe(true);

        engine.ingest_tick({ ...tick(4), digit: 2 });
        await flushEngine();
        expect(gateway.request_proposal).not.toHaveBeenCalled();

        engine.ingest_tick({ ...tick(5), digit: 2 });
        await flushEngine();
        expect(gateway.request_proposal).toHaveBeenCalledTimes(1);
        expect(gateway.request_proposal).toHaveBeenCalledWith(expect.objectContaining({ barrier: 2, contract_type: 'DIGITOVER' }));
    });

    it('allows only one purchase for an identical-digit streak by default', async () => {
        const { emit, gateway } = createGateway();
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [IDENTICAL_DIGIT_PRO_STRATEGY], now: () => 10 });
        const identicalSettings = { ...settings, strategy_settings: { over_barrier: '2', under_barrier: '7', one_trade_per_identical_digit_streak: true } };
        await engine.start(IDENTICAL_DIGIT_PRO_STRATEGY.id, identicalSettings, account);

        engine.ingest_tick({ ...tick(1), digit: 4 });
        engine.ingest_tick({ ...tick(2), digit: 4 });
        await flushEngine();
        emit({ contract_id: '42', date_expiry: 3, is_sold: 1, payout: 0.95, profit: 0.45, status: 'won' });
        engine.ingest_tick({ ...tick(3), digit: 4 });
        await flushEngine();

        expect(gateway.purchase).toHaveBeenCalledTimes(1);
    });

    it('stops safely when a submitted purchase outcome is unknown', async () => {
        const { gateway } = createGateway();
        gateway.purchase.mockRejectedValue({ code: 'NetworkError', message: 'socket interrupted' });
        const engine = await startEngine(gateway);

        engine.ingest_tick(tick(1));
        await flushEngine();

        expect(engine.snapshot.state).toBe('ERROR');
        expect(engine.snapshot.error).toMatch(/outcome is unknown/i);
        await engine.on_connection_change(false);
        await engine.on_connection_change(true);
        engine.ingest_tick(tick(2));
        expect(gateway.purchase).toHaveBeenCalledTimes(1);
        expect(engine.snapshot.state).toBe('ERROR');
    });

    it('reconciles and restores the single active contract after reconnection without replaying a buy', async () => {
        const { gateway } = createGateway();
        const engine = await startEngine(gateway);

        engine.ingest_tick(tick(1));
        await flushEngine();
        await engine.on_connection_change(false);
        expect(engine.snapshot.state).toBe('RECONNECTING');
        await engine.on_connection_change(true);

        expect(gateway.reconcile_contract).toHaveBeenCalledWith('42');
        expect(gateway.purchase).toHaveBeenCalledTimes(1);
        expect(engine.snapshot.state).toBe('CONTRACT_ACTIVE');
    });

    it('does not transfer a live session to another account', async () => {
        const { gateway } = createGateway();
        const engine = await startEngine(gateway);

        engine.ingest_tick(tick(1));
        await flushEngine();
        await expect(engine.set_account({ ...account, loginid: 'CR900', is_virtual: false })).resolves.toBe(false);

        expect(engine.snapshot.state).toBe('STOPPING');
        expect(gateway.purchase).toHaveBeenCalledTimes(1);
    });
});

describe('engine risk, stake, and bounded market processing', () => {
    it('enforces stake, stop-loss, take-profit, balance, and exposure limits', () => {
        expect(checkPurchaseRisk({ available_balance: 0.4 }, { active_exposure: 0, consecutive_losses: 0, session_profit_loss: 0 }, 0.5)).toMatchObject({ allowed: false });
        expect(checkPurchaseRisk({ max_trade_exposure: 1 }, { active_exposure: 0.75, consecutive_losses: 0, session_profit_loss: 0 }, 0.5)).toMatchObject({ allowed: false });
        expect(checkPurchaseRisk({ session_stop_loss: 1 }, { active_exposure: 0, consecutive_losses: 0, session_profit_loss: -0.8 }, 0.5)).toMatchObject({ allowed: false });
        expect(checkPurchaseRisk({ session_take_profit: 1 }, { active_exposure: 0, consecutive_losses: 0, session_profit_loss: 1 }, 0.5)).toMatchObject({ allowed: false });
    });

    it('resets stake after a confirmed win and never changes it for an invalid staking mode', () => {
        const current = { current_stake: 1, martingale_level: 1 };
        expect(applyConfirmedSettlementToStake(current, { profit_loss: 0.9, status: 'won' }, settings)).toMatchObject({
            state: { current_stake: 0.5, martingale_level: 0 },
        });
        expect(applyConfirmedSettlementToStake(current, { profit_loss: -1, status: 'lost' }, { ...settings, compound_profit: true })).toMatchObject({ state: current });
        expect(getInitialStakeState(settings)).toEqual({ current_stake: 0.5, martingale_level: 0 });
    });

    it('rounds recovery and compounded stakes while respecting the configured maximum', () => {
        const fractional = { ...settings, martingale_multiplier: 1.5 };
        expect(applyConfirmedSettlementToStake({ current_stake: 0.75, martingale_level: 1 }, { profit_loss: -0.75, status: 'lost' }, fractional).state.current_stake).toBe(1.13);
        expect(applyConfirmedSettlementToStake({ current_stake: 0.75, martingale_level: 1 }, { profit_loss: -0.75, status: 'lost' }, { ...fractional, max_stake: 1.12 }).error).toMatch(/maximum stake/i);
        expect(applyConfirmedSettlementToStake({ current_stake: 0.5, martingale_level: 0 }, { profit_loss: 0.126, status: 'won' }, { ...settings, martingale: false, compound_profit: true, max_stake: 0.625 }).state.current_stake).toBe(0.62);
        expect(applyConfirmedSettlementToStake({ current_stake: 0.000001, martingale_level: 0 }, { profit_loss: -0.000001, status: 'lost' }, { ...settings, currency: 'BTC', initial_stake: 0.000001, martingale_multiplier: 1.235 }).state.current_stake).toBe(0.00000124);
        expect(getInitialStakeState({ initial_stake: 0.1 + 0.2, currency: 'USD' }).current_stake).toBe(0.3);
        expect(prepareDigitContract(settings, { barrier: 2, contract_type: 'DIGITOVER' }, 0.1 + 0.2).amount).toBe(0.3);
        expect(() => prepareDigitContract(settings, { barrier: 2, contract_type: 'DIGITOVER' }, 0.501)).toThrow(/2 decimal places/);
    });

    it('maintains a fixed-size rolling buffer and correct trailing-zero digits', () => {
        const buffer = new RollingTickBuffer(3);
        const startedAt = performance.now();
        for (let epoch = 1; epoch <= 10000; epoch += 1) buffer.push(tick(epoch));
        const elapsedMs = performance.now() - startedAt;

        expect(buffer.size).toBe(3);
        expect(buffer.to_array().map(item => item.epoch)).toEqual([9998, 9999, 10000]);
        expect(extractTickDigit(100.2, 0.01)).toBe(0);
        expect(extractTickDigit(100.27, 0.01)).toBe(7);
        expect(extractTickDigit(100.0000001, 0.0000001)).toBe(1);
        expect(extractTickDigit(100.0000001, 0.00000001)).toBe(0);
        expect(elapsedMs).toBeLessThan(500);
        console.info(`[Strategy Hub benchmark] 10,000 bounded tick-buffer writes: ${elapsedMs.toFixed(2)} ms`);
    });
});
