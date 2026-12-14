import { createDominantDigitMomentumStrategy } from '../dominant-digit-momentum';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';

const symbol = '1HZ25V';
const make = settings => createDominantDigitMomentumStrategy({ symbol, ...settings });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it.each([[100, 20], [12, 3], [10, 10], [5, 1]])('matches independent rolling frequencies and entry decisions for %s/%s', (longWindow, shortWindow) => {
    const rule = make({ longWindow, shortWindow, triggerCount: 2, minimumOver: 60, minimumMomentum: 3 });
    const state = rule.createDetector(), history = [];
    let seed = 123;
    for (let i = 0; i < 1300; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10, executable = i % 7 !== 0, available = i % 5 !== 0;
        const signal = rule.evaluate(state, digit, {}, symbol, i + 1, executable, available);
        history.push(digit); if (history.length > longWindow) history.shift();
        if (history.length < longWindow) { expect(signal).toBeNull(); continue; }
        const short = history.slice(-shortWindow);
        const rows = Array.from({ length: 7 }, (_, j) => {
            const value = j + 3, l = history.filter(x => x === value).length, s = short.filter(x => x === value).length;
            return { digit: value, long: 100 * l / longWindow, short: 100 * s / shortWindow,
                numerator: s * longWindow - l * shortWindow, momentum: 100 * (s * longWindow - l * shortWindow) / (shortWindow * longWindow) };
        });
        const selected = rows.filter(x => x.momentum > 0 && x.momentum >= 3).sort((a, b) => b.numerator - a.numerator || a.digit - b.digit).slice(0, 2).map(x => x.digit);
        const over = 100 * short.filter(x => x >= 3).length / shortWindow;
        expect(state.rows).toEqual(rows);
        expect(state.selected).toEqual(selected);
        expect(state.overPercent).toBe(over);
        if (executable && available && over >= 60 && selected.includes(digit)) expect(signal).toMatchObject({ contractType: 'DIGITOVER', barrier: 2, duration: 1, digit });
        else expect(signal).toBeNull();
    }
});

it('requires positive momentum, resolves ties by digit, uses the incoming tick and avoids duplicate or unavailable entries', () => {
    const rule = make({ longWindow: 10, shortWindow: 4, minimumOver: 75 });
    const state = rule.createDetector();
    [0, 0, 0, 0, 0, 0, 3, 3, 4, 4].forEach((digit, i) => rule.evaluate(state, digit, {}, symbol, i + 1, false, true));
    expect(state.selected).toEqual([3, 4]);
    expect(rule.evaluate(state, 3, {}, symbol, 11, true, true)).toMatchObject({ digit: 3, barrier: 2 });
    expect(rule.evaluate(state, 3, {}, symbol, 11, true, true)).toBeNull();
    expect(rule.evaluate(state, 3, {}, symbol, 12, true, false)).toBeNull();
    expect(state.reason).toBe('Purchase or contract already active');
    const flat = make({ longWindow: 4, shortWindow: 4, minimumOver: 0 });
    const s = flat.createDetector();
    [3, 4, 5, 6].forEach((digit, i) => flat.evaluate(s, digit, {}, symbol, i + 1, true, true));
    expect(s.selected).toEqual([]);
});

it('applies the momentum threshold inclusively and requires the short-term percentage threshold', () => {
    const rule = make({ longWindow: 10, shortWindow: 4, minimumOver: 100, minimumMomentum: 30 });
    const state = rule.createDetector();
    [0, 0, 0, 0, 0, 0, 3, 3, 4, 4].forEach((digit, i) => rule.evaluate(state, digit, {}, symbol, i + 1, false, true));
    expect(state.rows[0].momentum).toBe(30);
    expect(state.selected).toEqual([3, 4]);
    expect(rule.evaluate(state, 0, {}, symbol, 11, true, true)).toBeNull();
    expect(state.reason).toBe('Short-term Over 2 percentage below minimum');
});

it('trades at exactly the default 70% threshold while honoring a higher configured threshold', () => {
    const digits = [...Array(10).fill(0), 4, 4, 4, 4, 5, 5, 5, 0, 0, 0];
    for (const [minimumOver, shouldTrade] of [[undefined, true], [71, false]]) {
        const rule = make({ longWindow: 20, shortWindow: 10, minimumOver });
        const state = rule.createDetector();
        digits.forEach((digit, i) => rule.evaluate(state, digit, {}, symbol, i + 1, false, true));
        const signal = rule.evaluate(state, 4, {}, symbol, 21, true, true);
        expect(state.overPercent).toBe(70);
        expect(state.selected).toContain(4);
        expect(Boolean(signal)).toBe(shouldTrade);
    }
});

it.each([{ longWindow: 0 }, { longWindow: 1001 }, { longWindow: 5, shortWindow: 6 }, { shortWindow: 0 },
    { triggerCount: 8 }, { minimumOver: 101 }, { minimumMomentum: -1 }, { duration: 0 }, { triggerCount: true }])('rejects invalid settings %p', settings => {
    expect(() => make(settings)).toThrow();
});

it.each([['lost', -1, 0, 1, 0], ['won', 0.5, 0.5, 0, 1.5]])('stops on configured risk limit after a %s settlement', async (result, profit, takeProfit, stopLoss, sellPrice) => {
    const rule = make({ longWindow: 10, shortWindow: 4 });
    const runtime = createMirrorRuntime({ strategy: rule, settings: { stake: 1, takeProfit, stopLoss, martingale: 2 },
        buy: jest.fn().mockResolvedValue({ buy: { contract_id: 55, buy_price: 1 } }),
        refreshContract: () => new Promise(() => {}), journal: jest.fn() });
    [0, 0, 0, 0, 0, 0, 3, 3, 4, 4].forEach((digit, i) => runtime.tick(digit, i + 1, false, symbol));
    runtime.tick(3, 11, true, symbol);
    await flush();
    runtime.settle({ contract_id: 55, status: result, profit: String(profit), sell_price: String(sellPrice) });
    expect(runtime.risk.totalProfit).toBe(profit);
    expect(runtime.isEnabled()).toBe(false);
});

it('loads history, buys Over 2, updates while busy, and waits for a new tick after settlement', async () => {
    const listeners = new Set(), tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' }, tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const history = [...Array(16).fill(0), ...Array(4).fill(4)];
    let id = 90;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: history.map(d => 100 + d / 100), times: history.map((_, i) => 80 + i) } };
            if (request.ticks) return tick(100, 4);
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
        emit(tick(101, 4)); emit(tick(102, 4));
        expect(detector.head).toBe((head + 2) % 20); expect(buys()).toHaveLength(1);
        const snapshot = JSON.stringify({ digits: detector.digits, head: detector.head, longCounts: detector.longCounts, shortCounts: detector.shortCounts });
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'lost', profit: '-2', sell_price: '0' } });
        expect(JSON.stringify({ digits: detector.digits, head: detector.head, longCounts: detector.longCounts, shortCounts: detector.shortCounts })).toBe(snapshot);
        expect(detector.reason).toContain('next fresh tick'); expect(buys()).toHaveLength(1);
        emit(tick(103, 4));
        expect(buys()[1].parameters).toMatchObject({ barrier: '2', amount: 4 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 91, status: 'won', profit: '0.4', sell_price: '4.4' } });
        expect(session.runtime.risk.stake).toBe(2);
    } finally { session.stop(); }
});
