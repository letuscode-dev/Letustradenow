import { extractTickDigit } from '../../market-data/rolling-tick-buffer';
import { OVER_UNDER_BOT_STRATEGY } from '../../strategies/over-under-bot';
import { toOpenStrategyHubTransaction, toStrategyHubTransaction } from '../../transaction-bridge';
import { TradingEngine } from '../trading-engine';
import type { ContractParameters, ContractUpdate, EngineSettings, TradingGateway } from '../types';

const account = { balance: 100, currency: 'USD', is_virtual: true, loginid: 'VRT1' };
const baseSettings: EngineSettings = { compound_profit: true, currency: 'USD', duration: 2, duration_unit: 't', initial_stake: 0.5, martingale: true, martingale_multiplier: 99, symbol: '1HZ100V', strategy_settings: {} };
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const setup = async (selection = 'over2', overrides: Partial<EngineSettings> = {}, accountOverride: Partial<typeof account> = {}) => {
    const listeners = new Map<string, (update: ContractUpdate) => void>();
    const captured = new Map<string, (update: ContractUpdate) => void>();
    let id = 40;
    const purchaseDirect = jest.fn(async (parameters: ContractParameters) => ({ buy_price: parameters.amount, contract_id: String(++id), payout: parameters.amount * 1.39, purchase_time: 1 }));
    const requestProposal = jest.fn(async (parameters: ContractParameters) => {
        const rate = parameters.barrier === 3 || parameters.barrier === 6 ? 1.62 : 1.39;
        return { ask_price: parameters.amount, expires_at: Date.now() + 60000, id: `quote-${parameters.amount}`, payout: Number((parameters.amount * rate).toFixed(4)) };
    });
    const purchase = jest.fn(async (_quote: string, price: number) => ({ buy_price: price, contract_id: String(++id), payout: price * 1.39, purchase_time: 2 }));
    const gateway: TradingGateway = {
        purchase, purchase_direct: purchaseDirect, reconcile_contract: jest.fn().mockResolvedValue(null), request_proposal: requestProposal,
        subscribe_contract: (contractId, listener) => { listeners.set(contractId, listener); captured.set(contractId, listener); return { unsubscribe: () => listeners.delete(contractId) }; },
        supports_direct_purchase: true,
    };
    const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [OVER_UNDER_BOT_STRATEGY] });
    const settings = { ...baseSettings, ...overrides, strategy_settings: { contract_selection: selection, ...overrides.strategy_settings } };
    await engine.start(OVER_UNDER_BOT_STRATEGY.id, settings, { ...account, ...accountOverride });
    let epoch = 0;
    const feed = (...digits: number[]) => digits.forEach(digit => engine.ingest_tick({ digit, epoch: ++epoch, quote: 100 + digit / 100, received_at: performance.now() }));
    return { engine, feed, gateway, purchase, purchaseDirect, requestProposal, emit: (update: ContractUpdate) => listeners.get(update.contract_id)?.(update), emitLate: (update: ContractUpdate) => captured.get(update.contract_id)?.(update) };
};

describe('Over/Under Bot execution', () => {
    it.each([
        ['over2', [3, 4], 'DIGITOVER', 2, 1.29], ['over3', [0, 7], 'DIGITOVER', 3, 0.81],
        ['under7', [6, 5], 'DIGITUNDER', 7, 1.29], ['under6', [9, 2], 'DIGITUNDER', 6, 0.81],
    ])('enters and recovers %s at its selected barrier using live payout quotes', async (selection, pair, contract_type, barrier, stake) => {
        const { engine, feed, emit, emitLate, purchaseDirect, purchase, requestProposal } = await setup(selection as string);
        feed(...pair as number[]);
        await flush();
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
        expect(purchaseDirect).toHaveBeenCalledWith(expect.objectContaining({ barrier, contract_type, duration: 2, amount: 0.5 }), 0.5);
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await flush();
        expect(requestProposal).toHaveBeenCalledTimes(2);
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ amount: stake, barrier, contract_type, duration: 2 }));
        expect(purchase).toHaveBeenCalledTimes(1);
        expect(purchase).toHaveBeenCalledWith(`quote-${stake}`, stake);
        emitLate({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0.5);
        expect(engine.snapshot.active_contract).toMatchObject({ barrier, contract_type, is_recovery: true, strategy_name: 'Over/Under Bot' });
        emit({ contract_id: '42', is_sold: 1, profit: 0.51, status: 'won' });
        expect(engine.snapshot.recovery).toMatchObject({ outstanding_loss: 0, step: 0 });
        expect(engine.snapshot.history).toHaveLength(2);
    });

    it('ignores signals while active and requires a fresh qualifying tick after a win', async () => {
        const { engine, feed, emit, purchaseDirect } = await setup();
        feed(3, 4);
        await flush();
        feed(1, 7);
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
        emit({ contract_id: '41', is_sold: 1, profit: 0.2, status: 'won' });
        feed(8);
        await flush();
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
        feed(3, 4);
        await flush();
        expect(purchaseDirect).toHaveBeenCalledTimes(2);
        expect(engine.snapshot.performance.total_trades).toBe(1);
    });

    it('reports one actual purchase and settlement with the selected barrier and profit', async () => {
        const { engine, feed, emit } = await setup('under6');
        feed(6, 5);
        await flush();
        const open = toOpenStrategyHubTransaction(engine.snapshot.active_contract!);
        expect(open).toMatchObject({ barrier: '6', buy_price: 0.5, contract_id: 41, contract_type: 'DIGITUNDER', is_sold: 0 });
        emit({ contract_id: '41', is_sold: 1, profit: 0.31, status: 'won' });
        const record = engine.snapshot.history[0];
        expect(record.strategy_name).toBe('Over/Under Bot');
        expect(toStrategyHubTransaction(record, 'USD')).toMatchObject({ barrier: '6', buy_price: 0.5, contract_id: 41, contract_type: 'DIGITUNDER', is_sold: 1, profit: 0.31 });
        expect(engine.snapshot.performance.total_trades).toBe(1);
        expect(engine.snapshot.events.some(event => event.detail.includes('Contract 41 settled won'))).toBe(true);
    });

    it('does not make consecutive instant recoveries after an instant recovery loses', async () => {
        const { engine, feed, emit, purchase, requestProposal } = await setup();
        feed(3, 4);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await flush();
        emit({ contract_id: '42', is_sold: 1, profit: -1.29, status: 'lost' });
        await flush();
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(1.79);
        expect(purchase).toHaveBeenCalledTimes(1);
        feed(3, 4);
        await flush();
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ barrier: 2, amount: 4.59 }));
        expect(purchase).toHaveBeenCalledTimes(2);
    });

    it('retains a partially recovered loss until the actual net profit covers it', async () => {
        const { engine, feed, emit, requestProposal } = await setup();
        feed(3, 4);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await flush();
        emit({ contract_id: '42', is_sold: 1, profit: 0.2, status: 'won' });
        expect(engine.snapshot.recovery).toMatchObject({ outstanding_loss: 0.3, step: 1 });
        feed(3, 4);
        await flush();
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 0.77, barrier: 2 }));
        emit({ contract_id: '43', is_sold: 1, profit: 0.3, status: 'won' });
        expect(engine.snapshot.recovery).toMatchObject({ outstanding_loss: 0, step: 0 });
    });

    it('recalculates the stake when the selected barrier’s payout changes', async () => {
        const { feed, emit, purchase, requestProposal } = await setup('over2');
        requestProposal.mockImplementation(async parameters => ({ ask_price: parameters.amount, expires_at: Date.now() + 60000, id: `quote-${parameters.amount}`, payout: Number((parameters.amount * 1.3).toFixed(4)) }));
        requestProposal.mockImplementationOnce(async parameters => ({ ask_price: parameters.amount, expires_at: Date.now() + 60000, id: 'probe', payout: Number((parameters.amount * 1.39).toFixed(4)) }));
        feed(3, 4);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await flush();
        expect(requestProposal).toHaveBeenCalledTimes(3);
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 1.67, barrier: 2, contract_type: 'DIGITOVER' }));
        expect(purchase).toHaveBeenCalledWith('quote-1.67', 1.67);
    });

    it('waits for a fresh entry after a loss when instant recovery is disabled', async () => {
        const { feed, emit, requestProposal, purchase } = await setup('under7', { strategy_settings: { instant_recovery_mode: false } });
        feed(6, 5);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        expect(requestProposal).not.toHaveBeenCalled();
        feed(6, 5);
        await flush();
        expect(purchase).toHaveBeenCalledTimes(1);
        expect(requestProposal).toHaveBeenLastCalledWith(expect.objectContaining({ barrier: 7, contract_type: 'DIGITUNDER', amount: 1.29 }));
    });

    it('uses the initial stake and never performs instant recovery when payout recovery is disabled', async () => {
        const { feed, emit, requestProposal, purchaseDirect, engine } = await setup('over2', { strategy_settings: { payout_recovery: false, instant_recovery_mode: true } });
        feed(3, 4);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        expect(requestProposal).not.toHaveBeenCalled();
        feed(3, 4);
        await flush();
        expect(purchaseDirect).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 0.5 }), 0.5);
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0);
    });

    it.each([{ max_stake: 1 }, { max_martingale_steps: 0 }, { session_stop_loss: 0.5 }, { max_consecutive_losses: 1 }])('stops before a recovery exceeding risk limits %s', async limits => {
        const { feed, emit, engine, purchase } = await setup('over2', limits);
        feed(3, 4);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it('stops recovery when the account balance or permitted exposure is insufficient', async () => {
        const insufficient = await setup('over2', {}, { balance: 0.8 });
        insufficient.feed(3, 4);
        await flush();
        insufficient.emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await flush();
        expect(insufficient.purchase).not.toHaveBeenCalled();
        expect(insufficient.engine.snapshot.state).toBe('STOPPED');

        const exposure = await setup('over2', { max_trade_exposure: 1 });
        exposure.feed(3, 4);
        await flush();
        exposure.emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await flush();
        expect(exposure.purchase).not.toHaveBeenCalled();
        expect(exposure.engine.snapshot.state).toBe('STOPPED');
    });

    it('stops after the session take-profit is reached', async () => {
        const { engine, feed, emit, purchaseDirect } = await setup('over2', { session_take_profit: 0.2 });
        feed(3, 4);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: 0.2, status: 'won' });
        await flush();
        feed(3, 4);
        expect(engine.snapshot.state).toBe('STOPPED');
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
    });

    it('does not purchase when Stop occurs during the recovery quote', async () => {
        const { feed, emit, engine, purchase, requestProposal } = await setup();
        let resolveQuote!: (value: { ask_price: number; expires_at: number; id: string; payout: number }) => void;
        requestProposal.mockImplementationOnce(() => new Promise(resolve => { resolveQuote = resolve; }));
        feed(3, 4);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        expect(engine.snapshot.instant_recovery_pending).toBe(true);
        await engine.stop();
        resolveQuote({ ask_price: 0.5, expires_at: Date.now() + 60000, id: 'q', payout: 0.695 });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
    });

    it('never buys recovery using a missing or non-positive payout', async () => {
        const { feed, emit, engine, purchase, requestProposal } = await setup();
        requestProposal.mockResolvedValueOnce({ ask_price: 0.5, expires_at: Date.now() + 60000, id: 'q', payout: 0.5 });
        feed(3, 4);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
        expect(engine.snapshot.state).toBe('STOPPED');
    });

    it('clears pre-start ticks so historical prices cannot produce an entry', async () => {
        const { gateway, engine: first } = await setup();
        first.dispose();
        const purchaseDirect = gateway.purchase_direct as jest.Mock;
        const engine = new TradingEngine({ execution_enabled: true, gateway, strategies: [OVER_UNDER_BOT_STRATEGY] });
        engine.ingest_tick({ digit: 3, epoch: 1, quote: 100.03, received_at: performance.now() });
        await engine.start(OVER_UNDER_BOT_STRATEGY.id, { ...baseSettings, strategy_settings: { contract_selection: 'over2' } }, account);
        engine.ingest_tick({ digit: 4, epoch: 2, quote: 100.04, received_at: performance.now() });
        expect(purchaseDirect).not.toHaveBeenCalled();
        engine.ingest_tick({ digit: 3, epoch: 3, quote: 100.03, received_at: performance.now() });
        engine.ingest_tick({ digit: 4, epoch: 4, quote: 100.04, received_at: performance.now() });
        await flush();
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
    });

    it('discards a stale normal signal when a newer tick arrives before the proposal', async () => {
        const { feed, gateway, requestProposal, purchase } = await setup();
        gateway.supports_direct_purchase = false;
        let resolveQuote!: (value: { ask_price: number; expires_at: number; id: string; payout: number }) => void;
        requestProposal.mockImplementationOnce(() => new Promise(resolve => { resolveQuote = resolve; }));
        feed(3, 4);
        feed(5);
        resolveQuote({ ask_price: 0.5, expires_at: Date.now() + 60000, id: 'q', payout: 0.695 });
        await flush();
        expect(purchase).not.toHaveBeenCalled();
    });

    it('reconciles a loss after reconnecting without duplicating recovery', async () => {
        const { feed, emit, engine, gateway, purchase } = await setup('under6');
        feed(6, 5);
        await flush();
        await engine.on_connection_change(false);
        emit({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0);
        (gateway.reconcile_contract as jest.Mock).mockResolvedValue({ contract_id: '41', is_sold: 1, profit: -0.5, status: 'lost' });
        await engine.on_connection_change(true);
        await flush();
        expect(engine.snapshot.recovery?.outstanding_loss).toBe(0.5);
        expect(purchase).toHaveBeenCalledTimes(1);
    });

    it('waits for two new ticks after an idle reconnect and ignores uncertain settlement', async () => {
        const { engine, feed, emit, purchaseDirect } = await setup();
        feed(3, 4);
        await flush();
        emit({ contract_id: '41', is_sold: 1, profit: Number.NaN, status: 'lost' });
        expect(engine.snapshot.active_contract_id).toBe('41');
        expect(engine.snapshot.history).toHaveLength(0);
        emit({ contract_id: '41', is_sold: 1, profit: 0.2, status: 'won' });
        await engine.on_connection_change(false);
        await engine.on_connection_change(true);
        feed(4);
        expect(purchaseDirect).toHaveBeenCalledTimes(1);
        feed(3, 4);
        await flush();
        expect(purchaseDirect).toHaveBeenCalledTimes(2);
    });

    it('preserves trailing-zero tick precision', () => {
        expect(extractTickDigit(100.2, 0.01)).toBe(0);
        expect(extractTickDigit(100.2, 0.001)).toBe(0);
        expect(extractTickDigit(100.25, 0.01)).toBe(5);
    });
});
