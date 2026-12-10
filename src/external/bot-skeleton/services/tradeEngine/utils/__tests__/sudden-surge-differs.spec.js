import { createSuddenSurgeDiffersStrategy } from '../sudden-surge-differs';
import { createMirrorBotSession } from '../mirror-bot-session';

const symbol = '1HZ25V';
const makeRule = options => createSuddenSurgeDiffersStrategy({ symbol, ...options });
const feed = (rule, state, digits, start = 1, executable = false, available = true) =>
    digits.map((digit, index) => rule.evaluate(state, digit, {}, symbol, start + index, executable, available));
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('loads 20 ticks by default and selects the highest eligible newer-window count', () => {
    const rule = makeRule({ random: () => 0 });
    expect(rule.initialHistoryTicks).toBe(20);
    const state = rule.createDetector();
    feed(rule, state, [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 6, 6, 6, 7, 7, 7, 7, 8, 9]);
    const signal = rule.evaluate(state, 9, {}, symbol, 21, true, true);
    expect(signal).toMatchObject({ barrier: 7, occurrences: 4, duration: 1, contractType: 'DIGITDIFF' });
});

it.each([[0, 6], [0.999, 7]])('randomly selects among equal highest counts with random %s', (random, expected) => {
    const rule = makeRule({ windowSize: 5, minimumOccurrences: 2, random: () => random });
    const state = rule.createDetector();
    feed(rule, state, [0, 0, 0, 0, 0, 1, 6, 6, 7, 7]);
    expect(rule.evaluate(state, 2, {}, symbol, 11, true, true)).toMatchObject({ barrier: expected, occurrences: 2 });
});

it('does not trade before initialization, below the threshold, from history or on duplicate and busy ticks', () => {
    const rule = makeRule({ windowSize: 3, minimumOccurrences: 3 });
    const state = rule.createDetector();
    expect(feed(rule, state, [0, 0, 0, 2, 2], 1, true).every(value => value === null)).toBe(true);
    expect(rule.evaluate(state, 1, {}, symbol, 6, true, true)).toBeNull();
    expect(rule.evaluate(state, 2, {}, symbol, 7, false, true)).toBeNull();
    expect(rule.evaluate(state, 2, {}, symbol, 7, true, true)).toBeNull();
    expect(rule.evaluate(state, 2, {}, symbol, 8, true, false)).toBeNull();
    expect(rule.evaluate(state, 3, {}, 'R_25', 9, true, true)).toBeNull();
});

it.each([1, 2, 10, 500])('matches an independent two-window calculation after every tick for size %i', size => {
    const minimum = Math.min(3, size);
    const rule = makeRule({ windowSize: size, minimumOccurrences: minimum, random: () => 0.999 });
    const state = rule.createDetector();
    const digits = [];
    let seed = 4321;
    for (let i = 0; i < 1400; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10;
        const executable = i % 3 !== 0, available = i % 5 !== 0;
        const signal = rule.evaluate(state, digit, {}, symbol, i + 1, executable, available);
        digits.push(digit);
        if (digits.length > size * 2) digits.shift();
        const counts = list => Array.from({ length: 10 }, (_, value) => list.filter(item => item === value).length);
        const a = counts(digits.slice(0, Math.min(size, digits.length)));
        const b = counts(digits.slice(size));
        expect(state.olderCounts).toEqual(a);
        expect(state.newerCounts).toEqual(b);
        const candidates = b.map((count, value) => ({ value, count })).filter(item => !a[item.value] && item.count >= minimum);
        const highest = Math.max(0, ...candidates.map(item => item.count));
        const tied = candidates.filter(item => item.count === highest);
        if (digits.length < size * 2 || !executable || !available || !tied.length) expect(signal).toBeNull();
        else expect(signal).toMatchObject({ barrier: tied[tied.length - 1].value, occurrences: highest });
    }
});

it.each([[0, 1], [501, 1], [2.5, 1], [5, 0], [5, 6], [true, 1], [5, true]])('rejects invalid size %p or threshold %p', (windowSize, minimumOccurrences) => {
    expect(() => makeRule({ windowSize, minimumOccurrences })).toThrow();
});

it('preserves windows through settlements and clears them on an explicit detector reset', () => {
    const rule = makeRule({ windowSize: 3, minimumOccurrences: 2 });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    feed(rule, state, [0, 0, 0, 1, 1, 2, 2, 2], 1, true, false);
    const before = JSON.stringify(state);
    rule.applySettlement(risk, { result: 'lost', profit: -1 }, value => value);
    rule.applySettlement(risk, { result: 'won', profit: 0.1 }, value => value);
    expect(JSON.stringify(state)).toBe(before);
    rule.reset(state);
    expect(state.digits).toEqual([]);
    expect(state.olderCounts).toEqual(Array(10).fill(0));
    expect(state.newerCounts).toEqual(Array(10).fill(0));
});

it('rejects gapped initial history and waits for two complete live windows', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'surge-gap' },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: [100, 100, 100.01, 100.01], times: [95, 97, 98, 99] } };
            if (request.ticks) return tick(100, 0);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: 89, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const journal = jest.fn();
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol] }, strategy: makeRule({ windowSize: 2, minimumOccurrences: 2 }), journal, onStop: jest.fn() });
    try {
        await session.attach();
        await flush();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'initial_tick_history_unavailable' }));
        emit(tick(101, 0));
        emit(tick(102, 1));
        expect(buys()).toHaveLength(0);
        emit(tick(103, 1));
        expect(buys()[0].parameters).toMatchObject({ barrier: '1', contract_type: 'DIGITDIFF' });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 89, status: 'won', profit: '0.1', sell_price: '1.1' } });
    } finally { session.stop(); }
});

it('loads history, purchases, keeps updating while busy, and applies settlement and martingale controls', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'surge-ticks' },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const history = [0, 1, 2, 3, 4, 5, 6, 8, 9, 0, 1, 2, 3, 4, 5, 6, 8, 7, 7, 7];
    let id = 90;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: history.map(digit => 100 + digit / 100), times: history.map((_, i) => 80 + i) } };
            if (request.ticks) return tick(100, 7);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: id++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const strategy = makeRule({ duration: 3, random: () => 0 });
    const createDetector = strategy.createDetector;
    let detector;
    strategy.createDetector = () => { detector = createDetector(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: [symbol], takeProfit: 10, stopLoss: 10, martingale: 2 }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach();
        await flush();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(api.send).toHaveBeenCalledWith({ ticks_history: symbol, end: '99', count: 20, style: 'ticks' });
        expect(buys()).toHaveLength(1);
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: symbol, barrier: '7', contract_type: 'DIGITDIFF', duration: 3, amount: 2 });
        const beforeBusy = detector.head;
        emit(tick(101, 7));
        emit(tick(102, 7));
        expect(detector.head).toBe((beforeBusy + 2) % 20);
        expect(buys()).toHaveLength(1);
        const snapshot = JSON.stringify(detector);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'lost', profit: '-2', sell_price: '0' } });
        expect(JSON.stringify(detector)).toBe(snapshot);
        emit(tick(103, 7));
        expect(buys()).toHaveLength(2);
        expect(buys()[1].parameters).toMatchObject({ barrier: '7', duration: 3, amount: 4 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 91, status: 'won', profit: '0.4', sell_price: '4.4' } });
        expect(session.runtime.risk.stake).toBe(2);
    } finally { session.stop(); }
});
