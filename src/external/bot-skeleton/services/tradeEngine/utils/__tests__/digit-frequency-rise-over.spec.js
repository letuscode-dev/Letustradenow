import { createDigitFrequencyRiseOverStrategy } from '../digit-frequency-rise-over';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';

const symbol = '1HZ25V';
const makeRule = options => createDigitFrequencyRiseOverStrategy({ symbol, ...options });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('compares the last two digits using the window after the incoming tick', () => {
    const rule = makeRule({ windowSize: 5 });
    const state = rule.createDetector();
    [3, 2, 2, 0, 3].forEach((digit, i) => expect(rule.evaluate(state, digit, {}, symbol, i + 1, false, true)).toBeNull());
    expect(rule.evaluate(state, 2, {}, symbol, 6, true, true)).toMatchObject({
        previousDigit: 3, currentDigit: 2, previousPercent: 20, currentPercent: 60,
        barrier: 2, contractType: 'DIGITOVER', duration: 1,
    });
    expect(rule.evaluate(state, 2, {}, symbol, 7, true, true)).toBeNull();
    expect(rule.evaluate(state, 2, {}, symbol, 7, true, true)).toBeNull();
    expect(rule.formatJournal({ type: 'purchase', barrier: 2 }, 'USD').message).toContain('Digit Over barrier: 2');
});

it.each([2, 5, 100, 1000])('matches independent rolling counts and entry decisions for a %i-tick window', size => {
    const rule = makeRule({ windowSize: size, duration: 3 });
    const state = rule.createDetector();
    const rolling = [];
    let previous = null;
    let seed = 98765;
    for (let i = 1; i <= 1400; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10;
        const executable = i % 3 !== 0, available = i % 5 !== 0;
        const recovery = i % 2 === 0;
        const result = rule.evaluate(state, digit, { recovery }, symbol, i, executable, available);
        rolling.push(digit);
        if (rolling.length > size) rolling.shift();
        const counts = Array(10).fill(0);
        rolling.forEach(value => { counts[value] += 1; });
        expect(state.counts).toEqual(counts);
        if (rolling.length === size && previous !== null && executable && available && counts[previous] < counts[digit]) {
            expect(result).toMatchObject({ previousDigit: previous, currentDigit: digit, barrier: recovery ? 3 : 2, contractType: 'DIGITOVER', duration: 3 });
        } else expect(result).toBeNull();
        previous = digit;
    }
});

it.each([null, true, '', 1, 1001, 2.5])('rejects an invalid history size %p', windowSize => {
    expect(() => makeRule({ windowSize })).toThrow();
});

it.each([null, true, '', 0, -1, Infinity, 'abc'])('rejects an invalid recovery payout %p', payoutPercent => {
    expect(() => makeRule({ payoutPercent })).toThrow('Recovery payout percentage');
});

it('calculates recovery stakes from cumulative losses and resets after a win', () => {
    const strategy = makeRule();
    const risk = strategy.createRisk({ stake: 1 });
    const round = value => Math.round(value * 100) / 100;
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk).toMatchObject({ stake: 2.59, totalLoss: 1, recovery: true });
    strategy.applySettlement(risk, { result: 'lost', profit: -2.59 }, round);
    expect(risk).toMatchObject({ stake: 6.7, totalLoss: 3.59, recovery: true });
    strategy.applySettlement(risk, { result: 'won', profit: 4.22 }, round);
    expect(risk).toMatchObject({ stake: 1, totalLoss: 0, totalProfit: 0.63, recovery: false });
    const custom = makeRule({ payoutPercent: 50 });
    const customRisk = custom.createRisk({ stake: 1 });
    custom.applySettlement(customRisk, { result: 'lost', profit: -1 }, round);
    expect(customRisk.stake).toBe(3);
});

it.each([['takeProfit', 'won', 1], ['stopLoss', 'lost', -2]])(
    'stops further purchases when %s is reached', async (setting, status, profit) => {
        const strategy = makeRule({ windowSize: 3 });
        const buy = jest.fn(async () => ({ buy: { contract_id: 1, buy_price: 2 } }));
        const runtime = createMirrorRuntime({ strategy, settings: { stake: 2, martingale: 1, [setting]: Math.abs(profit) },
            buy, journal: jest.fn(), refreshContract: async () => ({}) });
        [3, 2, 3].forEach((digit, index) => runtime.tick(digit, index + 1, false, symbol));
        runtime.tick(2, 4, true, symbol);
        await flush();
        expect(buy).toHaveBeenCalledTimes(1);
        runtime.settle({ contract_id: 1, status, profit, sell_price: status === 'won' ? 3 : 0 });
        expect(runtime.isEnabled()).toBe(false);
        runtime.tick(3, 5, true, symbol);
        expect(buy).toHaveBeenCalledTimes(1);
    }
);

it('uses the same signal for Over 3 after losses and returns to Over 2 after a win', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'frequency-ticks' },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const history = [3, 2, 2, 0, 3];
    let id = 50;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: history.map(digit => 100 + digit / 100), times: history.map((_, i) => 95 + i) } };
            if (request.ticks) return tick(100, 2);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: id++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const strategy = makeRule({ windowSize: 5 });
    const makeDetector = strategy.createDetector;
    let detector;
    strategy.createDetector = () => { detector = makeDetector(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: [symbol], martingale: 1, takeProfit: 100, stopLoss: 100 }, strategy, journal: jest.fn(), onStop: jest.fn(),
        round: value => Math.round(value * 100) / 100 });
    try {
        await session.attach();
        await flush();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(api.send).toHaveBeenCalledWith({ ticks_history: symbol, end: '99', count: 5, style: 'ticks' });
        expect(buys()).toHaveLength(1);
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: symbol, barrier: '2', contract_type: 'DIGITOVER', duration: 1, amount: 2 });
        emit(tick(101, 3));
        emit(tick(102, 2));
        expect(buys()).toHaveLength(1);
        const before = JSON.stringify(detector);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 50, status: 'lost', profit: '-2', sell_price: '0' } });
        expect(JSON.stringify(detector)).toBe(before);
        expect(session.runtime.risk.recovery).toBe(true);
        emit(tick(103, 2));
        emit(tick(104, 3));
        expect(buys()).toHaveLength(1);
        emit(tick(105, 2));
        expect(buys()).toHaveLength(2);
        expect(buys()[1].parameters).toMatchObject({ barrier: '3', contract_type: 'DIGITOVER', amount: 5.17, duration: 1 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 51, status: 'lost', profit: '-5.17', sell_price: '0' } });
        emit(tick(106, 3));
        expect(buys()).toHaveLength(2);
        emit(tick(107, 2));
        expect(buys()).toHaveLength(3);
        expect(buys()[2].parameters).toMatchObject({ barrier: '3', contract_type: 'DIGITOVER', amount: 13.38 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 52, status: 'won', profit: '8.43', sell_price: '21.81' } });
        expect(session.runtime.risk.stake).toBe(2);
        expect(session.runtime.risk.recovery).toBe(false);
        emit(tick(108, 3));
        expect(buys()).toHaveLength(4);
        expect(buys()[3].parameters).toMatchObject({ barrier: '2', contract_type: 'DIGITOVER', amount: 2 });
        await flush();
    } finally { session.stop(); }
});
