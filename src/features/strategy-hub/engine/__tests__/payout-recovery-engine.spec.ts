import { COMBINED_DIGIT_MOMENTUM_STRATEGY } from '../../strategies/combined-digit-momentum';
import { IDENTICAL_DIGIT_PRO_STRATEGY } from '../../strategies/identical-digit-pro';
import { TradingEngine } from '../trading-engine';
import type { ContractUpdate, EngineSettings, TradingAccount, TradingGateway } from '../types';

const account: TradingAccount = { balance: 100, currency: 'USD', is_virtual: true, loginid: 'VRT1' };
const settings: EngineSettings = { compound_profit: false, currency: 'USD', duration: 2, duration_unit: 't', initial_stake: 0.5, martingale: true, martingale_multiplier: 99, symbol: '1HZ100V', strategy_settings: {} };
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const setup = async (overrides: Partial<EngineSettings> = {}, accountOverride: Partial<TradingAccount> = {}) => {
    const listeners = new Map<string, (update: ContractUpdate) => void>();
    const captured = new Map<string, (update: ContractUpdate) => void>();
    let nextId = 40;
    const purchaseDirect = jest.fn(async () => ({ buy_price: 0.5, contract_id: String(++nextId), payout: 0.695, purchase_time: 1 }));
    const requestProposal = jest.fn(async (parameters: { amount: number }) => ({
        ask_price: parameters.amount, payout: Number((parameters.amount * 1.39).toFixed(4)), id: `quote-${parameters.amount}`, expires_at: Date.now() + 60000,
    }));
    const purchase = jest.fn(async (_id: string, price: number) => ({ buy_price: price, contract_id: String(++nextId), payout: Number((price * 1.39).toFixed(4)), purchase_time: 2 }));
    const gateway: TradingGateway = {
        purchase, purchase_direct: purchaseDirect, request_proposal: requestProposal, supports_direct_purchase: true,
        reconcile_contract: jest.fn().mockResolvedValue(null),
        subscribe_contract: (id, callback) => { listeners.set(id, callback); captured.set(id, callback); return { unsubscribe: () => listeners.delete(id) }; },
    };
    const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [COMBINED_DIGIT_MOMENTUM_STRATEGY, IDENTICAL_DIGIT_PRO_STRATEGY] });
    await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, { ...settings, ...overrides }, { ...account, ...accountOverride });
    const feed = (digits: number[], offset = 0) => digits.forEach((digit, index) => engine.ingest_tick({ digit, epoch: offset + index + 1, quote: 100 + digit / 100, received_at: performance.now() }));
    const emit = (update: ContractUpdate) => listeners.get(update.contract_id)?.(update);
    const emitLate = (update: ContractUpdate) => captured.get(update.contract_id)?.(update);
    return { engine, feed, emit, emitLate, gateway, purchase, purchaseDirect, requestProposal };
};

describe('Combined Digit Momentum payout recovery', () => {
    it('blocks new entries while queued cluster settings are invalid and resumes on a fresh tick after correction', async () => {
        const { engine, feed, purchaseDirect } = await setup();
        engine.update_live_strategy_settings({ momentum_mode: 'cluster', cluster_window: '5', cluster_minimum: '6' });
        feed([8, 8, 8, 8, 8]);
        await flush();
        expect(purchaseDirect).not.toHaveBeenCalled();
        engine.update_live_strategy_settings({ cluster_minimum: '4' });
        expect(purchaseDirect).not.toHaveBeenCalled();
        feed([8], 5);
        await flush();
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['combined', [1, 2, 3, 4, 6], 2], ['cluster', [8, 6, 9, 4, 7], 3], ['directional', [1, 3, 5], 2],
    ])('preserves immediate payout recovery in %s mode', async (mode, digits, barrier) => {
        const { engine, feed, emit, purchase, requestProposal } = await setup({ strategy_settings: { momentum_mode: mode as string } });
        feed(digits as number[]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await flush();
        expect(requestProposal).toHaveBeenCalledTimes(2);
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ barrier, contract_type: 'DIGITOVER', amount: 1.29 }));
        expect(purchase).toHaveBeenCalledTimes(1);
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0.5);
    });

    it.each([
        ['combined', [1, 2, 3, 4, 6]], ['cluster', [8, 6, 9, 4, 7]], ['directional', [1, 3, 5]],
    ])('waits for a fresh %s signal when instant recovery is disabled', async (mode, digits) => {
        const { feed, emit, requestProposal } = await setup({ strategy_settings: { momentum_mode: mode as string, instant_recovery_mode: false } });
        feed(digits as number[]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        expect(requestProposal).not.toHaveBeenCalled();
        feed(mode === 'cluster' ? [8] : mode === 'directional' ? [7] : [8, 3, 5, 9], 10);
        await flush();
        expect(requestProposal).toHaveBeenCalled();
    });

    it('queues a mode change through an active contract and its instant recovery without resetting loss', async () => {
        const { engine, feed, emit, purchase, requestProposal } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        expect(engine.snapshot.active_contract?.strategy_name).toContain('Combined Momentum');
        expect(engine.update_live_strategy_settings({ momentum_mode: 'directional' })).toBe(true);
        expect(engine.snapshot.last_signal).toBeNull();
        expect(engine.snapshot.history).toHaveLength(0);
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await flush();
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ barrier: 2, contract_type: 'DIGITOVER' }));
        expect(engine.snapshot.active_contract?.strategy_name).toContain('Combined Momentum');
        emit({ contract_id: '42', is_sold: 1, profit: -1.29, status: 'lost' });
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(1.79);
        expect(purchase).toHaveBeenCalledTimes(1);
        feed([1, 3, 5], 10);
        await flush();
        expect(purchase).toHaveBeenCalledTimes(2);
        expect(engine.snapshot.active_contract?.strategy_name).toContain('Directional Only');
        expect(engine.snapshot.history).toHaveLength(2);
        expect(engine.snapshot.performance.total_trades).toBe(2);
    });

    it('keeps the original mode on a purchase already in flight', async () => {
        const { engine, feed, purchaseDirect } = await setup();
        let resolvePurchase!: (value: { buy_price: number; contract_id: string; payout: number; purchase_time: number }) => void;
        purchaseDirect.mockImplementationOnce(() => new Promise(resolve => { resolvePurchase = resolve; }));
        feed([1, 2, 3, 4, 6]);
        expect(engine.update_live_strategy_settings({ momentum_mode: 'cluster' })).toBe(true);
        resolvePurchase({ buy_price: 0.5, contract_id: '41', payout: 0.695, purchase_time: 1 });
        await flush();
        expect(engine.snapshot.active_contract?.strategy_name).toContain('Combined Momentum');
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
    });

    it('quotes twice and immediately buys the calculated stake after loss, independently of the global multiplier', async () => {
        const { engine, feed, emit, purchase, requestProposal } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        let initialQuoteAt = 0;
        let finalQuoteAt = 0;
        let purchaseAt = 0;
        requestProposal.mockImplementationOnce(async parameters => {
            initialQuoteAt = performance.now();
            return { ask_price: parameters.amount, payout: 0.695, id: 'probe', expires_at: Date.now() + 60000 };
        }).mockImplementationOnce(async parameters => {
            finalQuoteAt = performance.now();
            return { ask_price: parameters.amount, payout: 1.7931, id: 'quote-1.29', expires_at: Date.now() + 60000 };
        });
        purchase.mockImplementationOnce(async (_id, price) => {
            purchaseAt = performance.now();
            return { buy_price: price, contract_id: '42', payout: 1.7931, purchase_time: 2 };
        });
        const start = performance.now();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(requestProposal).toHaveBeenCalledTimes(1);
        await flush();
        expect(requestProposal).toHaveBeenCalledTimes(2);
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 1.29, barrier: 2, contract_type: 'DIGITOVER', duration: 2 }));
        expect(purchase).toHaveBeenCalledWith('quote-1.29', 1.29);
        expect(engine.snapshot.recovery).toMatchObject({ outstanding_loss: 0.5, step: 1 });
        emit({ contract_id: '42', is_sold: 1, payout: 1.8, profit: 0.51, status: 'won' });
        expect(engine.snapshot.recovery).toMatchObject({ outstanding_loss: 0, step: 0 });
        expect(engine.snapshot.history).toHaveLength(2);
        console.info(`[Payout recovery benchmark] settlement to initial quote: ${(initialQuoteAt - start).toFixed(3)} ms; final quote to purchase request: ${(purchaseAt - finalQuoteAt).toFixed(3)} ms (mock gateway)`);
    });

    it.each([0, 1, 1.5, 2, 100])('ignores global Martingale multiplier %s', async multiplier => {
        const { feed, emit, purchase } = await setup({ martingale_multiplier: multiplier });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        expect(purchase).toHaveBeenLastCalledWith('quote-1.29', 1.29);
    });

    it('adds a failed instant recovery and reprices the next selected contract', async () => {
        const { engine, feed, emit, emitLate, purchase, requestProposal } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        emitLate({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0.5);
        emit({ contract_id: '42', is_sold: 1, payout: 0, profit: -1.29, status: 'lost' });
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(1.79);
        expect(purchase).toHaveBeenCalledTimes(1);
        requestProposal.mockImplementation(async parameters => ({ ask_price: parameters.amount, payout: Number((parameters.amount * 1.62).toFixed(4)), id: `q62-${parameters.amount}`, expires_at: Date.now() + 60000 }));
        feed([4, 6, 3, 5, 8], 10);
        await flush();
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 2.89, barrier: 3, contract_type: 'DIGITOVER' }));
        expect(purchase).toHaveBeenLastCalledWith('q62-2.89', 2.89);
    });

    it('does not credit an indicative payout when the confirmed result is a loss', async () => {
        const { engine, feed, emit } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0.695, profit: -0.5, status: 'lost' });
        await flush();
        expect(engine.snapshot.history[0]).toMatchObject({ payout: '0', profit_loss: '-0.5' });
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0.5);
    });

    it('does not inflate the available-balance limit with a losing contract’s indicative payout', async () => {
        const { engine, feed, emit, purchase } = await setup({}, { balance: 1 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0.695, profit: -0.5, status: 'lost' });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it('waits for the actual purchase price before accounting or recovery', async () => {
        const { engine, feed, emit, purchaseDirect, requestProposal } = await setup();
        purchaseDirect.mockResolvedValueOnce({ buy_price: Number.NaN, contract_id: '41', payout: 0.695, purchase_time: 1 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        expect(engine.snapshot.active_contract).toBeNull();
        expect(engine.snapshot.active_contract_id).toBe('41');
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(requestProposal).not.toHaveBeenCalled();
        emit({ contract_id: '41', buy_price: 0.5, is_sold: 1, profit: -0.5, status: 'lost' });
        expect(requestProposal).toHaveBeenCalledTimes(1);
        await flush();
        expect(engine.snapshot.history[0]).toMatchObject({ stake: '0.5', payout: '0' });
    });

    it('retains a partial win and uses a new quote for the remaining loss', async () => {
        const { engine, feed, emit, purchase, requestProposal } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        emit({ contract_id: '42', is_sold: 1, payout: 1.49, profit: 0.2, status: 'won' });
        expect(engine.snapshot.recovery).toMatchObject({ outstanding_loss: 0.3, step: 1 });
        expect(engine.snapshot.events.some(event => /Recovered 0\.2 USD; remaining loss 0\.3 USD/.test(event.detail))).toBe(true);
        feed([4, 6, 3, 5, 8], 10);
        await flush();
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 0.77, barrier: 3 }));
        expect(purchase).toHaveBeenLastCalledWith('quote-0.77', 0.77);
    });

    it.each([
        [[1, 2, 3, 4, 6], 'DIGITOVER', 2, 1.39, 1.29],
        [[4, 6, 3, 5, 8], 'DIGITOVER', 3, 1.62, 0.81],
        [[9, 8, 6, 5, 3], 'DIGITUNDER', 7, 1.39, 1.29],
        [[5, 4, 6, 3, 1], 'DIGITUNDER', 6, 1.62, 0.81],
    ])('uses the actual next contract quote for %s', async (digits, type, barrier, ratio, amount) => {
        const { feed, emit, purchase, requestProposal } = await setup();
        requestProposal.mockImplementation(async parameters => ({ ask_price: parameters.amount, payout: Number((parameters.amount * Number(ratio)).toFixed(4)), id: `quote-${parameters.amount}`, expires_at: Date.now() + 60000 }));
        feed(digits as number[]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ amount, barrier, contract_type: type }));
        expect(purchase).toHaveBeenCalledWith(`quote-${amount}`, amount);
    });

    it('stops instead of purchasing when the calculated stake exceeds the maximum', async () => {
        const { engine, feed, emit, purchase } = await setup({ max_stake: 1 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
        expect(engine.snapshot.events.some(event => /maximum stake/i.test(event.detail))).toBe(true);
    });

    it.each([
        [{ session_stop_loss: 1.2 }, {}],
        [{ max_martingale_steps: 0 }, {}],
        [{ max_consecutive_losses: 1 }, {}],
        [{}, { balance: 1 }],
    ])('stops safely when a recovery risk limit is reached', async (overrides, accountOverride) => {
        const { engine, feed, emit, purchase } = await setup(overrides, accountOverride);
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it('never buys on an unavailable or non-positive payout', async () => {
        const { engine, feed, emit, purchase, requestProposal } = await setup();
        requestProposal.mockResolvedValue({ ask_price: 0.5, payout: 0.5, id: 'bad', expires_at: Date.now() + 60000 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it('waits for a fresh signal when instant recovery is disabled', async () => {
        const { engine, feed, emit, purchase, requestProposal } = await setup({ strategy_settings: { instant_recovery_mode: false } });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(requestProposal).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('ANALYSING');
        feed([4, 6, 3, 5, 8], 10);
        await flush();
        expect(purchase).toHaveBeenCalledTimes(1);
    });

    it('does not leak the strategy recovery state into a different strategy', async () => {
        const { engine, feed, emit } = await setup({ strategy_settings: { instant_recovery_mode: false } });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0.5);
        await expect(engine.start(IDENTICAL_DIGIT_PRO_STRATEGY.id, settings, account)).rejects.toThrow(/session is already active/i);
        await engine.stop();
        await engine.start(IDENTICAL_DIGIT_PRO_STRATEGY.id, settings, account);
        expect(engine.snapshot.recovery).toBeNull();
    });

    it('binds recovery state to its original account and starts a new account with no loss', async () => {
        const { engine, feed, emit } = await setup({ strategy_settings: { instant_recovery_mode: false } });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await engine.stop();
        const other = { ...account, loginid: 'VRT2' };
        await engine.set_account(other);
        expect(engine.snapshot.recovery_account_id).toBe('VRT1');
        await engine.start(COMBINED_DIGIT_MOMENTUM_STRATEGY.id, settings, other);
        expect(engine.snapshot.recovery_account_id).toBe('VRT2');
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0);
    });

    it('does not use payout recovery or the global multiplier when recovery is disabled', async () => {
        const { engine, feed, emit, purchaseDirect, requestProposal } = await setup({ strategy_settings: { payout_recovery: false }, martingale_multiplier: 200 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0);
        feed([4, 6, 3, 5, 8], 10);
        await flush();
        expect(purchaseDirect).toHaveBeenCalledTimes(2);
        expect(purchaseDirect).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 0.5 }), 0.5);
        expect(requestProposal).not.toHaveBeenCalled();
    });

    it('recalculates when the final quote has a lower payout', async () => {
        const { feed, emit, purchase, requestProposal } = await setup();
        requestProposal
            .mockResolvedValueOnce({ ask_price: 0.5, payout: 0.695, id: 'probe', expires_at: Date.now() + 60000 })
            .mockResolvedValueOnce({ ask_price: 1.29, payout: 1.677, id: 'changed', expires_at: Date.now() + 60000 })
            .mockResolvedValueOnce({ ask_price: 1.67, payout: 2.171, id: 'final', expires_at: Date.now() + 60000 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        expect(requestProposal).toHaveBeenCalledTimes(3);
        expect(purchase).toHaveBeenCalledWith('final', 1.67);
    });

    it('stops if payout changes repeatedly and never buys an unverified quote', async () => {
        const { engine, feed, emit, purchase, requestProposal } = await setup();
        requestProposal
            .mockResolvedValueOnce({ ask_price: 0.5, payout: 0.695, id: 'probe', expires_at: Date.now() + 60000 })
            .mockResolvedValueOnce({ ask_price: 1.29, payout: 1.677, id: 'one', expires_at: Date.now() + 60000 })
            .mockResolvedValueOnce({ ask_price: 1.67, payout: 2.004, id: 'two', expires_at: Date.now() + 60000 })
            .mockResolvedValueOnce({ ask_price: 2.5, payout: 2.75, id: 'three', expires_at: Date.now() + 60000 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it('counts recovery attempts across a partial win and stops at the configured maximum', async () => {
        const { engine, feed, emit, purchase } = await setup({ max_martingale_steps: 1 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        emit({ contract_id: '42', is_sold: 1, payout: 1.49, profit: 0.2, status: 'won' });
        feed([4, 6, 3, 5, 8], 10);
        await flush();
        expect(purchase).toHaveBeenCalledTimes(1);
        expect(engine.snapshot.state).toBe('STOPPED');
        expect(engine.snapshot.recovery).toMatchObject({ outstanding_loss: 0.3, step: 1 });
    });

    it('also recalculates down when the final quote has a higher payout', async () => {
        const { feed, emit, purchase, requestProposal } = await setup();
        requestProposal
            .mockResolvedValueOnce({ ask_price: 0.5, payout: 0.695, id: 'probe', expires_at: Date.now() + 60000 })
            .mockResolvedValueOnce({ ask_price: 1.29, payout: 2.0898, id: 'changed', expires_at: Date.now() + 60000 })
            .mockResolvedValueOnce({ ask_price: 0.81, payout: 1.3122, id: 'final', expires_at: Date.now() + 60000 });
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        expect(requestProposal).toHaveBeenCalledTimes(3);
        expect(purchase).toHaveBeenCalledWith('final', 0.81);
    });

    it('honors Stop while a recovery quote is pending', async () => {
        const { engine, feed, emit, purchase, requestProposal } = await setup();
        let resolveQuote!: (value: { ask_price: number; payout: number; id: string; expires_at: number }) => void;
        requestProposal.mockImplementationOnce(() => new Promise(resolve => { resolveQuote = resolve; }));
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await engine.stop();
        resolveQuote({ ask_price: 0.5, payout: 0.695, id: 'late', expires_at: Date.now() + 60000 });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it('rechecks balance after the final proposal before buying', async () => {
        const { engine, feed, emit, purchase, requestProposal } = await setup();
        let resolveFinal!: (value: { ask_price: number; payout: number; id: string; expires_at: number }) => void;
        requestProposal.mockImplementationOnce(async () => ({ ask_price: 0.5, payout: 0.695, id: 'probe', expires_at: Date.now() + 60000 }))
            .mockImplementationOnce(() => new Promise(resolve => { resolveFinal = resolve; }));
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        await engine.set_account({ ...account, balance: 0.1 });
        resolveFinal({ ask_price: 1.29, payout: 1.8, id: 'final', expires_at: Date.now() + 60000 });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it('honors Stop while the final recovery proposal is pending', async () => {
        const { engine, feed, emit, purchase, requestProposal } = await setup();
        let resolveFinal!: (value: { ask_price: number; payout: number; id: string; expires_at: number }) => void;
        requestProposal.mockImplementationOnce(async () => ({ ask_price: 0.5, payout: 0.695, id: 'probe', expires_at: Date.now() + 60000 }))
            .mockImplementationOnce(() => new Promise(resolve => { resolveFinal = resolve; }));
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        await flush();
        await engine.stop();
        resolveFinal({ ask_price: 1.29, payout: 1.8, id: 'final', expires_at: Date.now() + 60000 });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it.each(['account', 'disconnect'])('does not buy a pending recovery quote after %s changes', async change => {
        const { engine, feed, emit, purchase, requestProposal } = await setup();
        let resolveQuote!: (value: { ask_price: number; payout: number; id: string; expires_at: number }) => void;
        requestProposal.mockImplementationOnce(() => new Promise(resolve => { resolveQuote = resolve; }));
        feed([1, 2, 3, 4, 6]);
        await flush();
        emit({ contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' });
        if (change === 'account') await engine.set_account({ ...account, loginid: 'VRT2' });
        else { await engine.on_connection_change(false); await engine.on_connection_change(true); }
        resolveQuote({ ask_price: 0.5, payout: 0.695, id: 'late', expires_at: Date.now() + 60000 });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0.5);
    });

    it('preserves recovery state and processes a confirmed loss after reconnection', async () => {
        const { engine, feed, emit, gateway, purchase } = await setup();
        feed([1, 2, 3, 4, 6]);
        await flush();
        await engine.on_connection_change(false);
        const loss = { contract_id: '41', is_sold: 1, payout: 0, profit: -0.5, status: 'lost' };
        emit(loss);
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0);
        (gateway.reconcile_contract as jest.Mock).mockResolvedValue(loss);
        await engine.on_connection_change(true);
        await flush();
        expect(engine.snapshot.recovery).toMatchObject({ outstanding_loss: 0.5, step: 1 });
        expect(purchase).toHaveBeenCalledWith('quote-1.29', 1.29);
    });
});
