import { createDualDigitMomentumStrategy } from '../dual-digit-momentum';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';

const symbol = '1HZ25V';
const make = settings => createDualDigitMomentumStrategy({ symbol, ...settings });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it.each([[100, 20], [12, 3], [10, 10], [5, 1]])('matches independent rolling calculations for %s/%s windows', (longWindow, shortWindow) => {
    const rule = make({ longWindow, shortWindow, minimumMomentum: 3 });
    const state = rule.createDetector(), history = [], risk = rule.createRisk({ stake: 1 });
    let seed = 321;
    for (let i = 0; i < 900; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10, executable = i % 7 !== 0, available = i % 5 !== 0;
        const signal = rule.evaluate(state, digit, risk, symbol, i + 1, executable, available);
        history.push(digit); if (history.length > longWindow) history.shift();
        if (history.length < longWindow) { expect(signal).toBeNull(); continue; }
        const short = history.slice(-shortWindow);
        const rows = Array.from({ length: 10 }, (_, value) => {
            const l = history.filter(x => x === value).length, s = short.filter(x => x === value).length;
            const numerator = s * longWindow - l * shortWindow, momentum = 100 * numerator / (longWindow * shortWindow);
            return { digit: value, long: 100 * l / longWindow, short: 100 * s / shortWindow, momentum,
                eligible: (value <= 3 || value >= 6) && numerator > 0 && momentum >= 3,
                direction: value <= 3 ? 'Under 7' : value >= 6 ? 'Over 2' : null };
        });
        expect(rule.statistics(risk, state).rows).toEqual(rows);
        if (executable && available && rows[digit].eligible) expect(signal).toMatchObject({ digit, contractType: digit >= 6 ? 'DIGITOVER' : 'DIGITUNDER', barrier: digit >= 6 ? 2 : 7, duration: 1 });
        else expect(signal).toBeNull();
    }
});

it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])('applies the correct trigger and barrier for digit %i', digit => {
    const rule = make({ longWindow: 10, shortWindow: 4 });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    Array(10).fill(4).forEach((item, i) => rule.evaluate(state, item, risk, symbol, i + 1, false, true));
    const signal = rule.evaluate(state, digit, risk, symbol, 11, true, true);
    if (digit === 4 || digit === 5) expect(signal).toBeNull();
    else expect(signal).toMatchObject({ contractType: digit >= 6 ? 'DIGITOVER' : 'DIGITUNDER', barrier: digit >= 6 ? 2 : 7 });
    const rows = rule.statistics(risk, state).rows;
    expect(rows[digit].eligible).toBe(digit !== 4 && digit !== 5);
});

it.each(['BOTH', 'OVER', 'UNDER'])('only signals enabled directions in %s mode while continuing analysis', mode => {
    for (const digit of [0, 1, 2, 3, 6, 7, 8, 9]) {
        const rule = make({ longWindow: 10, shortWindow: 4, tradeDirection: mode });
        const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
        Array(10).fill(4).forEach((value, i) => rule.evaluate(state, value, risk, symbol, i + 1, false, true));
        const signal = rule.evaluate(state, digit, risk, symbol, 11, true, true);
        const enabled = mode === 'BOTH' || (mode === 'OVER' ? digit >= 6 : digit <= 3);
        expect(Boolean(signal)).toBe(enabled);
        if (enabled) expect(signal).toMatchObject({ contractType: digit >= 6 ? 'DIGITOVER' : 'DIGITUNDER', barrier: digit >= 6 ? 2 : 7 });
        else expect(state.reason).toContain('disabled');
        const stats = rule.statistics(risk, state);
        expect(stats.tradeDirection).toBe(mode);
        expect(stats.rows[digit]).toMatchObject({ long: 10, short: 25, momentum: 15, eligible: enabled });
    }
});

it.each(['', 'over', 'INVALID', null, true])('rejects an invalid trade direction %p', tradeDirection => {
    expect(() => make({ tradeDirection })).toThrow('Choose Both');
});

it('requires positive momentum and applies a configured minimum inclusively', () => {
    const rule = make({ longWindow: 10, shortWindow: 4, minimumMomentum: 15 });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    Array(10).fill(4).forEach((digit, i) => rule.evaluate(state, digit, risk, symbol, i + 1, false, true));
    expect(rule.evaluate(state, 1, risk, symbol, 11, true, true)).toMatchObject({ contractType: 'DIGITUNDER', barrier: 7, momentum: 15 });
    expect(rule.evaluate(state, 1, risk, symbol, 11, true, true)).toBeNull();
    const flat = make({ longWindow: 4, shortWindow: 4 });
    const other = flat.createDetector();
    [0, 1, 2, 3].forEach((digit, i) => expect(flat.evaluate(other, digit, risk, symbol, i + 1, true, true)).toBeNull());
    expect(flat.statistics(risk, other).rows.every(row => !row.eligible)).toBe(true);
});

it('reuses immutable dashboard rows until the next tick and preserves earlier snapshots', () => {
    const rule = make({ longWindow: 10, shortWindow: 4 }), state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    Array(10).fill(4).forEach((digit, i) => rule.evaluate(state, digit, risk, symbol, i + 1, false, true));
    const first = rule.statistics(risk, state).rows, original = JSON.stringify(first);
    expect(rule.statistics(risk, state).rows).toBe(first);
    rule.evaluate(state, 7, risk, symbol, 11, true, false);
    const second = rule.statistics(risk, state).rows;
    expect(second).not.toBe(first);
    expect(JSON.stringify(first)).toBe(original);
    expect(second[7]).toMatchObject({ long: 10, short: 25, momentum: 15, eligible: true });
    rule.reset(state);
    expect(rule.statistics(risk, state).rows).toEqual([]);
});

it('analyzes every tick in a busy burst without eagerly building progress statistics', () => {
    const rule = make({ longWindow: 100, shortWindow: 20 });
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
    expect(snapshot.rows.map(row => row.long)).toEqual(Array.from({ length: 10 }, (_, digit) => history.filter(value => value === digit).length));
    expect(snapshot.rows.map(row => row.short)).toEqual(Array.from({ length: 10 }, (_, digit) => 5 * history.slice(-20).filter(value => value === digit).length));
    expect(detector.reason).toBe('Purchase or contract already active');
    runtime.stop('test complete');
});

it.each([{ longWindow: 0 }, { longWindow: 1001 }, { longWindow: 5, shortWindow: 6 }, { shortWindow: 0 },
    { minimumMomentum: -1 }, { minimumMomentum: true }, { duration: 0 }])('rejects invalid settings %p', settings => {
    expect(() => make(settings)).toThrow();
});

it.each([['lost', -1, 0, 1, 0], ['won', 0.5, 0.5, 0, 1.5]])('stops on the configured limit after %s', async (result, profit, takeProfit, stopLoss, sellPrice) => {
    const rule = make({ longWindow: 10, shortWindow: 4 });
    const runtime = createMirrorRuntime({ strategy: rule, settings: { stake: 1, takeProfit, stopLoss, martingale: 2 },
        buy: jest.fn().mockResolvedValue({ buy: { contract_id: 55, buy_price: 1 } }),
        refreshContract: () => new Promise(() => {}), journal: jest.fn() });
    Array(10).fill(4).forEach((digit, i) => runtime.tick(digit, i + 1, false, symbol));
    runtime.tick(8, 11, true, symbol); await flush();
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
    const strategy = make({ longWindow: 20, shortWindow: 4, tradeDirection: mode });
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
    const strategy = make({ longWindow: 20, shortWindow: 4, duration: 3 });
    const create = strategy.createDetector; let detector;
    strategy.createDetector = () => { detector = create(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: [symbol], martingale: 2, takeProfit: 10, stopLoss: 10 }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach(); await flush();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(api.send).toHaveBeenCalledWith({ ticks_history: symbol, end: '99', count: 20, style: 'ticks' });
        expect(buys()).toHaveLength(1);
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: symbol, barrier: '2', contract_type: 'DIGITOVER', duration: 3, amount: 2 });
        const head = detector.head;
        emit(tick(101, 7)); emit(tick(102, 7));
        expect(detector.head).toBe((head + 2) % 20); expect(buys()).toHaveLength(1);
        const snapshot = JSON.stringify({ digits: detector.digits, head: detector.head, longCounts: detector.longCounts, shortCounts: detector.shortCounts });
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'lost', profit: '-2', sell_price: '0' } });
        expect(JSON.stringify({ digits: detector.digits, head: detector.head, longCounts: detector.longCounts, shortCounts: detector.shortCounts })).toBe(snapshot);
        expect(buys()).toHaveLength(1);
        emit(tick(103, 1));
        expect(buys()[1].parameters).toMatchObject({ barrier: '7', contract_type: 'DIGITUNDER', amount: 4 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 91, status: 'won', profit: '0.4', sell_price: '4.4' } });
        expect(session.runtime.risk.stake).toBe(2);
        expect(buys()).toHaveLength(2);
        emit(tick(104, 8));
        expect(buys()[2].parameters).toMatchObject({ barrier: '2', contract_type: 'DIGITOVER', amount: 2 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 92, status: 'won', profit: '0.2', sell_price: '2.2' } });
    } finally { session.stop(); }
});
