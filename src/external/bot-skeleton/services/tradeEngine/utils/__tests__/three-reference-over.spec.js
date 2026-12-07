import { createThreeReferenceOverStrategy } from '../three-reference-over';
import { createMirrorRuntime } from '../mirror-runtime';

const symbol = '1HZ75V';
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('skips the example sequence because its recorded third digits are not both above 2', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const detector = strategy.createDetector();
    const sequence = [4, 7, 2, 1, 4, 6, 8, 2, 4];
    const signals = sequence.map((digit, index) => strategy.evaluate(detector, digit, {}, symbol, index));
    expect(signals.slice(0, -1)).toEqual(Array(8).fill(null));
    expect(signals[8]).toMatchObject({ reference: 4, firstDigits: [7, 2, 1], secondDigits: [6, 8, 2],
        barrier: null, duration: 3, contractType: null, entryPassed: false });
});

it('tracks each reference digit from 0 to 9 independently', () => {
    for (let reference = 0; reference <= 9; reference += 1) {
        const barrier = (reference + 1) % 9;
        const others = Array.from({ length: 10 }, (_, digit) => digit).filter(digit => digit !== reference && digit !== barrier);
        const ticks = [reference, ...others.slice(0, 3), reference, ...others.slice(3, 5), barrier, reference];
        const strategy = createThreeReferenceOverStrategy({ symbol });
        const detector = strategy.createDetector();
        const results = ticks.map((digit, index) => strategy.evaluate(detector, digit, {}, symbol, index));
        expect(results.slice(0, -1)).toEqual(Array(8).fill(null));
        const first = others[2];
        const over = first > 2 && barrier > 2;
        expect(results[8]).toMatchObject({ reference, barrier: over ? 2 : null,
            contractType: over ? 'DIGITOVER' : null, duration: 3 });
    }
});

it('trades only Over 2 when both recorded third digits are above 2 for every digit pair', () => {
    for (let first = 0; first <= 9; first += 1) for (let second = 0; second <= 9; second += 1) {
        const strategy = createThreeReferenceOverStrategy({ symbol });
        const detector = strategy.createDetector();
        detector.cycles[4] = { phase: 'third', firstDigits: [7, 2, first], secondDigits: [6, 8, second] };
        const signal = strategy.evaluate(detector, 4, {}, symbol, 1);
        if (first > 2 && second > 2) expect(signal).toMatchObject({ contractType: 'DIGITOVER', barrier: 2 });
        else expect(signal).toMatchObject({ contractType: null, barrier: null, entryPassed: false });
    }
});

it('ignores reference repeats during both recording windows, including the last recording tick', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const detector = strategy.createDetector();
    const ticks = [4, 4, 4, 4, 4, 1, 2, 4, 4];
    const signals = ticks.map((digit, index) => strategy.evaluate(detector, digit, {}, symbol, index));
    expect(signals.slice(0, -1)).toEqual(Array(8).fill(null));
    expect(signals[8]).toMatchObject({ reference: 4, firstDigits: [4, 4, 4], secondDigits: [1, 2, 4], barrier: 2, contractType: 'DIGITOVER' });
});

it('tracks overlapping reference sequences while the market is busy and never queues stale entries', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const detector = strategy.createDetector();
    [4, 5, 2, 1, 4, 5, 8, 2, 4, 5].forEach((digit, index) => {
        const signal = strategy.evaluate(detector, digit, {}, symbol, index, true, false);
        if (index === 8) expect(signal).toMatchObject({ reference: 4, barrier: null, contractType: null, entryPassed: false });
        else if (index === 9) expect(signal).toMatchObject({ reference: 5, barrier: 2, contractType: 'DIGITOVER', entryPassed: false });
        else expect(signal).toBeNull();
    });
});

it('never executes a trigger seen only in historical ticks', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const detector = strategy.createDetector();
    [4, 7, 2, 8, 4, 6, 9, 5].forEach((digit, index) => strategy.evaluate(detector, digit, {}, symbol, index));
    expect(strategy.evaluate(detector, 4, {}, symbol, 9, false, true)).toMatchObject({ reference: 4, barrier: 2, entryPassed: false, reason: 'Historical or stale tick' });
});

it('does not place an order when the recorded digits do not meet the Over 2 condition', () => {
    const buy = jest.fn();
    const runtime = createMirrorRuntime({ strategy: createThreeReferenceOverStrategy({ symbol }), buy,
        journal: jest.fn(), refreshContract: async () => ({}), settings: { stake: 1 } });
    [4, 7, 2, 1, 4, 6, 8, 9, 4].forEach((digit, index) => runtime.tick(digit, index + 100, true, symbol));
    expect(buy).not.toHaveBeenCalled();
    expect(runtime.signals[0]).toMatchObject({ reference: 4, status: 'skipped', contractType: null });
});

it('records consecutive losses accurately and resets the count after a win without changing the stake', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const risk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, value => value);
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, value => value);
    expect(risk).toMatchObject({ losses: 2, lossCount: 2, inARow: 2, stake: 1, totalProfit: -2, stopped: false });
    expect(strategy.formatJournal({ type: 'settlement', result: 'lost', signal: { barrier: 2 }, inARow: risk.inARow }, 'USD').message)
        .toContain('Consecutive losses: 2');
    strategy.applySettlement(risk, { result: 'won', profit: 0.5 }, value => value);
    expect(risk).toMatchObject({ wins: 1, lossCount: 2, inARow: 0, stake: 1, totalProfit: -1.5, stopped: false });
});

it('submits the selected market, configured stake, chosen side and three-tick duration', async () => {
    const buy = jest.fn(async order => ({ buy: { contract_id: 1, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createThreeReferenceOverStrategy({ symbol }), buy,
        journal: jest.fn(), refreshContract: async () => ({}), settings: { stake: 0.35 }, round: value => value });
    [4, 7, 2, 8, 4, 6, 9, 5, 4].forEach((digit, index) => runtime.tick(digit, index + 100, true, symbol));
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy).toHaveBeenCalledWith({ symbol, stake: 0.35, barrier: 2, contractType: 'DIGITOVER', duration: 3 });
    expect(runtime.signals[0].market).toBe(symbol);
    await flush();
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.1', sell_price: '0.45', exit_spot_time: 111 });
    expect(runtime.risk).toMatchObject({ trades: 1, wins: 1, stake: 0.35 });
});
