import { createTestSignalStrategy } from '../../../../../../test-utils/trade-signal-strategy';
import { createAnchorPairHybridStrategy } from '../anchor-pair-hybrid';
import { createLastTwoHighUnderEightStrategy } from '../last-two-high-under-eight';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createOverProbabilityRecoveryStrategy } from '../over-probability-recovery';
import { createThreeReferenceOverStrategy } from '../three-reference-over';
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

it('initializes the probability window from tick history before trading the live tip', async () => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 5] }, { history: () => ({ pip_size: 2, history: {
        times: Array.from({ length: 9 }, (_, index) => 91 + index),
        prices: Array.from({ length: 9 }, (_, index) => index < 3 ? 100 : 100.03),
    } }) });
    const strategy = createOverProbabilityRecoveryStrategy({ symbol });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols: [symbol] }, strategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    await flush();
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(live.api.send.mock.calls.map(([request]) => request).find(request => request.ticks_history)).toMatchObject({
        ticks_history: symbol, start: 91, end: '99', count: 9, style: 'ticks',
    });
    expect(buys()).toHaveLength(1);
    expect(buys()[0].parameters).toMatchObject({ underlying_symbol: symbol, contract_type: 'DIGITOVER', barrier: '2', duration: 1 });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1' } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('runs the requested default entry and recovery rules, then stops at the configured loss limit', async () => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 4] }, { history: () => ({ pip_size: 2, history: {
        times: Array.from({ length: 9 }, (_, index) => 91 + index),
        prices: Array.from({ length: 9 }, (_, index) => index < 3 ? 100 : 100.04),
    } }) });
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, stopLoss: 3 });
    const onStop = jest.fn();
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols: [symbol] }, strategy,
        journal: jest.fn(), onStop, round: value => Math.round(value * 100) / 100 });
    await session.attach();
    await flush();
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(1);
    expect(buys()[0]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITOVER', barrier: '2',
        duration: 1, duration_unit: 't', underlying_symbol: symbol } });

    // The exit tick arrives before the loss confirmation. It leaves 7/10
    // digits over 2, so the next contract can start immediately on settlement.
    live.emit(live.tick(symbol, 101, 0));
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 101,
    } });
    expect(buys()).toHaveLength(2);
    expect(buys()[1]).toMatchObject({ price: 3.5, parameters: { amount: 3.5, contract_type: 'DIGITOVER',
        barrier: '2', duration: 1, duration_unit: 't', underlying_symbol: symbol } });
    await flush();

    live.emit(live.tick(symbol, 102, 0));
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 2, status: 'lost', profit: '-3.5', sell_price: '0', exit_spot_time: 102,
    } });
    expect(onStop).toHaveBeenCalledWith('Stop loss reached');
    expect(session.runtime.risk).toMatchObject({ totalProfit: -4.5, stopped: true, stopReason: 'Stop loss reached' });
    live.emit(live.tick(symbol, 103, 4));
    expect(buys()).toHaveLength(2);
    expect(session.isCleaned()).toBe(true);
});

it('buys Over 2 and then a threshold-qualified Over 4 after a loss on the selected market', async () => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 0] });
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, windowSize: 4, entryThreshold: 75, recoveryThreshold: 50, recoveryBarrier: 4, payoutPercent: 95 });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols: [symbol] }, strategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    [3, 4, 5].forEach((digit, index) => live.emit(live.tick(symbol, 101 + index, digit)));
    await flush();
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()[0]).toEqual({ buy: '1', price: 1, parameters: { amount: 1, basis: 'stake', currency: 'USD',
        contract_type: 'DIGITOVER', barrier: '2', duration: 1, duration_unit: 't', underlying_symbol: symbol } });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', profit: '-1', sell_price: '0' } });
    [0, 0].forEach((digit, index) => live.emit(live.tick(symbol, 104 + index, digit)));
    expect(buys()).toHaveLength(1);
    live.emit(live.tick(symbol, 106, 6));
    expect(buys()[1]).toMatchObject({ price: 1 + 100 / 95, parameters: { amount: 1 + 100 / 95, contract_type: 'DIGITOVER', barrier: '4', duration: 1, underlying_symbol: symbol } });
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', profit: '1', sell_price: '2' } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('sends the configured duration and Over barriers for both entry and recovery', async () => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 0] });
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, windowSize: 4, entryThreshold: 75,
        recoveryThreshold: 50, entryBarrier: 1, recoveryBarrier: 6, duration: 3, payoutPercent: 50 });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols: [symbol] }, strategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    [2, 6, 7].forEach((digit, index) => live.emit(live.tick(symbol, 101 + index, digit)));
    await flush();
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()[0].parameters).toMatchObject({ underlying_symbol: symbol, contract_type: 'DIGITOVER',
        barrier: '1', duration: 3, duration_unit: 't', amount: 1 });
    [0, 0, 0].forEach((digit, index) => live.emit(live.tick(symbol, 104 + index, digit)));
    expect(buys()).toHaveLength(1);
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', profit: '-1', sell_price: '0' } });
    live.emit(live.tick(symbol, 107, 7));
    expect(buys()).toHaveLength(1);
    live.emit(live.tick(symbol, 108, 8));
    expect(buys()[1].parameters).toMatchObject({ underlying_symbol: symbol, contract_type: 'DIGITOVER',
        barrier: '6', duration: 3, duration_unit: 't', amount: 3 });
    await flush();
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', profit: '1.5', sell_price: '4.5' } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('uses the known market precision when an Over probability tick omits pip_size', async () => {
    const symbol = '1HZ75V';
    const live = createApi({ [symbol]: [100, 0] });
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, windowSize: 2, entryThreshold: 50 });
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'CR123', account: 'CR123',
        currency: 'USD', settings: { stake: 1, symbols: [symbol] }, strategy,
        journal: jest.fn(), onStop: jest.fn(), round: value => value });
    await session.attach();
    const second = live.tick(symbol, 101, 5);
    delete second.tick.pip_size;
    live.emit(second);
    await flush();
    const buys = live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(1);
    expect(buys[0].parameters).toMatchObject({ underlying_symbol: symbol, contract_type: 'DIGITOVER', barrier: '2' });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1' } });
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

it('scans multiple Volatility feeds and buys on the market with the matching hybrid signal', async () => {
    const symbols = ['1HZ10V', '1HZ25V'];
    let contractId = 0;
    const live = createApi({ '1HZ10V': [100, 4], '1HZ25V': [100, 4] }, { buy: request => ({ buy: {
        contract_id: ++contractId, buy_price: request.price, payout: 1.9,
    } }) });
    const events = [];
    const session = createMirrorBotSession({ getApi: () => live.api, getAccount: () => 'VRTC123', account: 'VRTC123',
        currency: 'USD', settings: { stake: 1, symbols }, strategy: createAnchorPairHybridStrategy({ symbols }),
        journal: event => events.push(event), onStop: jest.fn(), round: value => value });
    await session.attach();
    [2, 6, 7, 9, 4].forEach((digit, index) => live.emit(live.tick(symbols[1], 101 + index, digit)));
    [7, 3, 8, 2, 4].forEach((digit, index) => live.emit(live.tick(symbols[0], 101 + index, digit)));
    await flush();
    const buys = () => live.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(1);
    expect(buys()[0]).toMatchObject({ price: 1, parameters: {
        underlying_symbol: symbols[1], contract_type: 'DIGITEVEN', duration: 1, duration_unit: 't',
    } });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 1, status: 'lost', sell_price: '0', profit: '-1', exit_spot_time: 105,
    } });
    [4, 7, 3, 8, 2, 4].forEach((digit, index) => live.emit(live.tick(symbols[0], 106 + index, digit)));
    await flush();
    expect(buys()).toHaveLength(2);
    expect(buys()[1]).toMatchObject({ price: 1, parameters: { underlying_symbol: symbols[0], contract_type: 'DIGITODD' } });
    live.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 2, status: 'won', sell_price: '1.9', profit: '0.9', exit_spot_time: 112,
    } });
    expect(events.filter(event => event.type === 'settlement')).toHaveLength(2);
    expect(session.runtime.risk).toMatchObject({ trades: 2, wins: 1, losses: 1, stake: 1 });
    session.stop();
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
