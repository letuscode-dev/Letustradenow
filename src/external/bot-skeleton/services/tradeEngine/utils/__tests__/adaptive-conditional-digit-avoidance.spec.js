import { createAdaptiveConditionalDigitAvoidanceStrategy } from '../adaptive-conditional-digit-avoidance';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';

const symbol = '1HZ25V';
const make = settings => createAdaptiveConditionalDigitAvoidanceStrategy({ symbol, ...settings });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const history90 = () => {
    const values = [9, 4];
    for (let digit = 0; digit < 10; digit++) { values.push(digit); if (digit !== 4 && digit !== 9) values.push(4); }
    return values;
};
const fill = (rule, state, risk, values) => values.forEach((digit, i) => rule.evaluate(state, digit, risk, symbol, i + 1, false, true));

it('requires a complete history and defaults to 1000 ticks', () => {
    const rule = make(); expect(rule.initialHistoryTicks).toBe(1000);
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    Array(999).fill(4).forEach((digit, i) => expect(rule.evaluate(state, digit, risk, symbol, i + 1, true, true, Date.now())).toBeNull());
    expect(rule.evaluate(state, 4, risk, symbol, 1000, false, true, Date.now())).toBeNull();
    expect(state.matrix.totals[4]).toBe(999);
});

it.each([[0, 0], [0.9999, 9]])('randomly selects among equal least frequent successors, draw %s', (draw, barrier) => {
    const rule = make({ windowSize: 20, minimumProbability: 90, minimumObservations: 10, random: () => draw });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    fill(rule, state, risk, history90());
    const signal = rule.evaluate(state, 4, risk, symbol, 21, true, true, Date.now());
    expect(signal).toMatchObject({ anchor: 4, barrier, probability: 0.9, observations: 10, minimum: 1, contractType: 'DIGITDIFF', duration: 1 });
    expect(state.matrix.least(4).successors).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

it('includes zero counts, allows the anchor as barrier and skips an anchor with no observations', () => {
    const rule = make({ windowSize: 6, minimumObservations: 1, minimumProbability: 100, random: () => 0 });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    fill(rule, state, risk, [4, 1, 4, 2, 4, 3]);
    expect(rule.evaluate(state, 8, risk, symbol, 7, true, true, Date.now())).toBeNull();
    expect(state.reason).toBe('Insufficient anchor observations');
    const rule2 = make({ windowSize: 6, minimumObservations: 1, minimumProbability: 100, random: () => 0.9999 });
    const other = rule2.createDetector(); fill(rule2, other, risk, [9, 0, 9, 1, 9, 2]);
    const signal = rule2.evaluate(other, 9, risk, symbol, 7, true, true, Date.now());
    expect(signal).toMatchObject({ anchor: 9, barrier: 9, minimum: 0, probability: 1 });
});

it('applies inclusive probability and observation thresholds without requesting a quote too early', () => {
    const risk = make().createRisk({ stake: 1 });
    for (const [probability, observations, expected] of [[90, 10, true], [90.01, 10, false], [90, 11, false]]) {
        const rule = make({ windowSize: 20, minimumProbability: probability, minimumObservations: observations, random: () => 0 });
        const state = rule.createDetector(); fill(rule, state, risk, history90());
        expect(Boolean(rule.evaluate(state, 4, risk, symbol, 21, true, true, Date.now()))).toBe(expected);
    }
});

it.each([{ windowSize: 1 }, { windowSize: 1001 }, { minimumProbability: 101 }, { minimumObservations: 0 },
    { margin: -1 }, { duration: 0 }, { minimumProbability: true }, { random: 3 }])('rejects invalid settings %p', settings => expect(() => make(settings)).toThrow());

it('checks the actual proposal payout, strict positive edge and configured margin', async () => {
    const rule = make({ windowSize: 20, minimumProbability: 90, minimumObservations: 10, margin: 2, random: () => 0 });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    fill(rule, state, risk, history90());
    const signal = rule.evaluate(state, 4, risk, symbol, 21, true, true, Date.now());
    const request = jest.fn().mockResolvedValue({ proposal: { id: 'quote', ask_price: 1, payout: 1.2 } });
    await expect(rule.preparePurchase({ signal, stake: 1, symbol, duration: 1, durationUnit: 't', currency: 'USD', request })).resolves.toEqual({ id: 'quote', price: 1, contractType: 'DIGITDIFF' });
    expect(request).toHaveBeenCalledWith({ proposal: 1, amount: 1, basis: 'stake', contract_type: 'DIGITDIFF', barrier: '0', currency: 'USD', duration: 1, duration_unit: 't', underlying_symbol: symbol });
    expect(state.quote.breakEven).toBeCloseTo(1 / 1.2);
    expect(state.quote.expected).toBeCloseTo(0.08);
    await expect(rule.preparePurchase({ signal, stake: 22, symbol, duration: 1, durationUnit: 't', currency: 'USD', request: async () => ({ proposal: { id: 'boundary', ask_price: 22, payout: 25 } }) })).resolves.toMatchObject({ id: 'boundary', price: 22 });
    await expect(rule.preparePurchase({ signal, stake: 1, symbol, duration: 1, durationUnit: 't', currency: 'USD', request: async () => ({ proposal: { id: 'low', ask_price: 1, payout: 1.1 } }) })).rejects.toThrow('margin not met');
    await expect(rule.preparePurchase({ signal, stake: 1, symbol, duration: 1, durationUnit: 't', currency: 'USD', request: async () => ({ proposal: { id: 'invalid', ask_price: null, payout: 1.1 } }) })).rejects.toThrow('Invalid current proposal');
    const noMargin = make({ windowSize: 20, minimumProbability: 90, minimumObservations: 10, margin: 0, random: () => 0 });
    const next = noMargin.createDetector(); fill(noMargin, next, risk, history90());
    const noMarginSignal = noMargin.evaluate(next, 4, risk, symbol, 21, true, true, Date.now());
    await expect(noMargin.preparePurchase({ signal: noMarginSignal, stake: 1, symbol, duration: 1, durationUnit: 't', currency: 'USD', request: async () => ({ proposal: { id: 'equal', ask_price: 9, payout: 10 } }) })).rejects.toThrow('margin not met');
});

it('revalidates the barrier and invalidates a signal on any newer tick', () => {
    const rule = make({ windowSize: 6, minimumObservations: 1, minimumProbability: 100, random: () => 0 });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    fill(rule, state, risk, [4, 1, 4, 2, 4, 3]);
    const signal = rule.evaluate(state, 4, risk, symbol, 7, true, true, Date.now());
    expect(rule.isSignalFresh(signal)).toBe(true);
    expect(rule.isSignalFresh({ ...signal, observedAt: Date.now() - 1000 })).toBe(false);
    state.matrix.matrix[4][signal.barrier]++;
    expect(rule.isSignalFresh(signal)).toBe(false);
    state.matrix.matrix[4][signal.barrier]--;
    rule.evaluate(state, 4, risk, symbol, 8, true, false, Date.now());
    expect(rule.isSignalFresh(signal)).toBe(false);
});

it.each([['lost', -1, 0, 1, 0], ['won', 0.5, 0.5, 0, 1.5]])('stops on configured limit after %s', async (result, profit, takeProfit, stopLoss, sellPrice) => {
    const rule = make({ windowSize: 6, minimumObservations: 1, minimumProbability: 100, random: () => 0 });
    const runtime = createMirrorRuntime({ strategy: rule, settings: { stake: 1, takeProfit, stopLoss, martingale: 2 },
        buy: jest.fn().mockResolvedValue({ buy: { contract_id: 55, buy_price: 1 } }), refreshContract: () => new Promise(() => {}), journal: jest.fn() });
    [4, 1, 4, 2, 4, 3].forEach((digit, i) => runtime.tick(digit, i + 1, false, symbol));
    runtime.tick(4, 7, true, symbol); await flush();
    runtime.settle({ contract_id: 55, status: result, profit: String(profit), sell_price: String(sellPrice) });
    expect(runtime.risk.totalProfit).toBe(profit); expect(runtime.isEnabled()).toBe(false);
});

it('requests and buys a current proposal, updates the matrix while busy and preserves it through settlement', async () => {
    const listeners = new Set(), history = [4, 1, 4, 2, 4, 3]; let id = 90;
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'conditional' }, tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: history.map(d => 100 + d / 100), times: [92, 94, 96, 97, 98, 99] } };
            if (request.ticks) return tick(100, 4);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.proposal) return { proposal: { id: `quote-${request.amount}`, ask_price: request.amount, payout: request.amount * 1.09 } };
            if (request.buy) return { buy: { contract_id: id++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const strategy = make({ windowSize: 6, minimumObservations: 1, minimumProbability: 100, margin: 2, duration: 3, random: () => 0 });
    const create = strategy.createDetector; let detector;
    strategy.createDetector = () => { detector = create(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol], martingale: 2 }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach(); await flush(); await flush();
        const requests = () => api.send.mock.calls.map(([request]) => request);
        expect(requests().find(request => request.proposal)).toMatchObject({ contract_type: 'DIGITDIFF', underlying_symbol: symbol, barrier: '0', duration: 3, amount: 1 });
        expect(requests().find(request => request.buy)).toEqual({ buy: 'quote-1', price: 1 });
        const before = detector.matrix.sequence;
        emit(tick(101, 4)); emit(tick(102, 4));
        expect(detector.matrix.sequence).toBe(before + 2); expect(requests().filter(request => request.buy)).toHaveLength(1);
        expect(strategy.statistics(session.runtime.risk, detector)).toMatchObject({ activeBarrier: 0, quoteContext: 'Active contract proposal', quote: { price: 1, payout: 1.09 } });
        const snapshot = JSON.stringify(detector.matrix.matrix);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'lost', profit: '-1', sell_price: '0' } });
        expect(JSON.stringify(detector.matrix.matrix)).toBe(snapshot); expect(session.runtime.risk.stake).toBe(2);
        expect(strategy.statistics(session.runtime.risk, detector)).toMatchObject({ activeBarrier: null, quote: null });
        emit(tick(103, 4)); await flush(); await flush();
        expect(requests().filter(request => request.buy)).toEqual([{ buy: 'quote-1', price: 1 }, { buy: 'quote-2', price: 2 }]);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 91, status: 'won', profit: '0.18', sell_price: '2.18' } });
        expect(session.runtime.risk.stake).toBe(1);
    } finally { session.stop(); }
});

it('does not buy a stale proposal when a new tick arrives, and can trade on a later fresh signal', async () => {
    const listeners = new Set(), history = [4, 1, 4, 2, 4, 3]; let resolveFirst, proposalCount = 0;
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'conditional-stale' }, tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(request => {
            if (request.ticks_history) return Promise.resolve({ history: { prices: history.map(d => 100 + d / 100), times: history.map((_, i) => 94 + i) } });
            if (request.ticks) return Promise.resolve(tick(100, 4));
            if (request.proposal_open_contract && request.subscribe) return Promise.resolve({ subscription: { id: 'contracts' } });
            if (request.proposal && ++proposalCount === 1) return new Promise(resolve => { resolveFirst = resolve; });
            if (request.proposal) return Promise.resolve({ proposal: { id: 'fresh', ask_price: 1, payout: 1.09 } });
            if (request.buy) return Promise.resolve({ buy: { contract_id: 95, buy_price: 1 } });
            return Promise.resolve({});
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const strategy = make({ windowSize: 6, minimumObservations: 1, minimumProbability: 100, random: () => 0 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol] }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach(); await flush();
        expect(resolveFirst).toEqual(expect.any(Function));
        emit(tick(101, 4));
        resolveFirst({ proposal: { id: 'stale', ask_price: 1, payout: 1.09 } });
        await flush(); await flush();
        expect(api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
        expect(session.runtime.isEnabled()).toBe(true); expect(session.runtime.pendingBuys()).toBe(0);
        emit(tick(102, 4)); await flush(); await flush();
        expect(api.send.mock.calls.some(([request]) => request.buy === 'fresh')).toBe(true);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 95, status: 'won', profit: '0.09', sell_price: '1.09' } });
    } finally { session.stop(); }
});
