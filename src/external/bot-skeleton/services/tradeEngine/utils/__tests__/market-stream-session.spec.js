import { createTestSignalStrategy } from '../../../../../../test-utils/trade-signal-strategy';
import { observer } from '../../../../utils/observer';
import { createLastTwoHighUnderEightStrategy } from '../last-two-high-under-eight';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createThreeReferenceOverStrategy } from '../three-reference-over';
import { createVirtualLossOverStrategy } from '../virtual-loss-over';
import { resolveMirrorMarkets } from '../volatility-markets';

const testStrategy = createTestSignalStrategy(true);

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const createApi = (initialTicks = {}, options = {}) => {
    const listeners = new Set();
    const closeListeners = new Set();
    const emit = data => listeners.forEach(listener => listener({ data }));
    const tick = (symbol, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${symbol}` },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let nextContract = 1;
    const api = {
        connection: { readyState: 1, addEventListener: (_name, fn) => closeListeners.add(fn),
            removeEventListener: (_name, fn) => closeListeners.delete(fn) },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history && options.history) return options.history(request);
            if (request.ticks) {
                const [epoch, digit] = initialTicks[request.ticks] || [1, 9];
                const first = tick(request.ticks, epoch, digit);
                emit(first);
                return first;
            }
            if (request.buy) return options.buy ? options.buy(request) : { buy: { contract_id: nextContract++, buy_price: request.price } };
            if (request.active_symbols) return { active_symbols: options.activeSymbols || [] };
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.proposal_open_contract) return { proposal_open_contract: { contract_id: request.contract_id, status: 'open' } };
            return {};
        }),
    };
    return { api, emit, tick, disconnect: () => { api.connection.readyState = 3; [...closeListeners].forEach(fn => fn()); } };
};

it('journals a confirmed custom-runtime purchase with its own contract description', async () => {
    const symbol = '1HZ10V';
    const description = 'Win payout if the last digit is strictly higher than 2 after 1 tick.';
    const live = createApi({ [symbol]: [100, 9] }, { buy: request => ({ buy: {
        contract_id: 33, transaction_id: 44, buy_price: request.price, longcode: description,
    } }) });
    const emit = jest.spyOn(observer, 'emit');
    const strategy = createVirtualLossOverStrategy({ symbols: [symbol], threshold2: 2 });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { symbols: [symbol] }, strategy, journal: jest.fn(), onStop: jest.fn(), round: value => value });
    try {
        await session.attach();
        live.emit(live.tick(symbol, 101, 0));
        live.emit(live.tick(symbol, 102, 1));
        await flush();
        expect(emit.mock.calls.filter(([name, data]) => name === 'ui.log.success' && data.log_type === 'purchase'))
            .toEqual([['ui.log.success', { log_type: 'purchase', extra: { longcode: description, contract_id: 33, transaction_id: 44 } }]]);
        live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 33, status: 'won', profit: '0.1', sell_price: '1.1' } });
    } finally { session.stop(); emit.mockRestore(); }
});

it('trades a ready Over 2 market while another market subscription is still pending', async () => {
    const symbols = ['1HZ75V', '1HZ10V'];
    const live = createApi(Object.fromEntries(symbols.map(symbol => [symbol, [100, 9]])));
    const send = live.api.send;
    let releaseSecond;
    live.api.send = jest.fn(request => request.ticks === symbols[1]
        ? new Promise(resolve => { releaseSecond = () => resolve(send(request)); })
        : send(request));
    const strategy = createVirtualLossOverStrategy({ symbols, threshold2: 2 });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { symbols }, strategy, journal: jest.fn(), onStop: jest.fn(), round: value => value });

    const attaching = session.attach();
    await flush();
    expect(releaseSecond).toBeDefined();
    live.emit(live.tick(symbols[0], 101, 0));
    live.emit(live.tick(symbols[0], 102, 1));
    const buys = live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(1);
    expect(buys[0].parameters).toMatchObject({ underlying_symbol: symbols[0], contract_type: 'DIGITOVER', barrier: '2' });
    releaseSecond();
    await attaching;
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 1, status: 'won', profit: '0.5', sell_price: '1.5', exit_spot_time: 103,
    } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('sends concurrent Over 2 orders on separate markets with the configured fixed stake', async () => {
    const symbols = ['1HZ75V', '1HZ10V'];
    const live = createApi(Object.fromEntries(symbols.map(symbol => [symbol, [100, 9]])));
    const strategy = createVirtualLossOverStrategy({ symbols, threshold2: 2, maxContracts: 2,
        useSharedStake: 0, stake2: 0.7, actualDuration: 3 });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { symbols }, strategy, journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    symbols.forEach(symbol => live.emit(live.tick(symbol, 101, 0)));
    symbols.forEach(symbol => live.emit(live.tick(symbol, 102, 1)));
    const buys = live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(2);
    expect(buys.map(request => request.parameters)).toEqual([
        expect.objectContaining({ underlying_symbol: symbols[0], contract_type: 'DIGITOVER', barrier: '2', amount: 0.7, duration: 3, duration_unit: 't', basis: 'stake' }),
        expect.objectContaining({ underlying_symbol: symbols[1], contract_type: 'DIGITOVER', barrier: '2', amount: 0.7, duration: 3, duration_unit: 't', basis: 'stake' }),
    ]);
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', profit: '0.4', sell_price: '1.1', exit_spot_time: 105 } });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', profit: '-0.7', sell_price: '0', exit_spot_time: 105 } });
    expect(session.runtime.risk).toMatchObject({ actualTrades: 2, actualWins: 1, actualLosses: 1 });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('scans all subscribed 1-second markets with independent virtual streaks and a shared contract limit', async () => {
    const symbols = ['1HZ10V', '1HZ25V', '1HZ50V'];
    const live = createApi(Object.fromEntries(symbols.map(symbol => [symbol, [100, 9]])));
    const strategy = createVirtualLossOverStrategy({ symbols, threshold2: 2, maxContracts: 1 });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { symbols }, strategy, journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    symbols.forEach(symbol => live.emit(live.tick(symbol, 101, 0)));
    live.emit(live.tick(symbols[1], 102, 1));
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(1);
    expect(buys()[0].parameters).toMatchObject({ underlying_symbol: symbols[1], contract_type: 'DIGITOVER', barrier: '2' });
    live.emit(live.tick(symbols[0], 102, 1));
    expect(buys()).toHaveLength(1);
    expect(session.runtime.risk.trackers.find(item => item.symbol === symbols[0] && item.barrier === 2))
        .toMatchObject({ missedSignals: 1, consecutiveVirtualLosses: 0 });
    expect(session.runtime.risk.trackers.find(item => item.symbol === symbols[2] && item.barrier === 2).consecutiveVirtualLosses).toBe(1);
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1' } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('adds a delayed 1-second market to the scanner once its subscription is ready', async () => {
    const symbols = ['1HZ10V', '1HZ25V'];
    const live = createApi(Object.fromEntries(symbols.map(symbol => [symbol, [100, 9]])));
    const originalSend = live.api.send.getMockImplementation();
    let finishSubscription;
    live.api.send.mockImplementation(request => request.ticks === symbols[1]
        ? new Promise(resolve => { finishSubscription = resolve; }) : originalSend(request));
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { symbols }, strategy: createVirtualLossOverStrategy({ symbols, threshold2: 2 }),
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    const attaching = session.attach();
    await flush();
    live.emit(live.tick(symbols[0], 101, 0));
    live.emit(live.tick(symbols[0], 102, 1));
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(1);
    finishSubscription(live.tick(symbols[1], 100, 9));
    await attaching;
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1' } });
    live.emit(live.tick(symbols[1], 101, 0));
    live.emit(live.tick(symbols[1], 102, 1));
    expect(buys()).toHaveLength(2);
    expect(buys()[1].parameters).toMatchObject({ underlying_symbol: symbols[1], barrier: '2' });
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', profit: '0.1', sell_price: '1.1' } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('stops a virtual loss bot on disconnect when automatic reconnection is disabled', async () => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 9] });
    const onStop = jest.fn();
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { symbols: [symbol] }, strategy: createVirtualLossOverStrategy({ symbol, autoReconnect: 0 }),
        journal: jest.fn(), onStop, round: value => value });
    await session.attach();
    live.disconnect();
    expect(onStop).toHaveBeenCalledWith('Connection interrupted; automatic reconnection disabled');
    expect(session.isCleaned()).toBe(true);
});

it('restores a missing tick before evaluating virtual loss signals', async () => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 9] }, { history: () => ({ pip_size: 2, history: { times: [101], prices: [100] } }) });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { symbols: [symbol] }, strategy: createVirtualLossOverStrategy({ symbol, threshold2: 2 }),
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    live.emit(live.tick(symbol, 102, 1));
    await flush();
    const buys = live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(1);
    expect(buys[0].parameters).toMatchObject({ contract_type: 'DIGITOVER', barrier: '2', duration: 1 });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1' } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('resumes virtual loss tracking after reconnect without counting the subscription snapshot twice', async () => {
    const symbol = '1HZ75V';
    const initial = { [symbol]: [100, 9] };
    const live = createApi(initial);
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { symbols: [symbol] }, strategy: createVirtualLossOverStrategy({ symbol, threshold2: 2 }),
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    live.emit(live.tick(symbol, 101, 0));
    live.disconnect();
    initial[symbol] = [101, 0];
    live.api.connection.readyState = 1;
    await session.attach();
    expect(session.runtime.risk.trackers[0].consecutiveVirtualLosses).toBe(1);
    live.emit(live.tick(symbol, 102, 1));
    const buys = live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(1);
    expect(buys[0].parameters).toMatchObject({ barrier: '2', contract_type: 'DIGITOVER' });
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1' } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it.each([
    [[7, 2, 1, 4, 6, 8, 2, 4], false],
    [[7, 2, 8, 4, 6, 9, 5, 4], true],
])('buys only qualifying Over 2 signals on the third reference for three ticks', async (digits, shouldBuy) => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 4] });
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 0.35, symbols: [symbol] }, strategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    digits.forEach((digit, index) => live.emit(live.tick(symbol, 101 + index, digit)));
    const buys = live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(shouldBuy ? 1 : 0);
    if (shouldBuy) {
        expect(buys[0]).toMatchObject({ price: 0.35, parameters: { amount: 0.35, basis: 'stake', currency: 'USD',
            underlying_symbol: symbol, contract_type: 'DIGITOVER', barrier: '2', duration: 3, duration_unit: 't' } });
        await flush();
        live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: '0.1', sell_price: '0.45' } });
    }
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('restores a missing tick before analyzing a Three Reference Over entry', async () => {
    const symbol = '1HZ75V';
    let restoreHistory;
    const live = createApi({ [symbol]: [100, 4] }, { history: () => new Promise(resolve => { restoreHistory = resolve; }) });
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols: [symbol] }, strategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    [[101, 7], [102, 2], [104, 4], [105, 6], [106, 9], [107, 5], [108, 4]]
        .forEach(([epoch, digit]) => live.emit(live.tick(symbol, epoch, digit)));
    await flush();
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(0);
    restoreHistory({ pip_size: 2, history: { times: [103], prices: [100.08] } });
    await flush();
    expect(buys()).toHaveLength(1);
    expect(buys()[0].parameters).toMatchObject({ contract_type: 'DIGITOVER', barrier: '2', duration: 3, underlying_symbol: symbol });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1' } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('submits a three-tick Over 3 recovery with the 63% recovery stake after an Over 2 loss', async () => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 4] });
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols: [symbol] }, strategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => Math.round(value * 100) / 100 });
    await session.attach();
    [7, 2, 8, 4, 6, 9, 5, 4].forEach((digit, index) => live.emit(live.tick(symbol, 101 + index, digit)));
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(1);
    expect(buys()[0].parameters).toMatchObject({ contract_type: 'DIGITOVER', barrier: '2', duration: 3, amount: 1 });
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 108,
    } });
    [4, 0, 1, 8, 4, 0, 1, 5, 4].forEach((digit, index) => live.emit(live.tick(symbol, 109 + index, digit)));
    expect(buys()).toHaveLength(2);
    expect(buys()[1]).toMatchObject({ price: 2.59, parameters: { amount: 2.59, contract_type: 'DIGITOVER',
        barrier: '3', duration: 3, duration_unit: 't', underlying_symbol: symbol } });
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 2, status: 'won', profit: '1.63', sell_price: '4.22', exit_spot_time: 120,
    } });
    expect(session.runtime.risk).toMatchObject({ recovery: false, totalLoss: 0, stake: 1 });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('sends independently configured entry and recovery durations in market orders', async () => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 4] });
    const strategy = createThreeReferenceOverStrategy({ symbol, entryDuration: 2, recoveryDuration: 5 });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols: [symbol] }, strategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => Math.round(value * 100) / 100 });
    await session.attach();
    [7, 2, 8, 4, 6, 9, 5, 4].forEach((digit, index) => live.emit(live.tick(symbol, 101 + index, digit)));
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(1);
    expect(buys()[0].parameters).toMatchObject({ contract_type: 'DIGITOVER', barrier: '2', duration: 2, duration_unit: 't' });
    await flush();
    live.emit(live.tick(symbol, 109, 9));
    live.emit(live.tick(symbol, 110, 8));
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 110,
    } });
    [4, 0, 1, 8, 4, 0, 1, 5, 4].forEach((digit, index) => live.emit(live.tick(symbol, 111 + index, digit)));
    expect(buys()).toHaveLength(2);
    expect(buys()[1].parameters).toMatchObject({ contract_type: 'DIGITOVER', barrier: '3', duration: 5, duration_unit: 't' });
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 2, status: 'won', profit: '1.63', sell_price: '4.22', exit_spot_time: 124,
    } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('uses a current exit tick for a configured recovery after the loss is confirmed', async () => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 4] });
    const strategy = createThreeReferenceOverStrategy({ symbol, recoveryBarrier: 3, payoutPercent: 50 });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols: [symbol] }, strategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    [5, 6, 8, 4, 5, 9, 6, 4].forEach((digit, index) => live.emit(live.tick(symbol, 101 + index, digit)));
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(1);
    await flush();
    live.emit(live.tick(symbol, 109, 5));
    expect(buys()).toHaveLength(1);
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 109,
    } });
    expect(buys()).toHaveLength(2);
    expect(buys()[1].parameters).toMatchObject({ contract_type: 'DIGITOVER', barrier: '3', amount: 3, duration: 3 });
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 2, status: 'won', profit: '1.5', sell_price: '4.5', exit_spot_time: 112,
    } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('buys the configured Under barrier after the configured count and settles using the confirmed exit tick', async () => {
    const symbols = ['1HZ10V', 'R_10'];
    const live = createApi({ '1HZ10V': [100, 8], 'R_10': [100, 8] });
    const events = [];
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols }, strategy: createLastTwoHighUnderEightStrategy({ symbols, count: 3, barrier: 5 }),
        journal: event => events.push(event), onStop: jest.fn(), round: value => value });
    await session.attach();
    live.emit(live.tick('R_10', 102, 9));
    expect(live.api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
    live.emit(live.tick('R_10', 104, 8));
    await flush();
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toEqual([{ buy: '1', price: 1, parameters: { amount: 1, basis: 'stake', currency: 'USD',
        contract_type: 'DIGITUNDER', barrier: '5', duration: 1, duration_unit: 't', underlying_symbol: 'R_10' } }]);

    const settlement = { contract_id: 1, status: 'won', sell_price: '1.1', profit: '0.1', exit_spot_time: 106 };
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { ...settlement,
        tick_stream: [{ epoch: 102, tick_display_value: '100.09' }] } });
    expect(session.runtime.tracker.active.size).toBe(1);
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { ...settlement,
        tick_stream: [{ epoch: 106, tick_display_value: '100.04' }] } });
    expect(session.runtime.tracker.active.size).toBe(0);
    expect(session.runtime.risk).toMatchObject({ trades: 1, wins: 1, losses: 0, stake: 1 });
    expect(events.find(event => event.type === 'settlement')).toMatchObject({ settlementDigit: 4, result: 'won' });
    live.emit(live.tick('1HZ10V', 101, 9));
    live.emit(live.tick('1HZ10V', 102, 8));
    await flush();
    expect(buys()).toHaveLength(2);
    expect(buys()[1].parameters).toMatchObject({ underlying_symbol: '1HZ10V', contract_type: 'DIGITUNDER', barrier: '5', duration: 1 });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 2, status: 'lost', sell_price: '0', profit: '-1', exit_spot: '100.05',
    } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('does not treat a blank settlement price as digit zero', () => {
    const strategy = createLastTwoHighUnderEightStrategy({ symbols: ['R_10'] });
    expect(strategy.isSettlementReady({ exit_spot: '   ' }, { pipSize: 2 })).toBe(false);
});

it('sends a fresh signal from another market immediately on settlement', async () => {
    const symbols = ['1HZ10V', 'R_10'];
    const live = createApi({ '1HZ10V': [100, 8], 'R_10': [100, 8] });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols }, strategy: createLastTwoHighUnderEightStrategy({ symbols }),
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    live.emit(live.tick('R_10', 102, 9));
    await flush();
    live.emit(live.tick('1HZ10V', 101, 9));
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(1);
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 1, status: 'won', sell_price: '1.1', profit: '0.1', exit_spot: '100.07',
    } });
    expect(buys()).toHaveLength(2);
    expect(buys()[1].parameters).toMatchObject({ underlying_symbol: '1HZ10V', contract_type: 'DIGITUNDER', barrier: '8', duration: 1 });
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 2, status: 'lost', sell_price: '0', profit: '-1', exit_spot: '100.08',
    } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('buys the test signal on the market that produced it, skips busy signals, and applies confirmed recovery', async () => {
    const live = createApi();
    const journal = jest.fn();
    const display = jest.fn();
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 5, maxLosses: 2, profitThreshold: 10, symbols: ['1HZ10V', '1HZ75V'] }, strategy: testStrategy,
        journal, onContract: display, onStop: jest.fn(), round: value => Math.round(value * 100) / 100 });
    await session.attach();
    const a = '1HZ10V'; const b = '1HZ75V';
    [1, 2, 1, 2].forEach((digit, index) => live.emit(live.tick(a, index + 2, digit)));
    [7, 8, 7, 8].forEach((digit, index) => live.emit(live.tick(b, index + 2, digit)));
    await flush();
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(1);
    expect(buys()[0]).toMatchObject({ price: 5, parameters: { underlying_symbol: a, barrier: '2', contract_type: 'DIGITDIFF' } });
    expect(display).toHaveBeenCalledWith(expect.objectContaining({ contract_id: 1, underlying_symbol: a, barrier: 2 }));
    expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'signal', symbol: b, pattern: '7-8-7-8', status: 'skipped' }));
    display.mockClear();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'open' } });
    expect(display).toHaveBeenCalledTimes(1);
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -5 } });
    live.emit(live.tick(b, 6, 7));
    await flush();
    expect(buys()).toHaveLength(2);
    expect(buys()[1]).toMatchObject({ price: 52.08, parameters: { underlying_symbol: b, barrier: '7' } });
    expect(display).toHaveBeenCalledWith(expect.objectContaining({ contract_id: 2, underlying_symbol: b, barrier: 7 }));
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', sell_price: 57.08, profit: 5 } });
    expect(session.runtime.risk.stake).toBe(5);
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('subscribes to and trades a discovered market beyond the old ten-market limit', async () => {
    const activeSymbols = [...Array.from({ length: 11 }, (_, index) => ({ symbol: `1HZ${index + 10}V` })), { symbol: 'R_10' }];
    const live = createApi({}, { activeSymbols });
    const symbols = await resolveMirrorMarkets('ALL', live.api);
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 5, maxLosses: 2, profitThreshold: 10, symbols }, strategy: testStrategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => Math.round(value * 100) / 100 });
    await session.attach();
    expect(live.api.send.mock.calls.map(([request]) => request.ticks).filter(Boolean)).toEqual(symbols);
    [3, 9, 3].forEach((digit, index) => live.emit(live.tick('R_10', 3 + index * 2, digit)));
    await flush();
    const buy = live.api.send.mock.calls.map(([request]) => request).find(request => request.buy);
    expect(buy).toMatchObject({ parameters: { underlying_symbol: 'R_10', barrier: '3' } });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', sell_price: 5.48, profit: 0.48 } });
    session.stop();
});

it('does not trade a partial market set while subscriptions are still starting', async () => {
    const symbols = Array.from({ length: 6 }, (_, index) => `1HZ${index + 10}V`);
    const live = createApi();
    const journal = jest.fn();
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 5, maxLosses: 2, profitThreshold: 10, symbols }, strategy: { ...testStrategy, waitForAllMarkets: true },
        journal, onStop: jest.fn(), round: value => Math.round(value * 100) / 100 });
    const attaching = session.attach();
    await flush();
    [1, 2, 1, 2].forEach((digit, index) => live.emit(live.tick(symbols[0], index + 2, digit)));
    expect(live.api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
    expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'signal', status: 'skipped',
        reason: 'Waiting for market subscriptions or connection recovery' }));
    await attaching;
    live.emit(live.tick(symbols[0], 6, 1));
    await flush();
    const buy = live.api.send.mock.calls.map(([request]) => request).find(request => request.buy);
    expect(buy).toMatchObject({ parameters: { underlying_symbol: symbols[0], barrier: '1' } });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', sell_price: 5.48, profit: 0.48 } });
    session.stop();
});

it('applies a settlement received before its buy response before accepting the next market signal', async () => {
    let confirmBuy;
    let requests = 0;
    const journal = jest.fn();
    const live = createApi({}, { buy: request => ++requests === 1
        ? new Promise(resolve => { confirmBuy = () => resolve({ buy: { contract_id: 1, buy_price: request.price } }); })
        : Promise.resolve({ buy: { contract_id: 2, buy_price: request.price } }) });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 5, maxLosses: 2, profitThreshold: 10, symbols: ['1HZ10V', '1HZ75V'] }, strategy: testStrategy,
        journal, onStop: jest.fn(), round: value => Math.round(value * 100) / 100 });
    await session.attach();
    [1, 2, 1, 2].forEach((digit, index) => live.emit(live.tick('1HZ10V', index + 2, digit)));
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -5 } });
    [7, 8, 7, 8].forEach((digit, index) => live.emit(live.tick('1HZ75V', index + 2, digit)));
    expect(requests).toBe(1);
    confirmBuy();
    await flush();
    expect(session.runtime.risk.stake).toBe(52.08);
    const events = journal.mock.calls.map(([event]) => event.type);
    expect(events).toContain('purchase');
    expect(events).toContain('settlement');
    expect(events.indexOf('purchase')).toBeLessThan(events.indexOf('settlement'));
    live.emit(live.tick('1HZ75V', 6, 7));
    await flush();
    const buys = live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys[1]).toMatchObject({ price: 52.08, parameters: { underlying_symbol: '1HZ75V', barrier: '7' } });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', sell_price: 57.08, profit: 5 } });
    session.stop();
});

it('detects a test signal on a standard two-second market', async () => {
    const live = createApi();
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 5, maxLosses: 2, profitThreshold: 10, symbols: ['R_10'] }, strategy: testStrategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => Math.round(value * 100) / 100 });
    await session.attach();
    [3, 9, 3].forEach((digit, index) => live.emit(live.tick('R_10', 3 + index * 2, digit)));
    await flush();
    const buy = live.api.send.mock.calls.map(([request]) => request).find(request => request.buy);
    expect(buy).toMatchObject({ parameters: { underlying_symbol: 'R_10', barrier: '3' } });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', sell_price: 5.48, profit: 0.48 } });
    session.stop();
});

it('resumes multiple markets after reconnect without replaying their subscription snapshots', async () => {
    let live = createApi();
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 5, maxLosses: 2, profitThreshold: 10, symbols: ['1HZ10V', '1HZ75V'] }, strategy: testStrategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => Math.round(value * 100) / 100 });
    await session.attach();
    [1, 2, 1].forEach((digit, index) => live.emit(live.tick('1HZ10V', index + 2, digit)));
    [5, 6, 5].forEach((digit, index) => live.emit(live.tick('1HZ75V', index + 2, digit)));
    live.disconnect();
    live = createApi({ '1HZ10V': [4, 1], '1HZ75V': [4, 5] });
    await session.attach();
    expect(live.api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
    live.emit(live.tick('1HZ75V', 5, 6));
    await flush();
    const buy = live.api.send.mock.calls.map(([request]) => request).find(request => request.buy);
    expect(buy).toMatchObject({ parameters: { underlying_symbol: '1HZ75V', barrier: '6' } });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', sell_price: 5.48, profit: 0.48 } });
    session.stop();
});
