import { createFrequencyGroupDiffersStrategy } from '../frequency-group-differs';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';

const symbol = '1HZ25V';
const makeRule = (windowSize = 10, duration = 1) => createFrequencyGroupDiffersStrategy({ symbol, windowSize, duration });
const historical = (rule, state, digits) => digits.forEach((digit, index) => rule.evaluate(state, digit, {}, symbol, index + 1, false, true));
const marketState = state => state.markets.get(symbol);

it.each([0, 1, 2, 3, 4])('trades Group A digit %i against the corresponding Group B position', digit => {
    const rule = makeRule();
    const state = rule.createDetector();
    const initial = [digit, ...Array.from({ length: 10 }, (_, n) => n).filter(n => n !== digit)];
    historical(rule, state, initial);
    expect(rule.evaluate(state, digit, {}, symbol, 11, true, true))
        .toMatchObject({ trigger: digit, position: digit + 1, barrier: digit + 5, contractType: 'DIGITDIFF', duration: 1 });
});

it.each([5, 6, 7, 8, 9])('skips Group B digit %i', digit => {
    const rule = makeRule();
    const state = rule.createDetector();
    historical(rule, state, [digit, ...Array.from({ length: 10 }, (_, n) => n).filter(n => n !== digit)]);
    expect(rule.evaluate(state, digit, {}, symbol, 11, true, true)).toBeNull();
});

it('breaks equal-frequency ties by ascending digit and permits zero-frequency digits in both rankings', () => {
    const rule = makeRule(6);
    const state = rule.createDetector();
    historical(rule, state, [0, 1, 2, 3, 4, 5]);
    expect(rule.evaluate(state, 0, {}, symbol, 7, true, true))
        .toMatchObject({ trigger: 0, position: 5, barrier: 5 });
    expect(marketState(state).counts).toEqual([1, 1, 1, 1, 1, 1, 0, 0, 0, 0]);
    expect(marketState(state).groupA).toEqual([6, 7, 8, 9, 0]);
    expect(marketState(state).groupB).toEqual([1, 2, 3, 4, 5]);
});

it('updates the window before ranking, ignores historical, busy and duplicate signals, and keeps counts through settlement', () => {
    const rule = makeRule();
    const state = rule.createDetector();
    const risk = rule.createRisk({ stake: 1 });
    historical(rule, state, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(rule.evaluate(state, 0, risk, symbol, 11, true, true)).toMatchObject({ trigger: 0, barrier: 5 });
    expect(rule.evaluate(state, 1, risk, symbol, 12, true, false)).toBeNull();
    expect(rule.evaluate(state, 2, risk, symbol, 13, false, true)).toBeNull();
    expect(rule.evaluate(state, 2, risk, symbol, 13, true, true)).toBeNull();
    const snapshot = { digits: [...marketState(state).digits], counts: [...marketState(state).counts] };
    rule.applySettlement(risk, { result: 'lost', profit: -1 }, value => value);
    rule.applySettlement(risk, { result: 'won', profit: 0.1 }, value => value);
    expect(marketState(state).digits).toEqual(snapshot.digits);
    expect(marketState(state).counts).toEqual(snapshot.counts);
    expect(rule.evaluate(state, 3, risk, 'R_25', 14, true, true)).toBeNull();
});

it.each([1, 7, 100, 1000])('matches an independently calculated rolling frequency ranking for window %i', size => {
    const rule = makeRule(size, 3);
    const state = rule.createDetector();
    const digits = [];
    let seed = 84621;
    for (let i = 0; i < 1400; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10;
        const executable = i % 3 !== 0, available = i % 5 !== 0;
        const signal = rule.evaluate(state, digit, {}, symbol, i + 1, executable, available);
        digits.push(digit);
        if (digits.length > size) digits.shift();
        const counts = Array(10).fill(0);
        digits.forEach(value => { counts[value] += 1; });
        expect(marketState(state).counts).toEqual(counts);
        const ranked = Array.from({ length: 10 }, (_, value) => value).sort((a, b) => counts[a] - counts[b] || a - b);
        if (digits.length >= size) {
            expect(marketState(state).groupA).toEqual(ranked.slice(0, 5));
            expect(marketState(state).groupB).toEqual(ranked.slice(5));
        }
        const index = ranked.indexOf(digit);
        if (digits.length < size || !executable || !available || index >= 5) expect(signal).toBeNull();
        else expect(signal).toMatchObject({ trigger: digit, position: index + 1, barrier: ranked[index + 5], contractType: 'DIGITDIFF', duration: 3 });
    }
});

it.each([0, -1, 1.5, 1001, '', true])('rejects invalid history size %p', size => {
    expect(() => makeRule(size)).toThrow('history window between 1 and 1000');
});

it('uses Market A only for triggers and pairs it with the independently ranked Market B', () => {
    const a = '1HZ75V', b = '1HZ50V';
    const rule = createFrequencyGroupDiffersStrategy({ signalMarket: a, executionMarket: b, windowSize: 10, duration: 2 });
    const state = rule.createDetector();
    const aDigits = [1, 0, 2, 3, 4, 5, 6, 7, 8, 9];
    const bDigits = [0, 0, 2, 2, 4, 4, 6, 6, 8, 8];
    aDigits.forEach((digit, i) => rule.evaluate(state, digit, {}, a, i + 1, false, true));
    expect(rule.evaluate(state, 1, {}, a, 11, true, true)).toBeNull();
    bDigits.forEach((digit, i) => rule.evaluate(state, digit, {}, b, i + 1, false, true));
    expect(state.markets.get(a).groupA).toEqual([0, 1, 2, 3, 4]);
    expect(state.markets.get(b).groupB).toEqual([0, 2, 4, 6, 8]);
    expect(rule.evaluate(state, 0, {}, b, 11, true, true)).toBeNull();
    expect(rule.evaluate(state, 0, {}, a, 12, true, true)).toMatchObject({
        trigger: 0, position: 1, barrier: 0, symbol: b, signalMarket: a, contractType: 'DIGITDIFF', duration: 2,
    });
    const aBefore = [...state.markets.get(a).digits];
    rule.reset(state, b);
    expect(state.markets.get(a).digits).toEqual(aBefore);
    expect(state.markets.get(b).digits).toEqual([]);
    expect(rule.evaluate(state, 2, {}, a, 13, true, true)).toBeNull();
});

it.each([0, 1, 2, 3, 4])('pairs Market A position %i with the same position in Market B', digit => {
    const a = '1HZ75V', b = '1HZ50V';
    const rule = createFrequencyGroupDiffersStrategy({ signalMarket: a, executionMarket: b, windowSize: 10 });
    const state = rule.createDetector();
    const aDigits = [digit, ...Array.from({ length: 10 }, (_, n) => n).filter(n => n !== digit)];
    const bDigits = [0, 0, 2, 2, 4, 4, 6, 6, 8, 8];
    aDigits.forEach((value, i) => rule.evaluate(state, value, {}, a, i + 1, false, true));
    bDigits.forEach((value, i) => rule.evaluate(state, value, {}, b, i + 1, false, true));
    expect(rule.evaluate(state, 0, {}, b, 11, true, true)).toBeNull();
    expect(rule.evaluate(state, digit, {}, a, 11, true, true)).toMatchObject({
        trigger: digit, position: digit + 1, barrier: digit * 2, symbol: b,
    });
});

it('can trade Market B Differs 7 when Market A emits its paired digit 3', () => {
    const a = '1HZ75V', b = '1HZ50V';
    const rule = createFrequencyGroupDiffersStrategy({ signalMarket: a, executionMarket: b, windowSize: 19 });
    const state = rule.createDetector();
    [3, 0, 0, 1, 1, 2, 2, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9].forEach((value, i) => rule.evaluate(state, value, {}, a, i + 1, false, true));
    [7, 0, 1, 2, 3, 4, 7, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9].forEach((value, i) => rule.evaluate(state, value, {}, b, i + 1, false, true));
    rule.evaluate(state, 7, {}, b, 20, true, true);
    expect(rule.evaluate(state, 3, {}, a, 20, true, true)).toMatchObject({ trigger: 3, position: 1, barrier: 7, symbol: b });
});

it('blocks Market A entries while the execution feed is recovering and never replays a stale signal', () => {
    const a = '1HZ75V', b = '1HZ50V';
    const strategy = createFrequencyGroupDiffersStrategy({ signalMarket: a, executionMarket: b, windowSize: 10 });
    const buy = jest.fn(() => new Promise(() => {}));
    const runtime = createMirrorRuntime({ strategy, settings: { stake: 1 }, buy, journal: jest.fn(), refreshContract: jest.fn() });
    for (let digit = 0; digit < 10; digit++) {
        runtime.tick(digit, digit + 1, false, a);
        runtime.tick(digit, digit + 1, false, b);
    }
    runtime.clearPendingTick(b);
    runtime.tick(0, 11, true, a);
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(0, 11, false, b);
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(1, 12, true, b);
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(1, 12, true, a);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ symbol: b, barrier: 6, contractType: 'DIGITDIFF' });
});

it('loads both market histories independently and trades on Market B from fresh Market A ticks', async () => {
    const a = '1HZ75V', b = '1HZ50V';
    const listeners = new Set();
    const tick = (market, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${market}` },
        tick: { symbol: market, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const history = digits => ({ history: { prices: digits.map(digit => 100 + digit / 100), times: Array.from({ length: 10 }, (_, i) => 90 + i) } });
    let resolveB;
    let contractId = 90;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(request => {
            if (request.ticks_history === a) return Promise.resolve(history([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
            if (request.ticks_history === b) return new Promise(resolve => { resolveB = resolve; });
            if (request.ticks) return Promise.resolve(tick(request.ticks, 100, 0));
            if (request.proposal_open_contract && request.subscribe) return Promise.resolve({ subscription: { id: 'contracts' } });
            if (request.buy) return Promise.resolve({ buy: { contract_id: contractId++, buy_price: request.price } });
            return Promise.resolve({});
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const strategy = createFrequencyGroupDiffersStrategy({ signalMarket: a, executionMarket: b, windowSize: 10, duration: 3 });
    const createDetector = strategy.createDetector;
    let detector;
    strategy.createDetector = () => { detector = createDetector(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: [a, b], takeProfit: 10, stopLoss: 10, martingale: 2 }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        const attached = session.attach();
        await new Promise(resolve => setTimeout(resolve, 0));
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(typeof resolveB).toBe('function');
        emit(tick(a, 101, 1));
        expect(buys()).toHaveLength(0);
        resolveB(history([0, 0, 2, 2, 4, 4, 6, 6, 8, 8]));
        await attached;
        expect(api.send).toHaveBeenCalledWith({ ticks_history: a, end: '99', count: 10, style: 'ticks' });
        expect(api.send).toHaveBeenCalledWith({ ticks_history: b, end: '99', count: 10, style: 'ticks' });
        expect(buys()).toHaveLength(0);
        emit(tick(a, 102, 2));
        expect(buys()).toHaveLength(1);
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: b, barrier: '4', contract_type: 'DIGITDIFF', duration: 3, amount: 2 });
        expect(session.runtime.signals[0]).toMatchObject({ symbol: b, signalMarket: a, market: b });
        await new Promise(resolve => setTimeout(resolve, 0));
        emit(tick(b, 101, 2));
        emit(tick(a, 103, 3));
        expect(buys()).toHaveLength(1);
        expect(detector.markets.get(b).groupB).toEqual([0, 4, 6, 8, 2]);
        const snapshots = [a, b].map(market => [...detector.markets.get(market).digits]);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'lost', profit: '-2', sell_price: '0' } });
        expect([a, b].map(market => detector.markets.get(market).digits)).toEqual(snapshots);
        expect(buys()).toHaveLength(1);
        emit(tick(a, 104, 4));
        expect(buys()).toHaveLength(2);
        expect(buys()[1].parameters).toMatchObject({ underlying_symbol: b, barrier: '2', contract_type: 'DIGITDIFF', duration: 3, amount: 4 });
        await new Promise(resolve => setTimeout(resolve, 0));
        const beforeWin = [a, b].map(market => [...detector.markets.get(market).digits]);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 91, status: 'won', profit: '0.4', sell_price: '4.4' } });
        expect([a, b].map(market => detector.markets.get(market).digits)).toEqual(beforeWin);
        expect(session.runtime.risk.stake).toBe(2);
    } finally { session.stop(); }
});

it('waits for an execution-market gap to recover before acting on a new signal tick', async () => {
    const a = '1HZ75V', b = '1HZ50V';
    const listeners = new Set();
    const tick = (market, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `gap-${market}` },
        tick: { symbol: market, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let resolveGap;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(request => {
            if (request.ticks_history && request.start) return new Promise(resolve => { resolveGap = resolve; });
            if (request.ticks_history) return Promise.resolve({ history: { prices: Array.from({ length: 10 }, (_, n) => 100 + n / 100), times: Array.from({ length: 10 }, (_, n) => 90 + n) } });
            if (request.ticks) return Promise.resolve(tick(request.ticks, 100, 0));
            if (request.proposal_open_contract && request.subscribe) return Promise.resolve({ subscription: { id: 'contracts' } });
            if (request.buy) return Promise.resolve({ buy: { contract_id: 92, buy_price: request.price } });
            return Promise.resolve({});
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const strategy = createFrequencyGroupDiffersStrategy({ signalMarket: a, executionMarket: b, windowSize: 10 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [a, b] }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        emit(tick(b, 102, 2));
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(typeof resolveGap).toBe('function');
        emit(tick(a, 101, 1));
        expect(buys()).toHaveLength(0);
        resolveGap({ history: { prices: [100.01], times: [101] } });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(buys()).toHaveLength(0);
        emit(tick(a, 102, 2));
        expect(buys()).toHaveLength(1);
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: b, barrier: '7', contract_type: 'DIGITDIFF' });
        await new Promise(resolve => setTimeout(resolve, 0));
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 92, status: 'won', profit: '0.1', sell_price: '1.1' } });
    } finally { session.stop(); }
});

it('rejects gapped initial history and waits for a complete fresh window', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'gapped-frequency-ticks' },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: Array.from({ length: 10 }, (_, n) => 100 + n / 100), times: [89, 91, 92, 93, 94, 95, 96, 97, 98, 99] } };
            if (request.ticks) return tick(100, 0);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: 80, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const journal = jest.fn();
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol] }, strategy: makeRule(), journal, onStop: jest.fn() });
    try {
        await session.attach();
        await new Promise(resolve => setTimeout(resolve, 0));
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'initial_tick_history_unavailable' }));
        for (let digit = 1; digit <= 9; digit++) emit(tick(100 + digit, digit));
        expect(buys()).toHaveLength(0);
        emit(tick(110, 0));
        expect(buys()).toHaveLength(1);
        await new Promise(resolve => setTimeout(resolve, 0));
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 80, status: 'won', profit: '0.1', sell_price: '1.1' } });
    } finally { session.stop(); }
});

it('loads history, buys with configured duration and martingale, and continues updating while a contract is active', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'frequency-ticks' },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let contractId = 90;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: Array.from({ length: 10 }, (_, n) => 100 + n / 100), times: Array.from({ length: 10 }, (_, n) => 90 + n) } };
            if (request.ticks) return tick(100, 0);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: contractId++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const rule = makeRule(10, 3);
    const createDetector = rule.createDetector;
    let detector;
    rule.createDetector = () => { detector = createDetector(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: [symbol], takeProfit: 10, stopLoss: 10, martingale: 2 }, strategy: rule, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach();
        await new Promise(resolve => setTimeout(resolve, 0));
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(api.send).toHaveBeenCalledWith({ ticks_history: symbol, end: '99', count: 10, style: 'ticks' });
        expect(buys()).toHaveLength(0);
        emit(tick(101, 1));
        expect(buys()).toHaveLength(1);
        expect(buys()[0].parameters).toMatchObject({ barrier: '6', contract_type: 'DIGITDIFF', duration: 3, duration_unit: 't', amount: 2, underlying_symbol: symbol });
        await new Promise(resolve => setTimeout(resolve, 0));
        emit(tick(102, 2));
        emit(tick(103, 3));
        expect(buys()).toHaveLength(1);
        expect(marketState(detector).digits).toEqual([4, 5, 6, 7, 8, 9, 0, 1, 2, 3]);
        expect(marketState(detector).groupA).toEqual([0, 1, 2, 3, 4]);
        expect(marketState(detector).groupB).toEqual([5, 6, 7, 8, 9]);
        const before = [...marketState(detector).counts];
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'lost', profit: '-2', sell_price: '0' } });
        expect(marketState(detector).counts).toEqual(before);
        expect(buys()).toHaveLength(1);
        emit(tick(104, 4));
        expect(buys()).toHaveLength(2);
        expect(buys()[1].parameters).toMatchObject({ barrier: '9', contract_type: 'DIGITDIFF', duration: 3, amount: 4 });
        await new Promise(resolve => setTimeout(resolve, 0));
        const beforeWin = [...marketState(detector).counts];
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 91, status: 'won', profit: '0.4', sell_price: '4.4' } });
        expect(marketState(detector).counts).toEqual(beforeWin);
        expect(session.runtime.risk.stake).toBe(2);
    } finally { session.stop(); }
});
