import { createDualDigitMomentumStrategy } from '../dual-digit-momentum';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';

const symbol = '1HZ25V';
const make = settings => createDualDigitMomentumStrategy({ symbol, ...settings });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('requests the latest 100 ticks by default', () => {
    expect(make().initialHistoryTicks).toBe(100);
});

it('loads shorter history pages and accepts ordered Deriv ticks with irregular historical intervals', async () => {
    const listeners = new Set(), journal = jest.fn();
    const tick = { msg_type: 'tick', subscription: { id: 'paged' }, tick: { symbol, epoch: 100, quote: 100.08, pip_size: 2 } };
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history && request.end === '99') return { history: { times: [97, 98, 99], prices: [100.02, 100.03, 100.04] }, pip_size: 2 };
            if (request.ticks_history && request.end === '96') return { history: { times: [94, 96], prices: [100.00, 100.01] }, pip_size: 2 };
            if (request.ticks) return tick;
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: 100, buy_price: request.price } };
            return {};
        }) };
    const strategy = make({ windowSize: 5 }), create = strategy.createDetector; let detector;
    strategy.createDetector = () => { detector = create(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol] }, strategy, journal, onStop: jest.fn() });
    try {
        await session.attach(); await flush();
        expect(api.send).toHaveBeenCalledWith({ ticks_history: symbol, end: '99', count: 5, style: 'ticks' });
        expect(api.send).toHaveBeenCalledWith({ ticks_history: symbol, end: '96', count: 2, style: 'ticks' });
        expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'initial_history_ready', count: 5 }));
        expect(journal).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'initial_tick_history_unavailable' }));
        expect(detector.window.counts).toEqual([0, 1, 1, 1, 1, 0, 0, 0, 1, 0]);
        expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(0);
        listeners.forEach(fn => fn({ data: { msg_type: 'tick', subscription: { id: 'paged' }, tick: { symbol, epoch: 101, quote: 100.09, pip_size: 2 } } }));
        await flush();
        expect(api.send.mock.calls.map(([request]) => request).find(request => request.buy)?.parameters).toMatchObject({ contract_type: 'DIGITOVER', barrier: '2' });
        listeners.forEach(fn => fn({ data: { msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 100, status: 'won', profit: '0.2', sell_price: '1.2' } } }));
    } finally { session.stop(); }
});

it('retries an invalid initial history response without counting it or triggering a historical trade', async () => {
    const listeners = new Set(), journal = jest.fn(); let historyCalls = 0;
    const tick = { msg_type: 'tick', subscription: { id: 'retry' }, tick: { symbol, epoch: 100, quote: 100.08, pip_size: 2 } };
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) {
                historyCalls++;
                return historyCalls === 1 ? { history: { times: [97, 96], prices: [100.01, 100.02] } }
                    : { history: { times: [95, 96, 97, 98, 99], prices: [100.00, 100.01, 100.02, 100.03, 100.04] } };
            }
            if (request.ticks) return tick;
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: 101, buy_price: request.price } };
            return {};
        }) };
    const strategy = make({ windowSize: 5 }), create = strategy.createDetector; let detector;
    strategy.createDetector = () => { detector = create(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol] }, strategy, journal, onStop: jest.fn() });
    try {
        await session.attach(); await flush();
        expect(historyCalls).toBe(2);
        expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'initial_history_retry', attempt: 1 }));
        expect(detector.revision).toBe(6);
        expect(detector.window.counts).toEqual([0, 1, 1, 1, 1, 0, 0, 0, 1, 0]);
        expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(0);
        listeners.forEach(fn => fn({ data: { msg_type: 'tick', subscription: { id: 'retry' }, tick: { symbol, epoch: 101, quote: 100.09, pip_size: 2 } } }));
        await flush();
        expect(detector.revision).toBe(7);
        expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
        listeners.forEach(fn => fn({ data: { msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 101, status: 'won', profit: '0.2', sell_price: '1.2' } } }));
    } finally { session.stop(); }
});

it('analyzes ticks received during initialization in order and only trades the latest fresh tick', async () => {
    const listeners = new Set(); let resolveHistory;
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'buffered' },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(request => {
            if (request.ticks_history) return new Promise(resolve => { resolveHistory = resolve; });
            if (request.ticks) return Promise.resolve(tick(100, 8));
            if (request.proposal_open_contract && request.subscribe) return Promise.resolve({ subscription: { id: 'contracts' } });
            if (request.buy) return Promise.resolve({ buy: { contract_id: 102, buy_price: request.price } });
            return Promise.resolve({});
        }) };
    const strategy = make({ windowSize: 5 }), create = strategy.createDetector; let detector;
    strategy.createDetector = () => { detector = create(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol] }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        const attaching = session.attach();
        await flush();
        expect(resolveHistory).toEqual(expect.any(Function));
        listeners.forEach(fn => fn({ data: tick(101, 1) }));
        expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(0);
        resolveHistory({ history: { times: [95, 96, 97, 98, 99], prices: Array(5).fill(100.04) } });
        await attaching; await flush();
        expect(detector.revision).toBe(7);
        expect(detector.window.counts).toEqual([0, 1, 0, 0, 3, 0, 0, 0, 1, 0]);
        const buys = api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(buys).toHaveLength(1);
        expect(buys[0].parameters).toMatchObject({ contract_type: 'DIGITUNDER', barrier: '7' });
        listeners.forEach(fn => fn({ data: { msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 102, status: 'won', profit: '0.2', sell_price: '1.2' } } }));
    } finally { session.stop(); }
});

it('stops without trading when all historical initialization attempts fail', async () => {
    const listeners = new Set(), journal = jest.fn(); let historyCalls = 0;
    const tick = { msg_type: 'tick', subscription: { id: 'invalid' }, tick: { symbol, epoch: 100, quote: 100.08, pip_size: 2 } };
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) { historyCalls++; return { history: { times: [99, 98], prices: [100.01, 100.02] } }; }
            if (request.ticks) return tick;
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            return {};
        }) };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol] }, strategy: make({ windowSize: 5 }), journal, onStop: jest.fn() });
    try {
        await session.attach(); await flush();
        expect(historyCalls).toBe(3);
        expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'stream_error', reason: expect.stringContaining('Initial history unavailable') }));
        expect(session.runtime.isEnabled()).toBe(false);
        expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(0);
    } finally { session.stop(); }
});

it.each([1, 5, 12, 100])('matches independent previous and current rolling calculations for %s ticks', windowSize => {
    const rule = make({ windowSize });
    const state = rule.createDetector(), history = [], risk = rule.createRisk({ stake: 1 });
    let seed = 321, lastRise = null;
    for (let i = 0; i < 900; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10, executable = i % 7 !== 0, available = i % 5 !== 0;
        const signal = rule.evaluate(state, digit, risk, symbol, i + 1, executable, available);
        const before = history.slice();
        history.push(digit); if (history.length > windowSize) history.shift();
        if (history.length < windowSize) { expect(signal).toBeNull(); continue; }
        const hadPriorWindow = before.length === windowSize;
        const increased = hadPriorWindow && history.filter(x => x === digit).length > before.filter(x => x === digit).length;
        const confirmed = increased && lastRise !== null && lastRise !== digit;
        if (hadPriorWindow) lastRise = increased ? digit : null;
        const rows = Array.from({ length: 10 }, (_, value) => {
            const current = history.filter(x => x === value).length, previous = before.filter(x => x === value).length;
            const difference = before.length === windowSize ? current - previous : null;
            return { digit: value, previous: difference === null ? null : 100 * previous / windowSize,
                current: 100 * current / windowSize, momentum: difference === null ? null : 100 * difference / windowSize,
                eligible: (value <= 3 || value >= 6) && difference > 0 && confirmed && digit === value,
                direction: value <= 3 ? 'Under 7' : value >= 6 ? 'Over 2' : null };
        });
        expect(rule.statistics(risk, state).rows).toEqual(rows);
        if (executable && available && rows[digit].eligible) expect(signal).toMatchObject({ digit, contractType: digit >= 6 ? 'DIGITOVER' : 'DIGITUNDER', barrier: digit >= 6 ? 2 : 7, duration: 1 });
        else expect(signal).toBeNull();
    }
});

it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])('applies the correct trigger and barrier for digit %i', digit => {
    const rule = make({ windowSize: 10 });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    Array(10).fill(4).forEach((item, i) => rule.evaluate(state, item, risk, symbol, i + 1, false, true));
    expect(rule.evaluate(state, 5, risk, symbol, 11, true, true)).toBeNull();
    const signal = rule.evaluate(state, digit, risk, symbol, 12, true, true);
    if (digit === 4 || digit === 5) expect(signal).toBeNull();
    else expect(signal).toMatchObject({ contractType: digit >= 6 ? 'DIGITOVER' : 'DIGITUNDER', barrier: digit >= 6 ? 2 : 7 });
    const rows = rule.statistics(risk, state).rows;
    expect(rows[digit].eligible).toBe(digit !== 4 && digit !== 5);
});

it.each(['BOTH', 'OVER', 'UNDER'])('only signals enabled directions in %s mode while continuing analysis', mode => {
    for (const digit of [0, 1, 2, 3, 6, 7, 8, 9]) {
        const rule = make({ windowSize: 10, tradeDirection: mode });
        const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
        Array(10).fill(4).forEach((value, i) => rule.evaluate(state, value, risk, symbol, i + 1, false, true));
        expect(rule.evaluate(state, 5, risk, symbol, 11, true, true)).toBeNull();
        const signal = rule.evaluate(state, digit, risk, symbol, 12, true, true);
        const enabled = mode === 'BOTH' || (mode === 'OVER' ? digit >= 6 : digit <= 3);
        expect(Boolean(signal)).toBe(enabled);
        if (enabled) expect(signal).toMatchObject({ contractType: digit >= 6 ? 'DIGITOVER' : 'DIGITUNDER', barrier: digit >= 6 ? 2 : 7 });
        else expect(state.reason).toContain('disabled');
        const stats = rule.statistics(risk, state);
        expect(stats.tradeDirection).toBe(mode);
        expect(stats.rows[digit]).toMatchObject({ previous: 0, current: 10, momentum: 10, eligible: enabled });
    }
});

it.each(['', 'over', 'INVALID', null, true])('rejects an invalid trade direction %p', tradeDirection => {
    expect(() => make({ tradeDirection })).toThrow('Choose Both');
});

it('requires an actual increase and ignores duplicate or incomplete windows', () => {
    const rule = make({ windowSize: 10 });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    Array(10).fill(4).forEach((digit, i) => rule.evaluate(state, digit, risk, symbol, i + 1, false, true));
    expect(rule.evaluate(state, 5, risk, symbol, 11, true, true)).toBeNull();
    expect(rule.evaluate(state, 1, risk, symbol, 11, true, true)).toBeNull();
    expect(rule.evaluate(state, 1, risk, symbol, 12, true, true)).toMatchObject({ contractType: 'DIGITUNDER', barrier: 7, momentum: 10 });
    const flat = make({ windowSize: 4 });
    const other = flat.createDetector();
    [0, 1, 2, 3].forEach((digit, i) => expect(flat.evaluate(other, digit, risk, symbol, i + 1, true, true)).toBeNull());
    expect(flat.statistics(risk, other).rows.every(row => row.momentum === null && !row.eligible)).toBe(true);
    expect(flat.evaluate(other, 0, risk, symbol, 5, true, true)).toBeNull();
    expect(flat.statistics(risk, other).rows.every(row => row.momentum === 0 && !row.eligible)).toBe(true);
});

it('requires two different consecutive increases and clears the pattern when no percentage increases', () => {
    const rule = make({ windowSize: 4 }), state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    [4, 4, 4, 4].forEach((digit, i) => rule.evaluate(state, digit, risk, symbol, i + 1, false, true));
    expect(rule.evaluate(state, 5, risk, symbol, 5, true, true)).toBeNull();
    expect(rule.evaluate(state, 5, risk, symbol, 6, true, true)).toBeNull();
    expect(rule.evaluate(state, 7, risk, symbol, 7, true, true)).toMatchObject({ previousIncreasingDigit: 5, digit: 7, contractType: 'DIGITOVER', barrier: 2 });
    expect(rule.evaluate(state, 4, risk, symbol, 8, true, true)).toBeNull();
    expect(state.lastIncreasingDigit).toBeNull();
    expect(rule.evaluate(state, 8, risk, symbol, 9, true, true)).toBeNull();
    expect(rule.evaluate(state, 1, risk, symbol, 10, true, true)).toMatchObject({ previousIncreasingDigit: 8, digit: 1, contractType: 'DIGITUNDER', barrier: 7 });
});

it('reuses immutable dashboard rows until the next tick and preserves earlier snapshots', () => {
    const rule = make({ windowSize: 10 }), state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    Array(10).fill(4).forEach((digit, i) => rule.evaluate(state, digit, risk, symbol, i + 1, false, true));
    const first = rule.statistics(risk, state).rows, original = JSON.stringify(first);
    expect(rule.statistics(risk, state).rows).toBe(first);
    rule.evaluate(state, 7, risk, symbol, 11, true, false);
    const second = rule.statistics(risk, state).rows;
    expect(second).not.toBe(first);
    expect(JSON.stringify(first)).toBe(original);
    expect(second[7]).toMatchObject({ previous: 0, current: 10, momentum: 10, eligible: false });
    rule.reset(state);
    expect(rule.statistics(risk, state).rows).toEqual([]);
});

it('analyzes every tick in a busy burst without eagerly building progress statistics', () => {
    const rule = make({ windowSize: 100 });
    const statistics = jest.spyOn(rule, 'statistics'), create = rule.createDetector;
    let detector;
    rule.createDetector = () => { detector = create(); return detector; };
    const events = [], runtime = createMirrorRuntime({ strategy: rule, settings: { stake: 1 },
        buy: jest.fn(), refreshContract: jest.fn(), journal: event => events.push(event) });
    runtime.pauseExecution();
    for (let i = 0; i < 100; i++) runtime.tick(i % 10, i + 1, false, symbol);
    const history = Array.from({ length: 100 }, (_, i) => i % 10);
    for (let i = 0; i < 1000; i++) {
        const digit = (i * 7 + 3) % 10;
        history.shift(); history.push(digit);
        runtime.tick(digit, i + 101, true, symbol, Date.now());
    }
    expect(statistics).not.toHaveBeenCalled();
    expect(events.filter(event => event.type === 'matrix_progress')).toHaveLength(1000);
    const snapshot = events[events.length - 1].statistics;
    expect(statistics).toHaveBeenCalledTimes(1);
    expect(snapshot.rows.map(row => row.current)).toEqual(Array.from({ length: 10 }, (_, digit) => history.filter(value => value === digit).length));
    expect(detector.reason).toBe('Purchase or contract already active');
    runtime.stop('test complete');
});

it.each([{ windowSize: 0 }, { windowSize: 1001 }, { windowSize: 1.5 }, { windowSize: true }, { windowSize: '' }, { duration: 0 }])('rejects invalid settings %p', settings => {
    expect(() => make(settings)).toThrow();
});

it.each([['lost', -1, 0, 1, 0], ['won', 0.5, 0.5, 0, 1.5]])('stops on the configured limit after %s', async (result, profit, takeProfit, stopLoss, sellPrice) => {
    const rule = make({ windowSize: 10 });
    const runtime = createMirrorRuntime({ strategy: rule, settings: { stake: 1, takeProfit, stopLoss, martingale: 2 },
        buy: jest.fn().mockResolvedValue({ buy: { contract_id: 55, buy_price: 1 } }),
        refreshContract: () => new Promise(() => {}), journal: jest.fn() });
    Array(10).fill(4).forEach((digit, i) => runtime.tick(digit, i + 1, false, symbol));
    runtime.tick(8, 11, true, symbol); runtime.tick(9, 12, true, symbol); await flush();
    runtime.settle({ contract_id: 55, status: result, profit: String(profit), sell_price: String(sellPrice) });
    expect(runtime.risk.totalProfit).toBe(profit); expect(runtime.isEnabled()).toBe(false);
});

it.each([['OVER', 1, 8, 'DIGITOVER', '2'], ['UNDER', 8, 1, 'DIGITUNDER', '7']])('buys only the selected %s side through settlement', async (mode, disabled, enabled, type, barrier) => {
    const listeners = new Set(), tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'mode-ticks' },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const history = Array(20).fill(4); let id = 80;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: history.map(d => 100 + d / 100), times: history.map((_, i) => 80 + i) } };
            if (request.ticks) return tick(100, disabled);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: id++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const strategy = make({ windowSize: 20, tradeDirection: mode });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol], martingale: 2 }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach(); await flush();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(buys()).toHaveLength(0);
        emit(tick(101, enabled)); await flush();
        expect(buys()[0].parameters).toMatchObject({ contract_type: type, barrier, amount: 1 });
        emit(tick(102, enabled)); expect(buys()).toHaveLength(1);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 80, status: 'lost', profit: '-1', sell_price: '0' } });
        emit(tick(103, disabled)); expect(buys()).toHaveLength(1);
        emit(tick(104, enabled));
        expect(buys()[1].parameters).toMatchObject({ contract_type: type, barrier, amount: 2 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 81, status: 'won', profit: '0.2', sell_price: '2.2' } });
    } finally { session.stop(); }
});

it('loads history, trades both directions, updates while busy and preserves windows across settlement', async () => {
    const listeners = new Set(), tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' }, tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const history = [...Array(16).fill(0), ...Array(4).fill(7)]; let id = 90;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: history.map(d => 100 + d / 100), times: history.map((_, i) => 80 + i) } };
            if (request.ticks) return tick(100, 7);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: id++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const strategy = make({ windowSize: 20, duration: 3 });
    const create = strategy.createDetector; let detector;
    strategy.createDetector = () => { detector = create(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: [symbol], martingale: 2, takeProfit: 10, stopLoss: 10 }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach(); await flush();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(api.send).toHaveBeenCalledWith({ ticks_history: symbol, end: '99', count: 20, style: 'ticks' });
        expect(buys()).toHaveLength(0);
        emit(tick(101, 8)); await flush();
        expect(buys()).toHaveLength(1);
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: symbol, barrier: '2', contract_type: 'DIGITOVER', duration: 3, amount: 2 });
        const head = detector.window.head;
        emit(tick(102, 7)); emit(tick(103, 8));
        expect(detector.window.head).toBe((head + 2) % 20); expect(buys()).toHaveLength(1);
        const snapshot = JSON.stringify({ digits: detector.window.digits, head: detector.window.head, counts: detector.window.counts });
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'lost', profit: '-2', sell_price: '0' } });
        expect(JSON.stringify({ digits: detector.window.digits, head: detector.window.head, counts: detector.window.counts })).toBe(snapshot);
        expect(buys()).toHaveLength(1);
        emit(tick(104, 1));
        expect(buys()[1].parameters).toMatchObject({ barrier: '7', contract_type: 'DIGITUNDER', amount: 4 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 91, status: 'won', profit: '0.4', sell_price: '4.4' } });
        expect(session.runtime.risk.stake).toBe(2);
        expect(buys()).toHaveLength(2);
        emit(tick(105, 8));
        expect(buys()[2].parameters).toMatchObject({ barrier: '2', contract_type: 'DIGITOVER', amount: 2 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 92, status: 'won', profit: '0.2', sell_price: '2.2' } });
    } finally { session.stop(); }
});
