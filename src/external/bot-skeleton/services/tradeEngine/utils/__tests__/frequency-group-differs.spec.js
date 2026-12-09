import { createFrequencyGroupDiffersStrategy } from '../frequency-group-differs';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';

const a = '1HZ75V';
const b = '1HZ25V';
const makeRule = options => createFrequencyGroupDiffersStrategy({ signalMarket: a, executionMarket: b, ...options });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])('trades Market B Differs %i for the same live digit on Market A', digit => {
    const rule = makeRule({ duration: 3 });
    const state = rule.createDetector();
    expect(rule.evaluate(state, 9, {}, b, 1, true, true)).toBeNull();
    expect(rule.evaluate(state, digit, {}, a, 1, true, true)).toMatchObject({
        trigger: digit, barrier: digit, signalMarket: a, symbol: b, contractType: 'DIGITDIFF', duration: 3,
    });
});

it('uses only fresh available signal-market ticks and waits for a valid execution feed', () => {
    const rule = makeRule();
    const state = rule.createDetector();
    expect(rule.evaluate(state, 1, {}, a, 1, true, true)).toBeNull();
    expect(rule.evaluate(state, 2, {}, b, 1, false, true)).toBeNull();
    expect(rule.evaluate(state, 2, {}, a, 2, true, true)).toBeNull();
    expect(rule.evaluate(state, 3, {}, b, 2, true, true)).toBeNull();
    expect(rule.evaluate(state, 3, {}, a, 3, false, true)).toBeNull();
    expect(rule.evaluate(state, 4, {}, a, 4, true, false)).toBeNull();
    expect(rule.evaluate(state, 4, {}, a, 4, true, true)).toBeNull();
    expect(rule.evaluate(state, 5, {}, a, 5, true, true)).toMatchObject({ barrier: 5, symbol: b });
    rule.invalidateLiveTick(state, b);
    expect(rule.evaluate(state, 6, {}, a, 6, true, true)).toBeNull();
    rule.evaluate(state, 6, {}, b, 3, true, true);
    expect(rule.evaluate(state, 7, {}, a, 7, true, true)).toMatchObject({ barrier: 7 });
    expect(rule.evaluate(state, 8, {}, 'R_100', 8, true, true)).toBeNull();
});

it('supports the same market for both roles without requiring a second tick', () => {
    const rule = createFrequencyGroupDiffersStrategy({ signalMarket: a, executionMarket: a });
    const state = rule.createDetector();
    expect(rule.evaluate(state, 8, {}, a, 1, true, true)).toMatchObject({ trigger: 8, barrier: 8, symbol: a });
});

it('allows distinct ticks sharing a second on irregular markets', () => {
    const rule = makeRule({ signalMarket: 'frxEURUSD' });
    const state = rule.createDetector();
    rule.evaluate(state, 0, {}, b, 10, true, true);
    expect(rule.evaluate(state, 2, {}, 'frxEURUSD', 10, true, true)).toMatchObject({ barrier: 2 });
    expect(rule.evaluate(state, 3, {}, 'frxEURUSD', 10, true, true)).toMatchObject({ barrier: 3 });
});

it('rejects invalid markets and contract durations', () => {
    expect(() => makeRule({ signalMarket: '' })).toThrow('Select both');
    expect(() => makeRule({ executionMarket: '' })).toThrow('Select both');
    expect(() => makeRule({ duration: 0 })).toThrow();
});

it('does not execute historical, duplicate or busy ticks and preserves settlement controls', async () => {
    const strategy = makeRule({ duration: 2 });
    let contractId = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++contractId, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy, settings: { stake: 2, martingale: 2 }, buy, journal: jest.fn(), refreshContract: async () => ({}) });
    runtime.tick(4, 1, false, a);
    runtime.tick(1, 1, true, b);
    runtime.tick(4, 2, true, a);
    expect(buy).toHaveBeenCalledWith({ barrier: 4, stake: 2, symbol: b, contractType: 'DIGITDIFF', duration: 2 });
    await flush();
    runtime.tick(5, 3, true, a);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.settle({ contract_id: 1, status: 'lost', sell_price: 0, profit: -2 });
    expect(runtime.risk.stake).toBe(4);
    runtime.tick(5, 3, true, a);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(6, 4, true, a);
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ barrier: 6, stake: 4, symbol: b });
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', sell_price: 4.4, profit: 0.4 });
    expect(runtime.risk.stake).toBe(2);
});

it('subscribes to both markets without history and buys and settles on the execution market', async () => {
    const listeners = new Set();
    const tick = (market, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${market}` },
        tick: { symbol: market, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let contractId = 90;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks) return tick(request.ticks, 100, 0);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: contractId++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: [a, b], takeProfit: 10, stopLoss: 10, martingale: 2 },
        strategy: makeRule({ duration: 3 }), journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach();
        expect(api.send).toHaveBeenCalledWith({ ticks: a, subscribe: 1 });
        expect(api.send).toHaveBeenCalledWith({ ticks: b, subscribe: 1 });
        expect(api.send.mock.calls.some(([request]) => request.ticks_history)).toBe(false);
        expect(buys()).toHaveLength(0);
        emit(tick(b, 101, 9));
        expect(buys()).toHaveLength(0);
        emit(tick(a, 101, 0));
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: b, barrier: '0', contract_type: 'DIGITDIFF', duration: 3, amount: 2 });
        await flush();
        emit(tick(a, 102, 7));
        expect(buys()).toHaveLength(1);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'lost', profit: '-2', sell_price: '0' } });
        emit(tick(a, 103, 9));
        expect(buys()).toHaveLength(2);
        expect(buys()[1].parameters).toMatchObject({ underlying_symbol: b, barrier: '9', contract_type: 'DIGITDIFF', duration: 3, amount: 4 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 91, status: 'won', profit: '0.4', sell_price: '4.4' } });
        expect(session.runtime.risk.stake).toBe(2);
    } finally { session.stop(); }
});

it('waits for the execution-market gap to recover and does not replay an old signal', async () => {
    const listeners = new Set();
    const tick = (market, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `gap-${market}` },
        tick: { symbol: market, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let resolveGap;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(request => {
            if (request.ticks_history) return new Promise(resolve => { resolveGap = resolve; });
            if (request.ticks) return Promise.resolve(tick(request.ticks, 100, 0));
            if (request.proposal_open_contract && request.subscribe) return Promise.resolve({ subscription: { id: 'contracts' } });
            if (request.buy) return Promise.resolve({ buy: { contract_id: 92, buy_price: request.price } });
            return Promise.resolve({});
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [a, b] }, strategy: makeRule(), journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        emit(tick(b, 102, 2));
        await flush();
        expect(typeof resolveGap).toBe('function');
        emit(tick(a, 101, 1));
        expect(buys()).toHaveLength(0);
        resolveGap({ history: { prices: [100.01], times: [101] } });
        await flush();
        expect(buys()).toHaveLength(0);
        emit(tick(a, 102, 2));
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: b, barrier: '2', contract_type: 'DIGITDIFF' });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 92, status: 'won', profit: '0.1', sell_price: '1.1' } });
    } finally { session.stop(); }
});
