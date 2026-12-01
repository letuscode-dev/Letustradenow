import { leastDigitDecreaseStrategy as strategy } from '../least-digit-decrease';

const feed = (detector, market, digits) => digits.map((digit, index) => strategy.evaluate(detector, digit, null, market, index));
const initial = () => [...Array(81).fill(0), ...Array(80).fill(1), ...Array.from({ length: 7 }, (_, i) => Array(105).fill(i + 2)).flat(), ...Array(104).fill(9)];

it('buys only when a digit decreases to the lowest count, including a tie', () => {
    const detector = strategy.createDetector();
    expect(initial()).toHaveLength(1000);
    expect(feed(detector, 'A', initial()).every(result => result === null)).toBe(true);
    expect(strategy.evaluate(detector, 9, null, 'A', 1001)).toMatchObject({ barrier: 0,
        previousPercentage: 8.1, currentPercentage: 8, decrease: 0.1, windowSize: 1000, tiedDigits: [0, 1] });
    expect(strategy.evaluate(detector, 0, null, 'A', 1002)).toBeNull();
});

it('ignores decreases of digits that are not least frequent and keeps markets independent', () => {
    const detector = strategy.createDetector();
    const commonFirst = initial();
    [commonFirst[0], commonFirst[200]] = [commonFirst[200], commonFirst[0]];
    feed(detector, 'A', commonFirst);
    feed(detector, 'B', initial());
    expect(strategy.evaluate(detector, 9, null, 'A')).toBeNull();
    expect(strategy.evaluate(detector, 9, null, 'B')).toMatchObject({ barrier: 0, currentPercentage: 8 });
    strategy.reset(detector, 'B');
    expect(strategy.evaluate(detector, 9, null, 'B')).toBeNull();
});

it('matches independent rolling counts across many ticks and market switches', () => {
    const detector = strategy.createDetector();
    const samples = { A: [], B: [] };
    let seed = 12345;
    for (let index = 0; index < 7000; index++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const market = index % 2 ? 'A' : 'B';
        const digit = (seed >>> 16) % 10;
        const sample = samples[market];
        const prior = sample.length === 1000 ? sample[0] : null;
        const previousCount = prior === null ? 0 : sample.filter(value => value === prior).length;
        const previousDigit = sample.length ? sample[sample.length - 1] : null;
        sample.push(digit);
        if (sample.length > 1000) sample.shift();
        const counts = Array.from({ length: 10 }, (_, target) => sample.filter(value => value === target).length);
        const expected = prior !== null && counts[previousDigit] > counts[prior] && counts[prior] < previousCount && counts[prior] === Math.min(...counts) ? prior : null;
        const signal = strategy.evaluate(detector, digit, null, market, index);
        expect(signal?.barrier ?? null).toBe(expected);
    }
});

it('uses the existing 9.6% recovery and stops after the configured consecutive losses', () => {
    const risk = strategy.createRisk({ stake: 5, maxLosses: 2, profitThreshold: 10 });
    const round = value => Math.round(value * 100) / 100;
    strategy.applySettlement(risk, { result: 'lost', profit: -5 }, round);
    expect(risk.stake).toBe(52.08);
    strategy.applySettlement(risk, { result: 'lost', profit: -52.08 }, round);
    expect(risk.stopped).toBe(true);
    expect(risk.stopReason).toBe('Maximum consecutive losses reached');
});


it('requires the tick immediately before the signal to differ from the falling least digit', () => {
    const detector = strategy.createDetector();
    const history = initial();
    [history[2], history[history.length - 1]] = [history[history.length - 1], history[2]];
    feed(detector, 'A', history);
    expect(strategy.evaluate(detector, 9, null, 'A', 1001)).toBeNull();
    // The rejected signal still updates the window and its previous digit.
    expect(strategy.evaluate(detector, 9, null, 'A', 1002)).toMatchObject({ barrier: 0, previousDigit: 9 });
});

it('switches after confirmed purchases and keeps a single-market selection usable', () => {
    const risk = strategy.createRisk({ symbols: ['A', 'B'] });
    const detector = strategy.createDetector();
    feed(detector, 'A', initial());
    const first = strategy.evaluate(detector, 9, risk, 'A');
    expect(first).toMatchObject({ barrier: 0, previousDigit: 9 });
    strategy.recordPurchase(risk, { ...first, symbol: 'A' });
    expect(strategy.evaluate(detector, 9, risk, 'A')).toMatchObject({ entryPassed: false, reason: 'Waiting for a different volatility market' });
    feed(detector, 'B', initial());
    const second = strategy.evaluate(detector, 9, risk, 'B');
    expect(second.entryPassed).toBeUndefined();
    strategy.recordPurchase(risk, { ...second, symbol: 'B' });
    expect(strategy.evaluate(detector, 9, risk, 'A')?.entryPassed).toBeUndefined();
    const single = strategy.createRisk({ symbols: ['A', 'A'] });
    strategy.recordPurchase(single, { symbol: 'A' });
    expect(strategy.evaluate(detector, 9, single, 'A')?.entryPassed).toBeUndefined();
});


it('rejects a previous tick that is another digit tied for least frequent', () => {
    const detector = strategy.createDetector();
    const history = initial();
    [history[81], history[history.length - 1]] = [history[history.length - 1], history[81]];
    feed(detector, 'A', history);
    expect(strategy.evaluate(detector, 9, null, 'A')).toBeNull();
    expect(strategy.evaluate(detector, 9, null, 'A')).toMatchObject({ barrier: 0, previousDigit: 9 });
});
