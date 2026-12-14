import { createRollingDigitFrequency } from '../rolling-digit-frequency';

it.each([1, 2, 7, 100, 1000])('matches independent before/after windows for size %s', size => {
    const rolling = createRollingDigitFrequency(size), history = [];
    let seed = 123;
    for (let i = 0; i < 1500; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10, before = history.slice();
        history.push(digit); if (history.length > size) history.shift();
        const result = rolling.push(digit);
        expect(result.ready).toBe(history.length === size);
        expect(result.hasComparison).toBe(before.length === size);
        for (let value = 0; value < 10; value++) {
            const current = history.filter(item => item === value).length;
            expect(rolling.counts[value]).toBe(current);
            const previous = before.filter(item => item === value).length;
            expect(rolling.delta(value)).toBe(before.length === size ? current - previous : null);
        }
    }
});

it('records no change when the incoming digit replaces the same digit', () => {
    const rolling = createRollingDigitFrequency(3);
    [7, 2, 3].forEach(digit => rolling.push(digit));
    expect(rolling.push(7)).toMatchObject({ ready: true, hasComparison: true, added: 7, removed: 7 });
    expect(Array.from({ length: 10 }, (_, digit) => rolling.delta(digit))).toEqual(Array(10).fill(0));
});

it.each([1, 2, 10, 100])('keeps the allocation-free update equivalent to the original for window %s', size => {
    const standard = createRollingDigitFrequency(size), fast = createRollingDigitFrequency(size);
    let seed = 12345;
    for (let i = 0; i < 800; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10;
        const expected = standard.push(digit), removed = fast.pushFast(digit);
        expect(removed).toBe(expected.removed);
        expect(fast.ready).toBe(expected.ready);
        expect(fast.hasComparison).toBe(expected.hasComparison);
        expect(fast.counts).toEqual(standard.counts);
        expect(fast.digits).toEqual(standard.digits);
        expect(fast.head).toBe(standard.head);
        expect(Array.from({ length: 10 }, (_, value) => fast.delta(value))).toEqual(Array.from({ length: 10 }, (_, value) => standard.delta(value)));
    }
    expect(() => fast.pushFast(10)).toThrow('Invalid tick digit');
});
