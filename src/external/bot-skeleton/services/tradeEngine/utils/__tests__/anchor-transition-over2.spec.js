import { createAnchorTransitionMatrixStrategy } from '../anchor-transition-matrix';
import { createMirrorBotSession } from '../mirror-bot-session';

const makeRule = (windowSize = 6, random = () => 0, duration = 1, overBarrier = 2, minimumProbability = 75) =>
    createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize, duration, overBarrier, minimumProbability, random, successorMode: 'over2' });

it.each(Array.from({ length: 10 }, (_, digit) => [digit]))('uses current digit %i as the anchor', anchor => {
    const rule = makeRule(4);
    const state = rule.createDetector();
    state.digits = [0, 1, (anchor + 1) % 10];
    state.matrix[anchor][8] = 3;
    expect(rule.evaluate(state, anchor, {}, '1HZ25V', 1, true, true))
        .toMatchObject({ anchor, probability: 100, barrier: 2, contractType: 'DIGITOVER', duration: 1 });
});

it.each(Array.from({ length: 10 }, (_, digit) => [digit]))('includes successor %i in the correct side of the Over 2 calculation', successor => {
    const rule = makeRule(4);
    const state = rule.createDetector();
    state.digits = [0, 1, 9];
    state.matrix[4][successor] = 2;
    const signal = rule.evaluate(state, 4, {}, '1HZ25V', 1, true, true);
    if (successor <= 2) expect(signal).toBeNull();
    else expect(signal).toMatchObject({ anchor: 4, probability: 100, barrier: 2, contractType: 'DIGITOVER', duration: 1 });
});

it('uses the combined probability, even when the most frequent individual successor is below the barrier', () => {
    const random = jest.fn();
    const rule = makeRule(4, random, 1, 2, 40);
    const state = rule.createDetector();
    state.digits = [0, 1, 9];
    state.matrix[4] = [4, 0, 0, 1, 1, 1, 0, 0, 0, 0];
    const signal = rule.evaluate(state, 4, {}, '1HZ25V', 1, true, true);
    expect(signal).toMatchObject({ anchor: 4, barrier: 2, probability: 300 / 7 });
    expect(random).not.toHaveBeenCalled();
    const journal = rule.formatJournal({ type: 'purchase', barrier: 2, signal, contractId: 9, stake: 1, duration: 1 }, 'USD');
    expect(journal.message).toContain('Digit Over barrier: 2');
    expect(journal.message).toContain('Over probability: 42.86%');
});

it('skips when the most frequent successor is above the barrier but the combined probability is below the threshold', () => {
    const rule = makeRule(4);
    const state = rule.createDetector();
    state.digits = [0, 1, 9];
    state.matrix[4] = [4, 4, 0, 0, 0, 0, 0, 0, 5, 0];
    expect(rule.evaluate(state, 4, {}, '1HZ25V', 1, true, true)).toBeNull();
});

it.each([[75, true], [75.01, false], [74.99, true]])('compares the unrounded 75%% probability against %s%%', (minimum, shouldTrade) => {
    const rule = makeRule(4, () => 0, 1, 2, minimum);
    const state = rule.createDetector();
    state.digits = [0, 1, 9];
    state.matrix[4] = [1, 0, 0, 1, 1, 1, 0, 0, 0, 0];
    const signal = rule.evaluate(state, 4, {}, '1HZ25V', 1, true, true);
    if (shouldTrade) expect(signal).toMatchObject({ probability: 75, barrier: 2 });
    else expect(signal).toBeNull();
});

it('allows a zero threshold but still requires at least one observed transition', () => {
    const rule = makeRule(4, () => 0, 1, 2, 0);
    const state = rule.createDetector();
    state.digits = [0, 1, 9];
    expect(rule.evaluate(state, 4, {}, '1HZ25V', 1, true, true)).toBeNull();
    state.digits = [0, 1, 9];
    state.matrix[4][0] = 1;
    expect(rule.evaluate(state, 4, {}, '1HZ25V', 2, true, true)).toMatchObject({ probability: 0, barrier: 2 });
});

it('skips empty rows, history, busy, wrong-market and duplicate ticks', () => {
    const rule = makeRule(4);
    const state = rule.createDetector();
    [0, 1, 0, 1].forEach((digit, i) => rule.evaluate(state, digit, {}, '1HZ25V', i + 1, false, true));
    expect(rule.evaluate(state, 4, {}, '1HZ25V', 5, true, true)).toBeNull();
    expect(rule.evaluate(state, 4, {}, 'other', 6, true, true)).toBeNull();
    expect(rule.evaluate(state, 8, {}, '1HZ25V', 6, true, false)).toBeNull();
    expect(rule.evaluate(state, 8, {}, '1HZ25V', 6, true, true)).toBeNull();
});

it.each([0, -1, 1.5, 11, '', true])('rejects invalid contract duration %p', duration => {
    expect(() => makeRule(6, () => 0, duration)).toThrow('between 1 and 10 ticks');
});

it.each([-1, 9, 1.5, '', true])('rejects invalid Over barrier %p', barrier => {
    expect(() => makeRule(6, () => 0, 1, barrier)).toThrow('Over barrier must be an integer from 0 to 8');
});

it.each([-1, 100.01, '', true, null, Infinity])('rejects invalid probability threshold %p', minimum => {
    expect(() => makeRule(6, () => 0, 1, 2, minimum)).toThrow('Minimum probability must be between 0 and 100 percent');
});

it.each([[0, 1, true], [4, 4, false], [4, 5, true], [8, 8, false], [8, 9, true]])(
    'uses configured barrier %i for both the successor threshold and the contract', (barrier, successor, trade) => {
        const rule = makeRule(4, () => 0, 3, barrier);
        const state = rule.createDetector();
        state.digits = [0, 1, 9];
        state.matrix[4][successor] = 2;
        const signal = rule.evaluate(state, 4, {}, '1HZ25V', 1, true, true);
        if (trade) expect(signal).toMatchObject({ anchor: 4, probability: 100, barrier, duration: 3, contractType: 'DIGITOVER' });
        else expect(signal).toBeNull();
    }
);

it.each([4, 100, 1000])('matches an independent rolling matrix and signal calculation for %i ticks', size => {
    const rule = makeRule(size);
    const state = rule.createDetector();
    const digits = [];
    let seed = 54939;
    for (let i = 0; i < 1200; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10;
        const executable = i % 3 !== 0, available = i % 5 !== 0;
        const signal = rule.evaluate(state, digit, {}, '1HZ25V', i + 1, executable, available);
        digits.push(digit);
        if (digits.length > size) digits.shift();
        const matrix = Array.from({ length: 10 }, () => Array(10).fill(0));
        for (let j = 1; j < digits.length; j++) matrix[digits[j - 1]][digits[j]]++;
        expect(state.matrix).toEqual(matrix);
        const total = matrix[digit].reduce((sum, count) => sum + count, 0);
        const over = matrix[digit].slice(3).reduce((sum, count) => sum + count, 0);
        const probability = 100 * over / total;
        if (digits.length < size || !executable || !available || !total || probability < 75) expect(signal).toBeNull();
        else expect(signal).toMatchObject({ anchor: digit, probability, barrier: 2, contractType: 'DIGITOVER', duration: 1 });
    }
});

it('loads history, buys once, updates while busy, and keeps the matrix through loss and win', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'over2-ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let contractId = 90;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: [100.04, 100.08, 100.04, 100.08, 100.04, 100.08], times: [94, 95, 96, 97, 98, 99] } };
            if (request.ticks) return tick(100, 4);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: contractId++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const rule = makeRule(6, () => 0, 5, 4, 60);
    const createDetector = rule.createDetector;
    let detector;
    rule.createDetector = () => { detector = createDetector(); return detector; };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: ['1HZ25V'] }, strategy: rule, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach();
        await new Promise(resolve => setTimeout(resolve, 0));
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(api.send).toHaveBeenCalledWith({ ticks_history: '1HZ25V', end: '99', count: 6, style: 'ticks' });
        expect(buys()).toHaveLength(1);
        expect(buys()[0].parameters).toMatchObject({ barrier: '4', contract_type: 'DIGITOVER', duration: 5, duration_unit: 't', amount: 2, underlying_symbol: '1HZ25V' });
        emit(tick(101, 8));
        emit(tick(102, 4));
        expect(buys()).toHaveLength(1);
        expect(detector.digits).toEqual([8, 4, 8, 4, 8, 4]);
        const before = JSON.stringify(detector.matrix);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'lost', profit: '-2', sell_price: '0' } });
        expect(JSON.stringify(detector.matrix)).toBe(before);
        expect(buys()).toHaveLength(1);
        emit(tick(103, 4));
        expect(buys()).toHaveLength(2);
        expect(buys()[1].parameters).toMatchObject({ barrier: '4', contract_type: 'DIGITOVER', duration: 5, amount: 2 });
        await new Promise(resolve => setTimeout(resolve, 0));
        const beforeWin = JSON.stringify(detector.matrix);
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 91, status: 'won', profit: '0.2', sell_price: '2.2' } });
        expect(JSON.stringify(detector.matrix)).toBe(beforeWin);
    } finally { session.stop(); }
});
