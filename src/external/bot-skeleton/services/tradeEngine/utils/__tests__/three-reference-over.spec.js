import { createThreeReferenceOverStrategy } from '../three-reference-over';
import { createMirrorRuntime } from '../mirror-runtime';

const symbol = '1HZ75V';
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('trades the example sequence as Over 2 for three ticks on the third reference 4', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const detector = strategy.createDetector();
    const sequence = [4, 7, 2, 1, 4, 6, 8, 2, 4];
    const signals = sequence.map((digit, index) => strategy.evaluate(detector, digit, {}, symbol, index));
    expect(signals.slice(0, -1)).toEqual(Array(8).fill(null));
    expect(signals[8]).toMatchObject({ reference: 4, firstDigits: [7, 2, 1], secondDigits: [6, 8, 2],
        barrier: 2, duration: 3, contractType: 'DIGITOVER' });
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
        expect(results[8]).toMatchObject({ reference, barrier, contractType: 'DIGITOVER', duration: 3 });
    }
});

it('does not submit an impossible Over 9 contract', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const detector = strategy.createDetector();
    const signals = [4, 7, 2, 1, 4, 6, 8, 9, 4]
        .map((digit, index) => strategy.evaluate(detector, digit, {}, symbol, index));
    expect(signals.slice(0, -1)).toEqual(Array(8).fill(null));
    expect(signals[8]).toMatchObject({ reference: 4, barrier: 9, entryPassed: false });
});

it('ignores reference repeats during both recording windows, including the last recording tick', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const detector = strategy.createDetector();
    const ticks = [4, 4, 4, 4, 4, 1, 2, 4, 4];
    const signals = ticks.map((digit, index) => strategy.evaluate(detector, digit, {}, symbol, index));
    expect(signals.slice(0, -1)).toEqual(Array(8).fill(null));
    expect(signals[8]).toMatchObject({ reference: 4, firstDigits: [4, 4, 4], secondDigits: [1, 2, 4], barrier: 4 });
});

it('tracks overlapping reference sequences while the market is busy and never queues stale entries', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const detector = strategy.createDetector();
    [4, 5, 2, 1, 4, 5, 8, 2, 4, 5].forEach((digit, index) => {
        const signal = strategy.evaluate(detector, digit, {}, symbol, index, true, false);
        if (index === 8) expect(signal).toMatchObject({ reference: 4, barrier: 2, entryPassed: false });
        else if (index === 9) expect(signal).toMatchObject({ reference: 5, barrier: 4, entryPassed: false });
        else expect(signal).toBeNull();
    });
});

it('never executes a trigger seen only in historical ticks', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const detector = strategy.createDetector();
    [4, 7, 2, 1, 4, 6, 8, 2].forEach((digit, index) => strategy.evaluate(detector, digit, {}, symbol, index));
    expect(strategy.evaluate(detector, 4, {}, symbol, 9, false, true)).toMatchObject({ reference: 4, barrier: 2, entryPassed: false });
});

it('submits the selected market, configured stake, recorded barrier and three-tick duration', async () => {
    const buy = jest.fn(async order => ({ buy: { contract_id: 1, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createThreeReferenceOverStrategy({ symbol }), buy,
        journal: jest.fn(), refreshContract: async () => ({}), settings: { stake: 0.35 }, round: value => value });
    [4, 7, 2, 1, 4, 6, 8, 2, 4].forEach((digit, index) => runtime.tick(digit, index + 100, true, symbol));
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy).toHaveBeenCalledWith({ symbol, stake: 0.35, barrier: 2, contractType: 'DIGITOVER', duration: 3 });
    expect(runtime.signals[0].market).toBe(symbol);
    await flush();
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.1', sell_price: '0.45', exit_spot_time: 111 });
    expect(runtime.risk).toMatchObject({ trades: 1, wins: 1, stake: 0.35 });
});
