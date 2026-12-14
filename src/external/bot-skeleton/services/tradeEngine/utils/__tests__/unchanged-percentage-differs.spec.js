import { createUnchangedPercentageDiffersStrategy } from '../unchanged-percentage-differs';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';

const symbol = '1HZ25V';
const make = settings => createUnchangedPercentageDiffersStrategy({ symbol, ...settings });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('requests 100 historical ticks by default and waits for a full previous window', () => {
    const rule = make(), state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    expect(rule.initialHistoryTicks).toBe(100);
    Array(100).fill(7).forEach((digit, i) => expect(rule.evaluate(state, digit, risk, symbol, i + 1, true, true)).toBeNull());
    expect(rule.evaluate(state, 7, risk, symbol, 101, true, true)).toMatchObject({ contractType: 'DIGITDIFF', barrier: 7, duration: 1 });
});

it.each([1, 2, 7, 100, 1000])('matches exact independent counts on each chronological tick for a %i-tick window', size => {
    const rule = make({ windowSize: size }), state = rule.createDetector(), risk = rule.createRisk({ stake: 1 }), window = [];
    let seed = 654321;
    for (let i = 0; i < 1200; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10, executable = i % 7 !== 0, available = i % 5 !== 0;
        const complete = window.length === size, before = window.filter(x => x === digit).length, outgoing = complete ? window.shift() : null;
        window.push(digit);
        const after = window.filter(x => x === digit).length;
        const signal = rule.evaluate(state, digit, risk, symbol, i + 1, executable, available);
        expect(state.window.counts).toEqual(Array.from({ length: 10 }, (_, value) => window.filter(x => x === value).length));
        if (complete) {
            expect(rule.statistics(risk, state)).toMatchObject({ incoming: digit, outgoing, previous: 100 * before / size, current: 100 * after / size });
        }
        if (complete && executable && available && before === after) expect(signal).toMatchObject({ contractType: 'DIGITDIFF', barrier: digit, duration: 1 });
        else expect(signal).toBeNull();
    }
});

it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])('trades Differs %i when its exact count is unchanged', digit => {
    const rule = make({ windowSize: 3, duration: 2 }), state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    [digit, (digit + 1) % 10, (digit + 2) % 10].forEach((value, i) => rule.evaluate(state, value, risk, symbol, i + 1, false, true));
    expect(rule.evaluate(state, digit, risk, symbol, 4, true, true)).toMatchObject({ contractType: 'DIGITDIFF', barrier: digit, duration: 2, outgoing: digit });
    expect(rule.statistics(risk, state)).toMatchObject({ incoming: digit, outgoing: digit, previous: 100 / 3, current: 100 / 3 });
});

it('skips increased frequencies, duplicate epochs, historical signals and a busy contract', () => {
    const rule = make({ windowSize: 3 }), state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    [1, 2, 3].forEach((digit, i) => rule.evaluate(state, digit, risk, symbol, i + 1, false, true));
    expect(rule.evaluate(state, 7, risk, symbol, 4, true, true)).toBeNull();
    expect(state.status).toContain('increased');
    expect(rule.evaluate(state, 2, risk, symbol, 4, true, true)).toBeNull();
    expect(rule.evaluate(state, 2, risk, symbol, 5, false, true)).toBeNull();
    expect(rule.evaluate(state, 3, risk, symbol, 6, true, false)).toBeNull();
    expect(rule.statistics(risk, state)).toMatchObject({ incoming: 3, outgoing: 3, previous: 100 / 3, current: 100 / 3 });
    expect(state.status).toContain('already active');
});

it('analyzes every tick in a burst while coalescing dashboard progress', () => {
    jest.useFakeTimers();
    try {
        const rule = make({ windowSize: 100 }), create = rule.createDetector, events = [], history = [];
        let detector;
        rule.createDetector = () => { detector = create(); return detector; };
        const runtime = createMirrorRuntime({ strategy: rule, settings: { stake: 1 }, buy: jest.fn(), refreshContract: jest.fn(), journal: event => events.push(event) });
        runtime.pauseExecution();
        for (let i = 0; i < 100; i++) { const digit = i % 10; history.push(digit); runtime.tick(digit, i + 1, false, symbol); }
        for (let i = 0; i < 1000; i++) {
            const digit = (i * 7 + 3) % 10;
            history.shift(); history.push(digit);
            runtime.tick(digit, i + 101, true, symbol, Date.now());
        }
        expect(detector.window.counts).toEqual(Array.from({ length: 10 }, (_, digit) => history.filter(value => value === digit).length));
        expect(events.filter(event => event.type === 'matrix_progress')).toHaveLength(0);
        expect(jest.getTimerCount()).toBe(1);
        jest.runOnlyPendingTimers();
        const progress = events.filter(event => event.type === 'matrix_progress');
        expect(progress).toHaveLength(1);
        expect(progress[0].statistics).toMatchObject({ incoming: history[99], outgoing: history[99], status: 'Purchase or contract already active' });
        runtime.stop('test complete');
    } finally { jest.useRealTimers(); }
});

it('does not delay a qualifying buy or deliver pending progress after stopping', () => {
    jest.useFakeTimers();
    try {
        const buy = jest.fn(() => new Promise(() => {})), events = [];
        const runtime = createMirrorRuntime({ strategy: make({ windowSize: 3 }), settings: { stake: 1 },
            buy, refreshContract: () => new Promise(() => {}), journal: event => events.push(event) });
        [7, 2, 3].forEach((digit, i) => runtime.tick(digit, i + 1, false, symbol));
        runtime.tick(7, 4, true, symbol, Date.now());
        expect(buy).toHaveBeenCalledTimes(1);
        expect(buy).toHaveBeenCalledWith(expect.objectContaining({ contractType: 'DIGITDIFF', barrier: 7 }));
        runtime.stop('test complete');
        jest.runOnlyPendingTimers();
        expect(events.filter(event => event.type === 'matrix_progress')).toHaveLength(0);
    } finally { jest.useRealTimers(); }
});

it.each([{ windowSize: 0 }, { windowSize: 1001 }, { windowSize: true }, { windowSize: '' }, { windowSize: 1.5 }, { duration: 0 }, { symbol: '' }])('rejects invalid settings %p', settings => {
    expect(() => make(settings)).toThrow();
});

it.each([['lost', -1, 0, 1, 0], ['won', 0.5, 0.5, 0, 1.5]])('stops on the configured limit after %s', async (result, profit, takeProfit, stopLoss, sellPrice) => {
    const rule = make({ windowSize: 3 });
    const runtime = createMirrorRuntime({ strategy: rule, settings: { stake: 1, takeProfit, stopLoss, martingale: 2 },
        buy: jest.fn().mockResolvedValue({ buy: { contract_id: 55, buy_price: 1 } }), refreshContract: () => new Promise(() => {}), journal: jest.fn() });
    [7, 2, 3].forEach((digit, i) => runtime.tick(digit, i + 1, false, symbol));
    runtime.tick(7, 4, true, symbol); await flush();
    runtime.settle({ contract_id: 55, status: result, profit: String(profit), sell_price: String(sellPrice) });
    expect(runtime.risk.totalProfit).toBe(profit); expect(runtime.isEnabled()).toBe(false);
});

it('loads history in pages, buys the live digit, updates while busy, and preserves the window through settlements', async () => {
    const listeners = new Set(), tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'unchanged-ticks' },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let id = 90;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history && request.end === '99') return { history: { prices: [100.02, 100.03, 100.04], times: [97, 98, 99] } };
            if (request.ticks_history && request.end === '96') return { history: { prices: [100.04, 100.01], times: [95, 96] } };
            if (request.ticks) return tick(100, 4);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: id++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const strategy = make({ windowSize: 5, duration: 3 }), create = strategy.createDetector; let detector;
    strategy.createDetector = () => { detector = create(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: [symbol], martingale: 2, takeProfit: 10, stopLoss: 10 }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach(); await flush();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(api.send).toHaveBeenCalledWith({ ticks_history: symbol, end: '99', count: 5, style: 'ticks' });
        expect(api.send).toHaveBeenCalledWith({ ticks_history: symbol, end: '96', count: 2, style: 'ticks' });
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: symbol, contract_type: 'DIGITDIFF', barrier: '4', duration: 3, amount: 2 });
        const head = detector.window.head;
        emit(tick(101, 1)); emit(tick(102, 2));
        expect(detector.window.head).toBe((head + 2) % 5); expect(buys()).toHaveLength(1);
        expect(strategy.statistics(session.runtime.risk, detector)).toMatchObject({ incoming: 2, outgoing: 2, previous: 20, current: 20 });
        const snapshot = JSON.stringify({ digits: detector.window.digits, head: detector.window.head, counts: detector.window.counts });
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'lost', profit: '-2', sell_price: '0' } });
        expect(JSON.stringify({ digits: detector.window.digits, head: detector.window.head, counts: detector.window.counts })).toBe(snapshot);
        expect(buys()).toHaveLength(1);
        emit(tick(103, 3));
        expect(buys()[1].parameters).toMatchObject({ contract_type: 'DIGITDIFF', barrier: '3', amount: 4 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 91, status: 'won', profit: '0.4', sell_price: '4.4' } });
        expect(session.runtime.risk.stake).toBe(2); expect(buys()).toHaveLength(2);
        emit(tick(104, 4));
        expect(buys()[2].parameters).toMatchObject({ contract_type: 'DIGITDIFF', barrier: '4', amount: 2 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 92, status: 'won', profit: '0.2', sell_price: '2.2' } });
    } finally { session.stop(); }
});
