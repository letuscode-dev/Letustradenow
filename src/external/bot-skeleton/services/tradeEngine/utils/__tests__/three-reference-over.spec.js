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

it.each([[false, 2], [true, 3]])('trades the correct Over barrier in recovery mode %s for every digit pair', (recovery, barrier) => {
    for (let first = 0; first <= 9; first += 1) for (let second = 0; second <= 9; second += 1) {
        const strategy = createThreeReferenceOverStrategy({ symbol });
        const detector = strategy.createDetector();
        detector.cycles[4] = { phase: 'third', firstDigits: [7, 2, first], secondDigits: [6, 8, second] };
        const signal = strategy.evaluate(detector, 4, { recovery }, symbol, 1);
        if (first > barrier && second > barrier) expect(signal).toMatchObject({ contractType: 'DIGITOVER', barrier, recovery, duration: 3 });
        else expect(signal).toMatchObject({ contractType: null, barrier: null, entryPassed: false });
    }
});

it('uses each configured recovery barrier for both the analysis and the trade', () => {
    for (let barrier = 0; barrier <= 8; barrier += 1) {
        const strategy = createThreeReferenceOverStrategy({ symbol, recoveryBarrier: barrier });
        for (let first = 0; first <= 9; first += 1) for (let second = 0; second <= 9; second += 1) {
            const detector = strategy.createDetector();
            detector.cycles[4] = { phase: 'third', firstDigits: [7, 2, first], secondDigits: [6, 8, second] };
            const signal = strategy.evaluate(detector, 4, { recovery: true }, symbol, 1);
            if (first > barrier && second > barrier) expect(signal).toMatchObject({ contractType: 'DIGITOVER', barrier, recovery: true });
            else expect(signal).toMatchObject({ contractType: null, entryPassed: false, reason: `Both recorded third digits must be above ${barrier}` });
        }
    }
});

it.each([
    ['recoveryBarrier', -1], ['recoveryBarrier', 9], ['recoveryBarrier', 1.5], ['recoveryBarrier', ''], ['recoveryBarrier', null],
    ['payoutPercent', 0], ['payoutPercent', -1], ['payoutPercent', ''], ['payoutPercent', Infinity],
    ['takeProfit', -1], ['takeProfit', null], ['stopLoss', -1], ['stopLoss', false],
    ['entryDuration', 0], ['entryDuration', 11], ['entryDuration', 1.5], ['entryDuration', null],
    ['recoveryDuration', 0], ['recoveryDuration', 11], ['recoveryDuration', 1.5], ['recoveryDuration', ''],
])('rejects invalid %s setting %s', (name, value) => {
    expect(() => createThreeReferenceOverStrategy({ symbol, [name]: value })).toThrow();
});

it('reports and uses each configured duration in entry and recovery signals', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol, entryDuration: 2, recoveryDuration: 6 });
    for (const [recovery, expectedDuration] of [[false, 2], [true, 6]]) {
        const detector = strategy.createDetector();
        detector.cycles[4] = { phase: 'third', firstDigits: [7, 2, 6], secondDigits: [6, 8, 7] };
        const signal = strategy.evaluate(detector, 4, { recovery }, symbol, 1);
        expect(signal).toMatchObject({ duration: expectedDuration, recovery });
        expect(strategy.formatJournal({ type: 'signal', status: 'submitted', symbol, ...signal }, 'USD').message)
            .toContain(`Duration: ${expectedDuration} ticks`);
    }
});

it('uses the configured net payout to size recovery', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol, payoutPercent: 50 });
    const risk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, value => value);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 1, stake: 3 });
    const journal = strategy.formatJournal({ type: 'settlement', result: 'lost', signal: { contractType: 'DIGITOVER', barrier: 2 },
        totalProfit: -1, totalLoss: 1, nextStake: 3 }, 'USD').message;
    expect(journal).toContain('Estimated recovery net payout: 50%');
});

it.each([
    [{ stopLoss: 2 }, [{ result: 'lost', profit: -1 }, { result: 'lost', profit: -1 }], 'Stop loss reached'],
    [{ takeProfit: 0.5 }, [{ result: 'lost', profit: -1 }, { result: 'won', profit: 1.5 }], 'Take profit reached'],
])('stops after the configured session limit is reached', (settings, outcomes, reason) => {
    const strategy = createThreeReferenceOverStrategy({ symbol, ...settings });
    const risk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(risk, outcomes[0], value => value);
    expect(risk.stopped).toBe(false);
    strategy.applySettlement(risk, outcomes[1], value => value);
    expect(risk).toMatchObject({ stopped: true, stopReason: reason });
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

it('sizes Over 3 recovery at 63%, applies actual profit to debt, and returns to Over 2 when recovered', () => {
    const strategy = createThreeReferenceOverStrategy({ symbol });
    const risk = strategy.createRisk({ stake: 1 });
    const round = value => Math.round(value * 100) / 100;
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 1, stake: 2.59, inARow: 1 });
    strategy.applySettlement(risk, { result: 'lost', profit: -2.59 }, round);
    expect(risk).toMatchObject({ losses: 2, lossCount: 2, inARow: 2, totalLoss: 3.59, stake: 6.7, totalProfit: -3.59, stopped: false });
    expect(strategy.formatJournal({ type: 'settlement', result: 'lost', signal: { barrier: 3, contractType: 'DIGITOVER' },
        inARow: risk.inARow, totalLoss: risk.totalLoss, nextStake: risk.stake }, 'USD').message)
        .toContain('Consecutive losses: 2');
    strategy.applySettlement(risk, { result: 'won', profit: 1 }, round);
    expect(risk).toMatchObject({ wins: 1, lossCount: 2, inARow: 0, recovery: true, totalLoss: 2.59, stake: 5.11 });
    strategy.applySettlement(risk, { result: 'won', profit: 2.59 }, round);
    expect(risk).toMatchObject({ wins: 2, recovery: false, totalLoss: 0, stake: 1, totalProfit: 0, stopped: false });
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

it('switches from a confirmed Over 2 loss to a threshold-qualified Over 3 recovery', async () => {
    let contractId = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++contractId, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createThreeReferenceOverStrategy({ symbol }), buy,
        journal: jest.fn(), refreshContract: async () => ({}), settings: { stake: 1 },
        round: value => Math.round(value * 100) / 100 });
    [4, 7, 2, 8, 4, 6, 9, 5, 4].forEach((digit, index) => runtime.tick(digit, index + 100, true, symbol));
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ stake: 1, barrier: 2, contractType: 'DIGITOVER', duration: 3 });
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 108 });
    expect(runtime.risk).toMatchObject({ recovery: true, totalLoss: 1, stake: 2.59 });
    [4, 0, 1, 8, 4, 0, 1, 5, 4].forEach((digit, index) => runtime.tick(digit, index + 109, true, symbol));
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ stake: 2.59, barrier: 3, contractType: 'DIGITOVER', duration: 3 });
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: '1.63', sell_price: '4.22', exit_spot_time: 120 });
    expect(runtime.risk).toMatchObject({ recovery: false, totalLoss: 0, stake: 1 });
});

it('uses configured recovery and payout settings, then stops buying at the loss limit', async () => {
    let contractId = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++contractId, buy_price: order.stake } }));
    const onStop = jest.fn();
    const runtime = createMirrorRuntime({ strategy: createThreeReferenceOverStrategy({ symbol, recoveryBarrier: 5, payoutPercent: 50, stopLoss: 2 }),
        buy, onStop, journal: jest.fn(), refreshContract: async () => ({}), settings: { stake: 1 }, round: value => value });
    [4, 7, 2, 8, 4, 6, 9, 5, 4].forEach((digit, index) => runtime.tick(digit, index + 100, true, symbol));
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0' });
    expect(runtime.risk).toMatchObject({ recovery: true, stake: 3, stopped: false });
    [4, 0, 1, 8, 4, 0, 1, 6, 4].forEach((digit, index) => runtime.tick(digit, index + 109, true, symbol));
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ barrier: 5, stake: 3, contractType: 'DIGITOVER', duration: 3 });
    await flush();
    runtime.settle({ contract_id: 2, status: 'lost', profit: '-3', sell_price: '0' });
    expect(onStop).toHaveBeenCalledWith('Stop loss reached');
    expect(runtime.isEnabled()).toBe(false);
    [4, 0, 1, 8, 4, 0, 1, 6, 4].forEach((digit, index) => runtime.tick(digit, index + 118, true, symbol));
    expect(buy).toHaveBeenCalledTimes(2);
});

it('rechecks a fresh reference tick after the loss is confirmed using the configured recovery barrier and stake', async () => {
    let contractId = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++contractId, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createThreeReferenceOverStrategy({ symbol, recoveryBarrier: 3, payoutPercent: 50, recoveryDuration: 6 }),
        buy, journal: jest.fn(), refreshContract: async () => ({}), settings: { stake: 1 }, round: value => value });
    [4, 5, 6, 8, 4, 5, 9, 6, 4].forEach((digit, index) => runtime.tick(digit, index + 100, true, symbol));
    expect(buy).toHaveBeenCalledTimes(1);
    await flush();
    runtime.tick(5, 109, true, symbol, Date.now());
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 109 });
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ symbol, barrier: 3, stake: 3, duration: 6, contractType: 'DIGITOVER' });
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: '1.5', sell_price: '4.5', exit_spot_time: 115 });
});

it.each(['stale', 'historical', 'unverified exit', 'before exit', 'before entry', 'newer tick', 'gap', 'fails recovery threshold'])(
    'does not reuse a %s candidate after settlement', condition => {
        const strategy = createThreeReferenceOverStrategy({ symbol, recoveryBarrier: condition === 'fails recovery threshold' ? 4 : 3 });
        const detector = strategy.createDetector();
        detector.cycles[5] = { phase: 'third', firstDigits: [6, 8, 4], secondDigits: [9, 6, 4] };
        strategy.evaluate(detector, 5, { recovery: false }, symbol, 109, condition !== 'historical', false,
            condition === 'stale' ? Date.now() - 2000 : Date.now());
        if (condition === 'newer tick') strategy.evaluate(detector, 6, {}, symbol, 110, true, false, Date.now());
        if (condition === 'gap') strategy.invalidateLiveTick(detector);
        const outcome = { exitTime: condition === 'unverified exit' ? undefined : condition === 'before exit' ? 110 : 109,
            signal: { timestamp: condition === 'before entry' ? 109 : 108 } };
        expect(strategy.afterSettlement(detector, { recovery: true }, outcome)).toBeNull();
    }
);

it('does not reuse a qualifying reference tick after the stop loss is reached', async () => {
    const buy = jest.fn(async order => ({ buy: { contract_id: 1, buy_price: order.stake } }));
    const onStop = jest.fn();
    const runtime = createMirrorRuntime({ strategy: createThreeReferenceOverStrategy({ symbol, stopLoss: 1 }),
        buy, onStop, journal: jest.fn(), refreshContract: async () => ({}), settings: { stake: 1 }, round: value => value });
    [4, 5, 6, 8, 4, 5, 9, 6, 4].forEach((digit, index) => runtime.tick(digit, index + 100, true, symbol));
    await flush();
    runtime.tick(5, 109, true, symbol, Date.now());
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 109 });
    expect(onStop).toHaveBeenCalledWith('Stop loss reached');
    expect(buy).toHaveBeenCalledTimes(1);
});
