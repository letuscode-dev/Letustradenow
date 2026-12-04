import { leastDigitDecreaseStrategy as strategy } from '../least-digit-decrease';

const feed = (detector, market, digits) => digits.forEach(digit => strategy.evaluate(detector, digit, null, market));
const initial = () => [...Array(81).fill(0), ...Array(80).fill(1), ...Array.from({ length: 7 }, (_, i) => Array(105).fill(i + 2)).flat(), ...Array(104).fill(9)];

it('trades the current least digit even when its count did not decrease', () => {
    const detector = strategy.createDetector();
    const history = initial();
    [history[0], history[200]] = [history[200], history[0]];
    feed(detector, 'A', history);
    expect(strategy.evaluate(detector, 9, null, 'A')).toMatchObject({ barrier: 1, lastDigit: 9, currentPercentage: 8 });
});

it('skips when the latest digit is among the least frequent, and chooses the lowest tied digit otherwise', () => {
    const detector = strategy.createDetector();
    feed(detector, 'A', initial());
    expect(strategy.evaluate(detector, 9, null, 'A')).toMatchObject({ barrier: 0, tiedDigits: [0, 1] });
    expect(strategy.evaluate(detector, 0, null, 'A')).toBeNull();
});

it('matches independent rolling counts across markets', () => {
    const detector = strategy.createDetector();
    const samples = { A: [], B: [] };
    let seed = 12345;
    for (let index = 0; index < 7000; index++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const market = index % 2 ? 'A' : 'B';
        const digit = (seed >>> 16) % 10;
        const sample = samples[market];
        const ready = sample.length === 1000;
        sample.push(digit);
        if (sample.length > 1000) sample.shift();
        const counts = Array.from({ length: 10 }, (_, target) => sample.filter(value => value === target).length);
        const minimum = Math.min(...counts);
        const expected = ready && counts[digit] !== minimum ? counts.indexOf(minimum) : null;
        expect(strategy.evaluate(detector, digit, null, market)?.barrier ?? null).toBe(expected);
    }
});

it('switches markets after confirmed purchases and allows a single selected market', () => {
    const risk = strategy.createRisk({ symbols: ['A', 'B'] });
    const detector = strategy.createDetector();
    feed(detector, 'A', initial());
    feed(detector, 'B', initial());
    const first = strategy.evaluate(detector, 9, risk, 'A');
    strategy.recordPurchase(risk, { ...first, symbol: 'A' });
    expect(strategy.evaluate(detector, 9, risk, 'A')).toMatchObject({ entryPassed: false, reason: 'Waiting for a different volatility market' });
    const second = strategy.evaluate(detector, 9, risk, 'B');
    expect(second.entryPassed).toBeUndefined();
    strategy.recordPurchase(risk, { ...second, symbol: 'B' });
    expect(strategy.evaluate(detector, 9, risk, 'A')?.entryPassed).toBeUndefined();
    const single = strategy.createRisk({ symbols: ['A'] });
    strategy.recordPurchase(single, { symbol: 'A' });
    expect(strategy.evaluate(detector, 9, single, 'A')?.entryPassed).toBeUndefined();
});

it('retains the existing recovery and consecutive loss limit', () => {
    const risk = strategy.createRisk({ stake: 5, maxLosses: 2, profitThreshold: 10 });
    const round = value => Math.round(value * 100) / 100;
    strategy.applySettlement(risk, { result: 'lost', profit: -5 }, round);
    expect(risk.stake).toBe(52.08);
    strategy.applySettlement(risk, { result: 'lost', profit: -52.08 }, round);
    expect(risk.stopReason).toBe('Maximum consecutive losses reached');
});
