import { createAnchorTransitionMatrixStrategy } from '../../src/external/bot-skeleton/services/tradeEngine/utils/anchor-transition-matrix';
import { createMirrorRuntime } from '../../src/external/bot-skeleton/services/tradeEngine/utils/mirror-runtime';
import { createMirrorStream } from '../../src/external/bot-skeleton/services/tradeEngine/utils/mirror-stream';

const symbol = '1HZ75V';
const digitsMatrix = digits => {
    const matrix = Array.from({ length: 10 }, () => Array(10).fill(0));
    for (let i = 1; i < digits.length; i++) matrix[digits[i - 1]][digits[i]]++;
    return matrix;
};
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it.each([2, 10, 100, 250, 500, 750, 1000])('matches independently reconstructed rolling transitions for window %i', size => {
    let seed = 1234567;
    const rule = createAnchorTransitionMatrixStrategy({ symbol, windowSize: size, random: () => 0 });
    const state = rule.createDetector();
    const expected = [];
    for (let i = 1; i <= 2300; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = seed % 10;
        const executable = i % 3 !== 0, available = i % 5 !== 0;
        const signal = rule.evaluate(state, digit, {}, symbol, i, executable, available);
        expected.push(digit);
        if (expected.length > size) expected.shift();
        expect(state.digits).toEqual(expected);
        const matrix = digitsMatrix(expected);
        expect(state.matrix).toEqual(matrix);
        const candidates = matrix.map((row, anchor) => ({ anchor, count: row[digit], total: row.reduce((a, b) => a + b, 0), max: Math.max(...row) }))
            .filter(candidate => candidate.count > 0 && candidate.count === candidate.max)
            .sort((a, b) => b.count * a.total - a.count * b.total || a.anchor - b.anchor);
        if (expected.length < size || !executable || !available || !candidates.length) expect(signal).toBeNull();
        else {
            expect(signal).toMatchObject({ anchor: candidates[0].anchor, trigger: digit, barrier: candidates[0].anchor, contractType: 'DIGITDIFF', duration: 1 });
        }
    }
});

it('randomly selects anchors with tied conditional percentages and skips unmatched digits', () => {
    for (const [random, expected] of [[0, 1], [0.499, 1], [0.5, 4], [0.999, 4]]) {
        const rule = createAnchorTransitionMatrixStrategy({ symbol, windowSize: 4, random: () => random });
        const state = rule.createDetector();
        state.digits = [3, 5, 9];
        state.matrix[1][7] = 2; state.matrix[1][2] = 2;
        state.matrix[4][7] = 3; state.matrix[4][2] = 3;
        state.matrix[9][0] = 3;
        expect(rule.evaluate(state, 7, {}, symbol, 10, true, true).barrier).toBe(expected);
    }
    const rule = createAnchorTransitionMatrixStrategy({ symbol, windowSize: 6 });
    const state = rule.createDetector();
    [2, 1, 2, 1, 2, 1].forEach((digit, i) => rule.evaluate(state, digit, {}, symbol, i + 1, false, true));
    expect(rule.evaluate(state, 9, {}, symbol, 7, true, true)).toBeNull();
});

it('rejects invalid configuration and ignores invalid, duplicate, or wrong-market detector inputs', () => {
    for (const windowSize of [0, 1, 2.5, 1001, NaN]) expect(() => createAnchorTransitionMatrixStrategy({ symbol, windowSize })).toThrow();
    expect(() => createAnchorTransitionMatrixStrategy({ symbol: '', windowSize: 100 })).toThrow();
    const rule = createAnchorTransitionMatrixStrategy({ symbol, windowSize: 3 });
    expect(() => rule.createRisk({ stake: 0 })).toThrow();
    const state = rule.createDetector();
    rule.evaluate(state, 1, {}, symbol, 10, false, true);
    for (const [digit, market, epoch] of [[11, symbol, 11], [-1, symbol, 11], [3, 'R_25', 11], [4, symbol, 10], [4, symbol, 9]]) {
        expect(rule.evaluate(state, digit, {}, market, epoch, true, true)).toBeNull();
    }
    expect(state.digits).toEqual([1]);
    expect(state.lastEpoch).toBe(10);
});

it('blocks duplicate and stale entries, updates during buy and contract, and preserves matrix after both outcomes', async () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol, windowSize: 4, random: () => 0 });
    const buyResolvers = [];
    const buy = jest.fn(order => new Promise(resolve => buyResolvers.push(() => resolve({ buy: { contract_id: buyResolvers.length, buy_price: order.stake } }))));
    const runtime = createMirrorRuntime({ settings: { stake: 2 }, strategy: rule, buy, refreshContract: () => new Promise(() => {}), journal: jest.fn() });
    [4, 7, 4, 7].forEach((digit, i) => runtime.tick(digit, i + 1, false, symbol));
    runtime.tick(4, 5, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ barrier: 7, stake: 2, symbol, contractType: 'DIGITDIFF', duration: 1 });
    runtime.tick(8, 6, true, symbol);
    runtime.tick(4, 7, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    buyResolvers[0]();
    await flush();
    runtime.tick(8, 8, true, symbol);
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-2', sell_price: '0' });
    expect(runtime.risk).toMatchObject({ trades: 1, wins: 0, losses: 1, stake: 2, totalProfit: -2 });
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(4, 9, true, symbol);
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ barrier: 8, stake: 2 });
    buyResolvers[1]();
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: '0.18', sell_price: '2.18' });
    expect(runtime.risk).toMatchObject({ trades: 2, wins: 1, losses: 1, stake: 2, totalProfit: -1.82 });
    runtime.settle({ contract_id: 2, status: 'won', profit: '0.18', sell_price: '2.18' });
    expect(runtime.risk.wins).toBe(1);
    runtime.tick(4, 10, true, symbol);
    expect(buy).toHaveBeenCalledTimes(3);
    runtime.stop('test complete');
});

it('documents that latest-history seeding accepts gaps inside the seed', () => {
    const tick = jest.fn();
    const stream = createMirrorStream({ runtime: { tick }, history: jest.fn(), journal: jest.fn(), tickInterval: 1 });
    expect(stream.seed([{ epoch: 1, digit: 4 }, { epoch: 3, digit: 7 }], 2, false)).toBe(true);
    expect(tick).toHaveBeenCalledTimes(2);
});

it('clears the detector on explicit reset and waits for a full window afterwards', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol, windowSize: 3, random: () => 0 });
    const state = rule.createDetector();
    [4, 7, 4].forEach((digit, i) => rule.evaluate(state, digit, {}, symbol, i + 1, false, true));
    expect(state.matrix[4][7]).toBe(1);
    rule.reset(state);
    expect(state.digits).toEqual([]);
    expect(state.matrix).toEqual(digitsMatrix([]));
    expect(state.lastEpoch).toBeNull();
    expect(rule.evaluate(state, 4, {}, symbol, 10, true, true)).toBeNull();
    expect(rule.evaluate(state, 7, {}, symbol, 11, true, true)).toBeNull();
    expect(rule.evaluate(state, 4, {}, symbol, 12, true, true)).toMatchObject({ barrier: 7 });
});
