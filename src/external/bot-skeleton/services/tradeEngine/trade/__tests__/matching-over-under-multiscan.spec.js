import { api_base } from '../../../api/api-base';
import { resolveMirrorMarkets } from '../../utils/volatility-markets';
import Purchase from '../Purchase';
import { BEFORE_PURCHASE, DURING_PURCHASE } from '../state/constants';
import Ticks from '../Ticks';
import { resetWatchTick, watchBefore } from '../watch-scope';

jest.mock('../../../api/api-base', () => ({ api_base: {} }));
jest.mock('../../utils/broadcast', () => ({ contract: jest.fn(), contractStatus: jest.fn(), info: jest.fn() }));
jest.mock('../../utils/volatility-markets', () => ({ resolveMirrorMarkets: jest.fn() }));

const setup = () => {
    const callbacks = new Map(), caches = new Map(), events = new Map();
    const connection = { readyState: 1, addEventListener: jest.fn((name, fn) => events.set(name, fn)),
        removeEventListener: jest.fn((name, fn) => { if (events.get(name) === fn) events.delete(name); }) };
    api_base.account_info = { loginid: 'VRTC-TEST' };
    api_base.pip_sizes = { R_10: 2, '1HZ75V': 2, JD10: 2 };
    let resolveBuy;
    const send = jest.fn(() => new Promise(resolve => { resolveBuy = resolve; }));
    api_base.api = { connection, send };
    resolveMirrorMarkets.mockReset(); resolveMirrorMarkets.mockResolvedValue(['R_10', '1HZ75V']);
    const ticksService = {
        monitor: jest.fn(async ({ symbol, callback }) => { callbacks.set(symbol, callback); caches.set(symbol, []); return symbol; }),
        detachTickListener: jest.fn(),
        getCachedTicks: symbol => caches.get(symbol), getLatestTick: symbol => caches.get(symbol)?.at(-1),
        getLastDiscardedTickEpoch: jest.fn(),
    };
    const state = { scope: BEFORE_PURCHASE, proposalsReady: true };
    const Engine = Purchase(Ticks(class {})), engine = new Engine();
    engine.$scope = { ticksService, observer: { emit: jest.fn() }, stopped: false };
    engine.options = { symbol: 'JD10', contractTypes: ['DIGITOVER', 'DIGITUNDER'] };
    engine.symbol = 'JD10'; engine.store = { getState: () => state, dispatch: jest.fn() };
    engine.tradeOptions = { symbol: 'JD10', currency: 'USD', amount: 0.35, duration: 1, duration_unit: 't', basis: 'stake' };
    engine.data = { contract: {} }; engine.sessionProfit = 0;
    engine.configureMatchingOverUnderRisk(0, false, 2, 0.35);
    engine.handlePurchaseSuccess = jest.fn(response => { engine.last_buy = response.buy; });
    const emit = (symbol, epoch, quote, live = true) => {
        const ticks = caches.get(symbol); ticks.push({ epoch, quote });
        callbacks.get(symbol)(ticks, { live });
    };
    return { engine, state, connection, send, emit, callbacks, caches, events, ticksService, confirm: value => resolveBuy(value) };
};

it('trades the first live match on its own market and blocks overlapping signals', async () => {
    const t = setup(); t.engine.configureMatchingOverUnderRisk(0, true, 2, 0.35);
    await t.engine.startMatchingOverUnderScan('R_10,1HZ75V');
    expect(resolveMirrorMarkets).toHaveBeenCalledWith('R_10,1HZ75V', api_base.api, ['DIGITOVER', 'DIGITUNDER']);
    t.emit('R_10', 1, 1.03); t.emit('1HZ75V', 1, 2.04);
    t.emit('R_10', 2, 1.03); t.emit('1HZ75V', 2, 2.04);
    expect(t.engine.store.dispatch).toHaveBeenCalledTimes(1);
    expect(t.engine.getMatchingOverUnderPair()).toBe(1);
    const pending = t.engine.purchaseMatchingOverUnder('DIGITUNDER');
    expect(t.send).toHaveBeenCalledTimes(1);
    expect(t.send.mock.calls[0][0]).toMatchObject({ parameters: { contract_type: 'DIGITUNDER', barrier: '7', underlying_symbol: 'R_10' } });
    t.state.scope = DURING_PURCHASE;
    t.emit('1HZ75V', 3, 2.04);
    expect(t.engine.store.dispatch).toHaveBeenCalledTimes(1);
    t.confirm({ buy: { contract_id: 1, buy_price: 0.35 } }); await pending;
    expect(t.engine.handlePurchaseSuccess).toHaveBeenCalledWith(expect.anything(), 'DIGITUNDER',
        { parameters: expect.objectContaining({ underlying_symbol: 'R_10', barrier: '7' }) });
    t.engine.data.contract = { contract_id: 1, is_sold: 1, buy_price: 0.35, sell_price: 0 };
    t.engine.recordMatchingOverUnderSettlement(t.engine.data.contract);
    t.engine.resetPurchaseAttempt(); t.state.scope = BEFORE_PURCHASE;
    t.emit('1HZ75V', 4, 2.04);
    expect(t.engine.getMatchingOverUnderPair()).toBe(0);
    const next = t.engine.purchaseMatchingOverUnder('DIGITOVER');
    expect(t.send.mock.calls[1][0]).toMatchObject({ price: 0.7, parameters: { contract_type: 'DIGITOVER', barrier: '2', underlying_symbol: '1HZ75V' } });
    t.confirm({ buy: { contract_id: 2, buy_price: 0.7 } }); await next;
});

it('discards an armed signal if either tick changes or another tick was discarded', async () => {
    const t = setup(); await t.engine.startMatchingOverUnderScan('CURRENT');
    t.emit('JD10', 1, 1.02); t.emit('JD10', 2, 1.02);
    t.caches.get('JD10')[0].quote = 1.04;
    expect(t.engine.getMatchingOverUnderPair()).toBe(-1);
    t.emit('JD10', 3, 1.02);
    expect(t.engine.getMatchingOverUnderPair()).toBe(0);
    t.ticksService.getLastDiscardedTickEpoch.mockReturnValue(3);
    await t.engine.purchaseMatchingOverUnder('DIGITOVER');
    expect(t.send).not.toHaveBeenCalled();
});

it('ignores history and mismatches and rejects a stale signal before purchase', async () => {
    const t = setup(); await t.engine.startMatchingOverUnderScan('ALL');
    t.emit('R_10', 1, 1.02, false); t.emit('R_10', 2, 1.02, false);
    expect(t.engine.store.dispatch).not.toHaveBeenCalled();
    t.emit('R_10', 3, 1.02); t.emit('R_10', 4, 1.04);
    expect(t.engine.store.dispatch).not.toHaveBeenCalled();
    t.emit('R_10', 5, 1.04);
    expect(t.engine.getMatchingOverUnderPair()).toBe(0);
    t.emit('R_10', 6, 1.06);
    await t.engine.purchaseMatchingOverUnder('DIGITOVER');
    expect(t.send).not.toHaveBeenCalled();
    t.emit('R_10', 7, 1.06);
    expect(t.engine.getMatchingOverUnderPair()).toBe(0);
    const pending = t.engine.purchaseMatchingOverUnder('DIGITOVER');
    t.confirm({ buy: { contract_id: 3, buy_price: 0.35 } }); await pending;
    expect(t.send).toHaveBeenCalledTimes(1);
});

it('stops on disconnect, account change and cleanup without buying', async () => {
    const t = setup(); await t.engine.startMatchingOverUnderScan('CURRENT');
    expect(resolveMirrorMarkets).not.toHaveBeenCalled();
    t.emit('JD10', 1, 1.05); t.emit('JD10', 2, 1.05);
    expect(t.engine.getMatchingOverUnderPair()).toBe(1);
    t.events.get('close')();
    await t.engine.purchaseMatchingOverUnder('DIGITUNDER');
    expect(t.send).not.toHaveBeenCalled();
    expect(t.engine.$scope.observer.emit).toHaveBeenCalledWith('Error', expect.objectContaining({ code: 'ContractCreationFailure' }));
    t.engine.stopMatchingOverUnderScan();
    expect(t.connection.removeEventListener).toHaveBeenCalled();
    expect(t.ticksService.detachTickListener).toHaveBeenCalledWith('JD10', 'JD10');
    const next = setup(); await next.engine.startMatchingOverUnderScan('CURRENT');
    api_base.account_info = { loginid: 'CR-OTHER' };
    next.emit('JD10', 1, 1.02);
    expect(next.engine.$scope.observer.emit).toHaveBeenCalledWith('Error', expect.objectContaining({ code: 'ContractCreationFailure' }));
    expect(next.send).not.toHaveBeenCalled();
});

it('cleans up listeners when scan setup fails', async () => {
    const t = setup();
    t.ticksService.monitor.mockImplementation(async ({ symbol, callback }) => {
        if (symbol === '1HZ75V') throw new Error('subscription failed');
        t.callbacks.set(symbol, callback); t.caches.set(symbol, []); return symbol;
    });
    await expect(t.engine.startMatchingOverUnderScan('ALL')).rejects.toMatchObject({ code: 'ContractCreationFailure' });
    expect(t.ticksService.detachTickListener).toHaveBeenCalledWith('R_10', 'R_10');
    expect(t.connection.removeEventListener).toHaveBeenCalled();
    expect(t.send).not.toHaveBeenCalled();
});

it('rejects a scan when either contract type is unavailable', async () => {
    const t = setup(); t.engine.options.contractTypes = ['DIGITOVER'];
    await expect(t.engine.startMatchingOverUnderScan('ALL')).rejects.toMatchObject({ code: 'ContractCreationFailure' });
    expect(t.callbacks.size).toBe(0);
});

it('wakes the actual before-purchase watcher on a matching market tick', async () => {
    const t = setup(), subscribers = new Set();
    const state = { scope: BEFORE_PURCHASE, proposalsReady: true, newTick: null };
    const store = { getState: () => state,
        subscribe: fn => { subscribers.add(fn); return () => subscribers.delete(fn); },
        dispatch: action => { state.newTick = action.payload; [...subscribers].forEach(fn => fn()); } };
    t.engine.store = store; resetWatchTick();
    await t.engine.startMatchingOverUnderScan('ALL');
    const waiting = watchBefore(store, true);
    t.emit('1HZ75V', 1, 2.09); t.emit('1HZ75V', 2, 2.09);
    await expect(waiting).resolves.toBe(true);
    expect(t.engine.getMatchingOverUnderPair()).toBe(1);
    const pending = t.engine.purchaseMatchingOverUnder('DIGITUNDER');
    expect(t.send.mock.calls[0][0].parameters).toMatchObject({ contract_type: 'DIGITUNDER', barrier: '7', underlying_symbol: '1HZ75V' });
    t.confirm({ buy: { contract_id: 4, buy_price: 0.35 } }); await pending;
});
