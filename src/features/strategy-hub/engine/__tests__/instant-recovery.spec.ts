import { COMBINED_DIGIT_MOMENTUM_STRATEGY as COMBINED_DEFINITION } from '../../strategies/combined-digit-momentum';
import { TradingEngine } from '../trading-engine';
import type { ContractUpdate, EngineSettings, TradingAccount, TradingGateway } from '../types';

const account: TradingAccount = { balance: 100, currency: 'USD', is_virtual: true, loginid: 'VRT1' };
// Exercise the existing generic instant-recovery path independently of the new strategy policy.
const COMBINED_DIGIT_MOMENTUM_STRATEGY = { ...COMBINED_DEFINITION, create_recovery: undefined };
const settings: EngineSettings = {
    compound_profit: false, currency: 'USD', duration: 2, duration_unit: 't', initial_stake: 0.5,
    martingale: true, martingale_multiplier: 2, max_martingale_steps: 5, symbol: '1HZ100V', strategy_settings: {},
};
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const setup = async (overrides: Partial<EngineSettings> = {}, accountOverride: Partial<TradingAccount> = {}) => {
    const listeners = new Map<string, (update: ContractUpdate) => void>();
    const captured = new Map<string, (update: ContractUpdate) => void>();
    let id = 40;
    const purchaseDirect = jest.fn(async () => ({ buy_price: 0.5, contract_id: String(++id), payout: 0.95, purchase_time: 1 }));
    const gateway: TradingGateway = {
        purchase: jest.fn(),
        purchase_direct: purchaseDirect,
        reconcile_contract: jest.fn().mockResolvedValue(null),
        request_proposal: jest.fn(),
        subscribe_contract: (contractId, listener) => {
            listeners.set(contractId, listener);
            captured.set(contractId, listener);
            return { unsubscribe: () => listeners.delete(contractId) };
        },
        supports_direct_purchase: true,
    };
    const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [COMBINED_DIGIT_MOMENTUM_STRATEGY] });
    await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, { ...settings, ...overrides }, { ...account, ...accountOverride });
    const emit = (update: ContractUpdate) => listeners.get(update.contract_id)?.(update);
    const feed = (digits: number[], offset = 0) => digits.forEach((digit, index) => engine.ingest_tick({
        digit, epoch: index + offset + 1, quote: 100 + digit / 100, received_at: performance.now(),
    }));
    const emitLate = (update: ContractUpdate) => captured.get(update.contract_id)?.(update);
    return { emit, emitLate, engine, feed, gateway, purchaseDirect };
};

describe('settlement-confirmed instant recovery', () => {
    it.each([
        [[1, 2, 3, 4, 6], 'DIGITOVER', 2],
        [[4, 6, 3, 5, 8], 'DIGITOVER', 3],
        [[9, 8, 6, 5, 3], 'DIGITUNDER', 7],
        [[5, 4, 6, 3, 1], 'DIGITUNDER', 6],
    ])('reuses contract and barrier after confirmed loss for %s', async (digits, type, barrier) => {
        const { emit, emitLate, engine, feed, purchaseDirect } = await setup();
        feed(digits as number[]);
        await flush();
        const update = { contract_id: '41', date_expiry: 20, is_sold: 1, payout: 0, profit: -0.5, status: 'lost' };
        emit(update);
        expect(purchaseDirect).toHaveBeenCalledTimes(2);
        expect(purchaseDirect).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 1, barrier, contract_type: type, duration: 2 }), 1);
        await flush();
        expect(engine.snapshot.active_contract_id).toBe('42');
        emitLate(update);
        expect(engine.snapshot.history).toHaveLength(1);
        emit({ contract_id: '42', date_expiry: 21, is_sold: 1, payout: 0, profit: -1, status: 'lost' });
        expect(purchaseDirect).toHaveBeenCalledTimes(2);
        expect(engine.snapshot.stake.current_stake).toBe(2);
        expect(engine.snapshot.state).toBe('ANALYSING');
    });

    it('resets stake on a recovery win and reports both settled trades once', async () => {
        const { emit, engine, feed, purchaseDirect } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        emit({ contract_id: '42', is_sold: 1, payout: 1.9, profit: 0.9, status: 'won' });
        expect(purchaseDirect).toHaveBeenCalledTimes(2);
        expect(engine.snapshot.stake.current_stake).toBe(0.5);
        expect(engine.snapshot.performance).toMatchObject({ total_trades: 2, total_wins: 1, total_losses: 1 });
        expect(engine.snapshot.history).toHaveLength(2);
    });

    it('permits one new recovery only after a subsequent normal strategy entry', async () => {
        const { emit, feed, purchaseDirect } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        emit({ contract_id: '42', is_sold: 1, payout: 0, profit: -1, status: 'lost' });
        expect(purchaseDirect).toHaveBeenCalledTimes(2);
        feed([1, 2, 3, 4, 6], 10);
        await flush();
        expect(purchaseDirect).toHaveBeenCalledTimes(3);
        emit({ contract_id: '43', is_sold: 1, payout: 0, profit: -2, status: 'lost' });
        expect(purchaseDirect).toHaveBeenCalledTimes(4);
    });

    it('does not recover for uncertain outcomes or while the contract is open', async () => {
        const { emit, feed, purchaseDirect } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', status: 'open', profit: -0.5 });
        emit({ contract_id: '41', status: 'lost', is_sold: 1 });
        emit({ contract_id: '41', status: 'LOST', is_sold: 1 });
        emit({ contract_id: '41', status: 'lost', is_sold: 0, payout: 0, profit: -0.5 });
        emit({ contract_id: '41', status: 'lost', is_sold: 1, payout: 0, profit: 0 });
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
        emit({ contract_id: '41', status: 'lost', is_sold: 1, payout: 0, profit: -0.5 });
        expect(purchaseDirect).toHaveBeenCalledTimes(2);
    });

    it.each([
        [{ max_stake: 0.75 }, {}],
        [{ session_stop_loss: 1.2 }, {}],
        [{ max_consecutive_losses: 1 }, {}],
        [{ max_martingale_steps: 0 }, {}],
        [{}, { balance: 1 }],
    ])('blocks recovery when an updated risk limit is reached', async (overrides, accountOverride) => {
        const { emit, feed, purchaseDirect } = await setup(overrides, accountOverride);
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
    });

    it('never recovers after Stop, and disabled mode waits for a fresh signal', async () => {
        const stopped = await setup();
        stopped.feed([1, 2, 3, 4, 6]);
        await flush();
        await stopped.engine.stop();
        stopped.emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(stopped.purchaseDirect).toHaveBeenCalledTimes(1);

        const disabled = await setup({ strategy_settings: { instant_recovery_mode: false } });
        disabled.feed([1, 2, 3, 4, 6]);
        await flush();
        disabled.emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(disabled.purchaseDirect).toHaveBeenCalledTimes(1);
        expect(disabled.engine.snapshot.state).toBe('ANALYSING');
    });

    it('uses the unchanged initial stake when Martingale is disabled', async () => {
        const { emit, feed, purchaseDirect } = await setup({ martingale: false });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(purchaseDirect).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 0.5, barrier: 2 }), 0.5);
    });

    it('checks a currency-normalized remaining balance without a floating-point false rejection', async () => {
        const { emit, feed, purchaseDirect } = await setup({ initial_stake: 0.15, martingale_multiplier: 6.6666666667 }, { balance: 1.15 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.15, status: 'lost' });
        expect(purchaseDirect).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 1 }), 1);
    });

    it('stops at take profit after a normal win without requesting recovery', async () => {
        const { emit, engine, feed, purchaseDirect } = await setup({ session_take_profit: 0.4 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0.95, profit: 0.45, status: 'won' });
        await flush();
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it('blocks recovery when the available balance is unknown', async () => {
        const { emit, engine, feed, purchaseDirect } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        await engine.set_account({ ...account, balance: Number.NaN });
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
    });

    it('handles settlement delivered synchronously while the original purchase is finishing', async () => {
        let id = 40;
        const purchaseDirect = jest.fn(async () => ({ buy_price: 0.5, contract_id: String(++id), payout: 0.95, purchase_time: 1 }));
        const gateway: TradingGateway = {
            purchase: jest.fn(), purchase_direct: purchaseDirect, reconcile_contract: jest.fn(), request_proposal: jest.fn(), supports_direct_purchase: true,
            subscribe_contract: (contractId, listener) => {
                if (contractId === '41') listener({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
                return { unsubscribe: jest.fn() };
            },
        };
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [COMBINED_DIGIT_MOMENTUM_STRATEGY] });
        await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, settings, account);
        [1, 2, 3, 4, 6].forEach((digit, index) => engine.ingest_tick({ digit, epoch: index + 1, quote: 100 + digit / 100, received_at: performance.now() }));
        await flush();
        expect(purchaseDirect).toHaveBeenCalledTimes(2);
        expect(engine.snapshot.active_contract_id).toBe('42');
        expect(engine.snapshot.state).toBe('CONTRACT_ACTIVE');
    });

    it('waits for reconnection reconciliation before recovering a confirmed loss', async () => {
        const { emit, engine, feed, gateway, purchaseDirect } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        await engine.on_connection_change(false);
        const loss = { contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' };
        emit(loss);
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
        (gateway.reconcile_contract as jest.Mock).mockResolvedValue(loss);
        await engine.on_connection_change(true);
        expect(purchaseDirect).toHaveBeenCalledTimes(2);
        await flush();
        expect(engine.snapshot.active_contract_id).toBe('42');
    });

    it.each(['stop', 'reconnect'])('cancels a pending recovery proposal after %s', async action => {
        const listeners = new Map<string, (update: ContractUpdate) => void>();
        let resolveRecovery!: (value: { ask_price: number; expires_at: number; id: string; payout: number }) => void;
        const requestProposal = jest.fn()
            .mockResolvedValueOnce({ ask_price: 0.5, expires_at: Date.now() + 60000, id: 'first', payout: 0.95 });
        const purchase = jest.fn().mockResolvedValue({ buy_price: 0.5, contract_id: '41', payout: 0.95, purchase_time: 1 });
        const gateway: TradingGateway = {
            purchase, request_proposal: requestProposal, reconcile_contract: jest.fn().mockResolvedValue(null),
            subscribe_contract: (id, listener) => { listeners.set(id, listener); return { unsubscribe: () => listeners.delete(id) }; },
        };
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [COMBINED_DIGIT_MOMENTUM_STRATEGY] });
        await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, settings, account);
        [1, 2, 3, 4, 6].forEach((digit, index) => engine.ingest_tick({ digit, epoch: index + 1, quote: 100 + digit / 100, received_at: performance.now() }));
        await flush();
        let submittedAt = 0;
        requestProposal.mockImplementationOnce(() => {
            submittedAt = performance.now();
            return new Promise(resolve => { resolveRecovery = resolve; });
        });
        const started = performance.now();
        listeners.get('41')?.({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(requestProposal).toHaveBeenCalledTimes(2);
        expect(submittedAt).toBeGreaterThanOrEqual(started);
        console.info(`[Instant Recovery benchmark] settlement callback to proposal request: ${(submittedAt - started).toFixed(3)} ms`);
        if (action === 'stop') await engine.stop();
        else {
            await engine.on_connection_change(false);
            await engine.on_connection_change(true);
        }
        resolveRecovery({ ask_price: 1, expires_at: Date.now() + 60000, id: 'recovery', payout: 1.9 });
        await flush();
        expect(purchase).toHaveBeenCalledTimes(1);
        expect(engine.snapshot.state).toBe(action === 'stop' ? 'STOPPED' : 'ANALYSING');
    });

    it('buys the recovery proposal even if more ticks arrive while it is pending', async () => {
        const listeners = new Map<string, (update: ContractUpdate) => void>();
        let resolveRecovery!: (value: { ask_price: number; expires_at: number; id: string; payout: number }) => void;
        const requestProposal = jest.fn()
            .mockResolvedValueOnce({ ask_price: 0.5, expires_at: Date.now() + 60000, id: 'first', payout: 0.95 })
            .mockImplementationOnce(() => new Promise(resolve => { resolveRecovery = resolve; }));
        const purchase = jest.fn()
            .mockResolvedValueOnce({ buy_price: 0.5, contract_id: '41', payout: 0.95, purchase_time: 1 })
            .mockResolvedValueOnce({ buy_price: 1, contract_id: '42', payout: 1.9, purchase_time: 2 });
        const gateway: TradingGateway = {
            purchase, request_proposal: requestProposal, reconcile_contract: jest.fn().mockResolvedValue(null),
            subscribe_contract: (id, listener) => { listeners.set(id, listener); return { unsubscribe: () => listeners.delete(id) }; },
        };
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [COMBINED_DIGIT_MOMENTUM_STRATEGY] });
        await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, settings, account);
        [1, 2, 3, 4, 6].forEach((digit, index) => engine.ingest_tick({ digit, epoch: index + 1, quote: 100 + digit / 100, received_at: performance.now() }));
        await flush();
        listeners.get('41')?.({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        engine.ingest_tick({ digit: 9, epoch: 6, quote: 100.09, received_at: performance.now() });
        resolveRecovery({ ask_price: 1, expires_at: Date.now() + 60000, id: 'recovery', payout: 1.9 });
        await flush();
        expect(purchase).toHaveBeenLastCalledWith('recovery', 1);
        expect(engine.snapshot.active_contract_id).toBe('42');
    });

    it('submits before notifying UI listeners and measures local settlement-to-request time', async () => {
        const { emit, engine, feed, purchaseDirect } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        let submittedAt = 0;
        let lossesAtRequest = 0;
        let historyAtRequest = -1;
        purchaseDirect.mockImplementationOnce(async () => {
            submittedAt = performance.now();
            lossesAtRequest = engine.snapshot.performance.total_losses;
            historyAtRequest = engine.snapshot.history.length;
            return { buy_price: 1, contract_id: '42', payout: 1.9, purchase_time: 2 };
        });
        const listener = jest.fn(() => expect(purchaseDirect).toHaveBeenCalledTimes(2));
        const unsubscribe = engine.subscribe(listener);
        const started = performance.now();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        const latency = submittedAt - started;
        expect(submittedAt).toBeGreaterThanOrEqual(started);
        expect(lossesAtRequest).toBe(1);
        expect(historyAtRequest).toBe(0);
        expect(listener).toHaveBeenCalled();
        console.info(`[Instant Recovery benchmark] settlement callback to recovery request: ${latency.toFixed(3)} ms`);
        unsubscribe();
        await flush();
    });
});
