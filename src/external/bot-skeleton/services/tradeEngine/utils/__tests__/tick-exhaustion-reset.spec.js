import { createTickExhaustionResetStrategy, validateResetContractsFor } from '../tick-exhaustion-reset';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';

const symbol = '1HZ75V';
const makeRule = options => createTickExhaustionResetStrategy({ symbol, ...options });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const feed = (rule, state, price, epoch, executable = true, available = true, receivedAt = 1000 + epoch) =>
    rule.evaluate(state, 0, {}, symbol, epoch, executable, available, receivedAt, 2, true, price);
const contract = (type, min = '2m', max = '1d', expiry_type = 'intraday') => ({ contract_type: type, min_contract_duration: min, max_contract_duration: max, expiry_type });

it.each([['down', [10, 9, 8, 7, 6, 5], 'RESETCALL'], ['up', [5, 6, 7, 8, 9, 10], 'RESETPUT']])(
    'buys the correct reset contract after five %s price movements', (_direction, prices, type) => {
        const rule = makeRule(), state = rule.createDetector();
        prices.slice(0, -1).forEach((price, i) => expect(feed(rule, state, price, i + 1)).toBeNull());
        expect(feed(rule, state, prices[5], 6)).toMatchObject({ contractType: type, duration: 2, durationUnit: 'm' });
    }
);

it('resets the count on a flat price or direction change and counts the new direction from one', () => {
    const rule = makeRule({ movements: 3 }), state = rule.createDetector();
    [10, 9, 8, 8, 7, 8, 9].forEach((price, i) => expect(feed(rule, state, price, i + 1)).toBeNull());
    expect(state).toMatchObject({ direction: 'up', consecutive: 2 });
    expect(feed(rule, state, 10, 8)).toMatchObject({ contractType: 'RESETPUT' });
    expect(feed(rule, state, 11, 8)).toBeNull();
});

it('continues analysis during contracts but requires a completely fresh pattern after settlement', () => {
    const rule = makeRule({ movements: 2 }), state = rule.createDetector();
    [10, 9, 8, 7].forEach((price, i) => expect(feed(rule, state, price, i + 1, true, false)).toBeNull());
    expect(state).toMatchObject({ direction: 'down', consecutive: 3 });
    const clock = jest.spyOn(Date, 'now').mockReturnValue(2000);
    try {
        rule.onSettlement(state);
        expect(feed(rule, state, 6, 5, true, true, 1999)).toBeNull();
        expect(feed(rule, state, 5, 6, true, true, 2001)).toBeNull();
        expect(feed(rule, state, 4, 7, true, true, 2002)).toBeNull();
        expect(feed(rule, state, 3, 8, true, true, 2003)).toMatchObject({ contractType: 'RESETCALL' });
    } finally { clock.mockRestore(); }
});

it.each([0, -1, 1.5, 1001, true, ''])('rejects invalid movement count %p', movements => {
    expect(() => makeRule({ movements })).toThrow('Consecutive movements');
});

it('validates both spot Reset contracts and the selected duration without treating ticks as seconds', () => {
    const response = { contracts_for: { available: [contract('RESETCALL', '90s', '3m'), contract('RESETPUT', '1m', '1h')] } };
    expect(() => validateResetContractsFor(response, 2, 'm')).not.toThrow();
    expect(() => validateResetContractsFor(response, 30, 's')).toThrow('RESETCALL');
    expect(() => validateResetContractsFor(response, 5, 't')).toThrow('RESETCALL');
    expect(() => validateResetContractsFor({ contracts_for: { available: [contract('RESETCALL')] } }, 2, 'm')).toThrow('RESETPUT');
    expect(() => validateResetContractsFor({ contracts_for: { available: [contract('RESETCALL'), { ...contract('RESETPUT'), start_type: 'forward' }] } }, 2, 'm')).toThrow('RESETPUT');
    expect(() => validateResetContractsFor({ contracts_for: { available: [contract('RESETCALL'), { ...contract('RESETPUT'), duration_choices: [60, 180] }] } }, 2, 'm')).toThrow('RESETPUT');
    expect(() => validateResetContractsFor({ contracts_for: { available: [null, contract('RESETCALL'), contract('RESETPUT')] } }, 2, 'm')).not.toThrow();
    expect(() => validateResetContractsFor({ error: { message: 'unavailable' } }, 2, 'm')).toThrow('unavailable');
    expect(() => validateResetContractsFor({}, 2, 'm')).toThrow('Unable to verify');
    const liveShape = { contracts_for: { available: [contract('RESETCALL', '20s', '2h'), contract('RESETPUT', '20s', '2h'),
        contract('RESETCALL', '5t', '10t', 'tick'), contract('RESETPUT', '5t', '10t', 'tick')] } };
    expect(() => validateResetContractsFor(liveShape, 2, 'm')).not.toThrow();
    expect(() => validateResetContractsFor(liveShape, 5, 't')).not.toThrow();
    expect(() => validateResetContractsFor(liveShape, 4, 't')).toThrow('RESETCALL');
});

it.each([['takeProfit', 'won', 1], ['stopLoss', 'lost', -2]])(
    'stops trading when %s is reached', async (limit, result, profit) => {
        const buy = jest.fn(async () => ({ buy: { contract_id: 1, buy_price: 2 } }));
        const runtime = createMirrorRuntime({ strategy: makeRule({ movements: 1 }),
            settings: { stake: 2, martingale: 2, [limit]: Math.abs(profit) }, buy, journal: jest.fn(), refreshContract: async () => ({}) });
        runtime.tick(0, 1, true, symbol, Date.now(), 2, 100);
        runtime.tick(0, 2, true, symbol, Date.now(), 2, 99);
        await flush();
        expect(buy).toHaveBeenCalledTimes(1);
        runtime.settle({ contract_id: 1, status: result, profit, sell_price: result === 'won' ? 3 : 0 });
        expect(runtime.isEnabled()).toBe(false);
        runtime.tick(0, 3, true, symbol, Date.now(), 2, 98);
        expect(buy).toHaveBeenCalledTimes(1);
    }
);

it('keeps the initial stake after a loss when martingale is disabled', async () => {
    const buy = jest.fn(async () => ({ buy: { contract_id: 1, buy_price: 2 } }));
    const runtime = createMirrorRuntime({ strategy: makeRule({ movements: 1 }), settings: { stake: 2, martingale: 1 },
        buy, journal: jest.fn(), refreshContract: async () => ({}) });
    try {
        runtime.tick(0, 1, true, symbol, Date.now(), 2, 100);
        runtime.tick(0, 2, true, symbol, Date.now(), 2, 99);
        await flush();
        runtime.settle({ contract_id: 1, status: 'lost', profit: -2, sell_price: 0 });
        expect(runtime.risk.stake).toBe(2);
    } finally { runtime.stop('Test finished'); }
});

it('passes actual prices through the live stream, avoids overlapping purchases and resets after settlement', async () => {
    let now = 100000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    const listeners = new Set();
    const tick = (epoch, price) => ({ msg_type: 'tick', subscription: { id: 'reset-ticks' },
        tick: { symbol, epoch, quote: price, pip_size: 2 } });
    let id = 50;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks) return tick(100, 100);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: id++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => { now += 10; listeners.forEach(fn => fn({ data })); };
    const strategy = makeRule();
    let detector;
    const original = strategy.createDetector;
    strategy.createDetector = () => { detector = original(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: [symbol], martingale: 2 }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach();
        await flush();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        for (let i = 1; i <= 5; i++) emit(tick(100 + i, 100 - i));
        expect(buys()).toHaveLength(1);
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: symbol, contract_type: 'RESETCALL', duration: 2, duration_unit: 'm', amount: 2 });
        expect(buys()[0].parameters).not.toHaveProperty('barrier');
        await flush();
        emit(tick(106, 94));
        emit(tick(107, 93));
        expect(detector).toMatchObject({ lastPrice: 93, direction: 'down', consecutive: 7 });
        expect(buys()).toHaveLength(1);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 50, status: 'lost', profit: '-2', sell_price: '0' } });
        expect(detector).toMatchObject({ lastPrice: null, consecutive: 0 });
        for (let i = 0; i <= 5; i++) emit(tick(108 + i, 93 + i));
        expect(buys()).toHaveLength(2);
        expect(buys()[1].parameters).toMatchObject({ contract_type: 'RESETPUT', duration: 2, duration_unit: 'm', amount: 4 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 51, status: 'won', profit: '1', sell_price: '5' } });
        expect(session.runtime.risk.stake).toBe(2);
    } finally { session.stop(); clock.mockRestore(); }
});
