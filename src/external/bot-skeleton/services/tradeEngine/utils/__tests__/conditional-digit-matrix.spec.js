import { createConditionalDigitMatrix } from '../conditional-digit-matrix';

it.each([2, 5, 21, 100, 1000])('matches independent transition counts and removes oldest transitions for size %s', size => {
    const matrix = createConditionalDigitMatrix(size), history = []; let seed = 128;
    for (let i = 0; i < 1300; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10;
        history.push(digit); if (history.length > size) history.shift();
        matrix.push(digit);
        const expected = Array.from({ length: 10 }, () => Array(10).fill(0));
        for (let j = 1; j < history.length; j++) expected[history[j - 1]][history[j]]++;
        expect(matrix.matrix).toEqual(expected);
        expect(matrix.totals).toEqual(expected.map(row => row.reduce((a, b) => a + b, 0)));
        expect(matrix.totals.reduce((a, b) => a + b, 0)).toBe(history.length - 1);
    }
});

it('includes self transitions and zero-frequency successors but ignores empty rows', () => {
    const matrix = createConditionalDigitMatrix(5);
    [4, 4, 1, 4, 2].forEach(digit => matrix.push(digit));
    expect(matrix.matrix[4][4]).toBe(1);
    expect(matrix.least(4)).toEqual({ total: 3, minimum: 0, successors: [0, 3, 5, 6, 7, 8, 9], probability: 1 });
    expect(matrix.least(8)).toEqual({ total: 0, minimum: null, successors: [], probability: null });
    matrix.push(4);
    expect(matrix.matrix[4][4]).toBe(0);
    expect(matrix.totals.reduce((a, b) => a + b, 0)).toBe(4);
});
