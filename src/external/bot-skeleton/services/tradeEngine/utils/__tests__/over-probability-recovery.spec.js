import { createMirrorRuntime } from '../mirror-runtime';
import { createOverProbabilityRecoveryStrategy } from '../over-probability-recovery';

const symbol = '1HZ75V';
const round = n => Math.round(n * 100) / 100;
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('uses the default 70% entry threshold over the full 15-tick window', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol });
    const detector = strategy.createDetector();
    const risk = strategy.createRisk({ stake: 1 });
    for (const digit of [0, 0, 0, 0, 0, 3, 3, 3, 3, 3, 3, 3, 5, 5]) {
        expect(strategy.evaluate(detector, digit, risk, symbol)).toBeNull();
    }
    expect(strategy.evaluate(detector, 5, risk, symbol)).toBeNull(); // 10/15 is below 70%.
    expect(strategy.evaluate(detector, 5, risk, symbol)).toMatchObject({ barrier: 2, duration: 1,
        contractType: 'DIGITOVER', probability: 1100 / 15, threshold: 70 });
    for (let index = 0; index < 4; index += 1) strategy.evaluate(detector, 0, risk, symbol);
    expect(strategy.evaluate(detector, 0, risk, symbol)).toBeNull();
});

it('uses Over 3 and the 70% threshold by default after a loss', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol });
    const detector = strategy.createDetector();
    const risk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    for (const digit of [0, 0, 0, 0, 0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]) {
        expect(strategy.evaluate(detector, digit, risk, symbol)).toBeNull();
    }
    expect(strategy.evaluate(detector, 4, risk, symbol)).toMatchObject({ barrier: 3, threshold: 70,
        probability: 1100 / 15, recovery: true, duration: 1 });
});

it('uses Over 4 only after loss, waits for its threshold and repeats recovery after another loss', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, windowSize: 4, entryThreshold: 75, recoveryThreshold: 50, recoveryBarrier: 4 });
    const detector = strategy.createDetector();
    const risk = strategy.createRisk({ stake: 2 });
    const feed = digit => strategy.evaluate(detector, digit, risk, symbol);
    [0, 3, 4].forEach(feed);
    expect(feed(5)).toMatchObject({ barrier: 2, probability: 75, recoveryPercent: 25 });
    strategy.applySettlement(risk, { result: 'lost', profit: -2 }, round);
    expect(feed(0)).toBeNull();
    expect(feed(6)).toMatchObject({ barrier: 4, probability: 50, recovery: true });
    strategy.applySettlement(risk, { result: 'lost', profit: -2 }, round);
    expect(feed(7)).toMatchObject({ barrier: 4, recovery: true });
    strategy.applySettlement(risk, { result: 'won', profit: 4 }, round);
    expect(risk.stake).toBe(2);
    expect(feed(8)).toMatchObject({ barrier: 2, recovery: false });
});

it.each([[0, 60, 50], [1001, 60, 50], [15, -1, 50], [15, 60, 101], [15, '', 50]])(
    'rejects invalid window or percentage settings', (windowSize, entryThreshold, recoveryThreshold) => {
        expect(() => createOverProbabilityRecoveryStrategy({ symbol, windowSize, entryThreshold, recoveryThreshold })).toThrow();
    }
);

it('calculates both configurable Over barriers and sends the configured tick duration', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, windowSize: 4, entryThreshold: 75,
        recoveryThreshold: 50, duration: 3, entryBarrier: 1, recoveryBarrier: 6 });
    const detector = strategy.createDetector();
    const risk = strategy.createRisk({ stake: 1 });
    const feed = digit => strategy.evaluate(detector, digit, risk, symbol);
    [0, 2, 6].forEach(feed);
    expect(feed(7)).toMatchObject({ contractType: 'DIGITOVER', barrier: 1, duration: 3,
        probability: 75, entryPercent: 75, recoveryPercent: 25 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(feed(0)).toBeNull();
    expect(feed(8)).toMatchObject({ barrier: 6, duration: 3, probability: 50, recovery: true });
});

it('matches an independent rolling-window calculation for every entry and recovery barrier', () => {
    for (let entryBarrier = 0; entryBarrier <= 8; entryBarrier += 1) {
        for (let recoveryBarrier = 0; recoveryBarrier <= 8; recoveryBarrier += 1) {
            for (const windowSize of [1, 5, 15]) {
                const strategy = createOverProbabilityRecoveryStrategy({ symbol, entryBarrier, recoveryBarrier, windowSize,
                    entryThreshold: 60, recoveryThreshold: 50, duration: 7 });
                const detector = strategy.createDetector();
                const risk = strategy.createRisk({ stake: 1 });
                const recent = [];
                for (let index = 0; index < 30; index += 1) {
                    const digit = (index * 7 + entryBarrier + recoveryBarrier) % 10;
                    recent.push(digit);
                    if (recent.length > windowSize) recent.shift();
                    risk.recovery = index % 2 === 1;
                    const signal = strategy.evaluate(detector, digit, risk, symbol);
                    const entryPercent = recent.filter(value => value > entryBarrier).length * 100 / windowSize;
                    const recoveryPercent = recent.filter(value => value > recoveryBarrier).length * 100 / windowSize;
                    const expectedPercent = risk.recovery ? recoveryPercent : entryPercent;
                    const threshold = risk.recovery ? 50 : 60;
                    if (recent.length < windowSize || expectedPercent < threshold) expect(signal).toBeNull();
                    else expect(signal).toMatchObject({
                        barrier: risk.recovery ? recoveryBarrier : entryBarrier,
                        duration: 7, entryPercent, recoveryPercent, probability: expectedPercent, threshold,
                    });
                }
            }
        }
    }
});

it('reports the actual configured thresholds, barriers, window, duration, payout and limits', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, windowSize: 2, entryBarrier: 1, recoveryBarrier: 6,
        entryThreshold: 50, recoveryThreshold: 75, duration: 3, payoutPercent: 80, stopLoss: 10, takeProfit: 5 });
    const detector = strategy.createDetector();
    const risk = strategy.createRisk({ stake: 2 });
    strategy.evaluate(detector, 2, risk, symbol);
    const signal = strategy.evaluate(detector, 7, risk, symbol);
    const journal = strategy.formatJournal({ ...signal, type: 'signal', status: 'submitted', symbol, stake: 2 }, 'USD').message;
    for (const value of ['Entry Over 1: 100.00% (minimum 50%)', 'Recovery Over 6: 50.00% (minimum 75%)',
        'Window: 2 ticks', 'Duration: 3 ticks', 'Stake: 2 USD', 'net payout: 80%', 'Stop loss: 10', 'Take profit: 5']) {
        expect(journal).toContain(value);
    }
});

it.each([
    ['duration', 0], ['duration', 11], ['duration', 1.5], ['duration', null],
    ['entryBarrier', -1], ['entryBarrier', 9], ['entryBarrier', 1.5],
    ['recoveryBarrier', -1], ['recoveryBarrier', 9], ['recoveryBarrier', ''],
])('rejects invalid %s value %s', (name, value) => {
    expect(() => createOverProbabilityRecoveryStrategy({ symbol, [name]: value })).toThrow();
});

it('sizes recovery from cumulative confirmed losses and actual wins using the configured net payout', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, payoutPercent: 50 });
    const risk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk).toMatchObject({ totalLoss: 1, stake: 3, recovery: true });
    strategy.applySettlement(risk, { result: 'lost', profit: -3 }, round);
    expect(risk).toMatchObject({ totalLoss: 4, stake: 9, recovery: true });
    strategy.applySettlement(risk, { result: 'won', profit: 1 }, round);
    expect(risk).toMatchObject({ totalLoss: 3, stake: 7, recovery: true });
    strategy.applySettlement(risk, { result: 'won', profit: 3.5 }, round);
    expect(risk).toMatchObject({ totalLoss: 0, stake: 1, recovery: false });
});

it('rounds the next stake using account precision and resets on a complete recovery', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, payoutPercent: 60 });
    const risk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk.stake).toBe(2.67);
    strategy.applySettlement(risk, { result: 'won', profit: 1.6 }, round);
    expect(risk).toMatchObject({ totalLoss: 0, stake: 1, recovery: false });
});

it('uses the default 63 percent net payout when sizing recovery', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol });
    const risk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk).toMatchObject({ totalLoss: 1, stake: 2.59, recovery: true });
});

it('checks stop loss and take profit against cumulative session profit, not recovery debt', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, stopLoss: 2, takeProfit: 3 });
    const risk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(risk, { result: 'won', profit: 2 }, round);
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk).toMatchObject({ totalProfit: 1, totalLoss: 1, stopped: false });
    strategy.applySettlement(risk, { result: 'won', profit: 2 }, round);
    expect(risk).toMatchObject({ totalProfit: 3, totalLoss: 0, stopped: true, stopReason: 'Take profit reached' });
});

it('keeps zero stop loss and take profit disabled', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, stopLoss: 0, takeProfit: 0 });
    const risk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(risk, { result: 'lost', profit: -10 }, round);
    expect(risk.stopped).toBe(false);
    strategy.applySettlement(risk, { result: 'won', profit: 20 }, round);
    expect(risk.stopped).toBe(false);
});

it.each([
    ['stopLoss', -1], ['takeProfit', -1], ['stopLoss', null], ['takeProfit', ''], ['stopLoss', Infinity], ['takeProfit', true],
])('rejects invalid %s limit %s', (name, value) => {
    expect(() => createOverProbabilityRecoveryStrategy({ symbol, [name]: value })).toThrow();
});

it.each([
    ['stop loss', { stopLoss: 1 }, 'lost', -1, 0, 'Stop loss reached'],
    ['take profit', { takeProfit: 1 }, 'won', 1, 2, 'Take profit reached'],
])('stops on the %s boundary before submitting a fresh signal', async (_label, limits, status, profit, sellPrice, reason) => {
    const buy = jest.fn(async order => ({ buy: { contract_id: 1, buy_price: order.stake } }));
    const onStop = jest.fn();
    const runtime = createMirrorRuntime({ strategy: createOverProbabilityRecoveryStrategy({ symbol, windowSize: 2, entryThreshold: 0, recoveryThreshold: 0, ...limits }),
        buy, journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 }, onStop });
    runtime.tick(5, 100, true, symbol, Date.now());
    runtime.tick(6, 101, true, symbol, Date.now());
    await flush();
    runtime.tick(7, 102, true, symbol, Date.now());
    runtime.settle({ contract_id: 1, status, profit, sell_price: sellPrice, exit_spot_time: 102 });
    expect(runtime.isEnabled()).toBe(false);
    expect(onStop).toHaveBeenCalledWith(reason);
    runtime.tick(8, 103, true, symbol, Date.now());
    expect(buy).toHaveBeenCalledTimes(1);
});

it.each([0, -1, '', null, true, Infinity, 'abc'])('rejects an invalid net payout percentage %s', payoutPercent => {
    expect(() => createOverProbabilityRecoveryStrategy({ symbol, payoutPercent })).toThrow('payout');
});

it('stops rather than using a non-finite recovery stake', () => {
    const strategy = createOverProbabilityRecoveryStrategy({ symbol, payoutPercent: 100 });
    const risk = strategy.createRisk({ stake: 1 });
    expect(() => strategy.applySettlement(risk, { result: 'lost', profit: -Number.MAX_VALUE }, value => value)).toThrow('recovery stake');
});

it('does not place a recovery order until the entry loss is confirmed and the recovery threshold is met', async () => {
    let id = 0;
    const buy = jest.fn(async request => ({ buy: { contract_id: ++id, buy_price: request.stake } }));
    const runtime = createMirrorRuntime({ strategy: createOverProbabilityRecoveryStrategy({ symbol, windowSize: 4, entryThreshold: 75, recoveryThreshold: 50, recoveryBarrier: 4, payoutPercent: 95 }),
        buy, journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [0, 3, 4, 5].forEach((digit, index) => runtime.tick(digit, index, true, symbol));
    await flush();
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ symbol, contractType: 'DIGITOVER', barrier: 2, duration: 1, stake: 1 });
    runtime.tick(0, 4, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    runtime.tick(0, 5, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(6, 6, true, symbol);
    await flush();
    expect(buy.mock.calls[1][0]).toMatchObject({ symbol, contractType: 'DIGITOVER', barrier: 4, duration: 1, stake: 2.05 });
});

it('rechecks the latest exit tick in recovery mode as soon as the loss is confirmed', async () => {
    let id = 0;
    const buy = jest.fn(async request => ({ buy: { contract_id: ++id, buy_price: request.stake } }));
    const runtime = createMirrorRuntime({ strategy: createOverProbabilityRecoveryStrategy({ symbol, windowSize: 4, entryThreshold: 75, recoveryThreshold: 50, recoveryBarrier: 4, payoutPercent: 95 }),
        buy, journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [0, 3, 5, 6].forEach((digit, index) => runtime.tick(digit, 100 + index, true, symbol, Date.now()));
    await flush();
    expect(buy.mock.calls[0][0]).toMatchObject({ barrier: 2 });
    runtime.tick(5, 104, true, symbol, Date.now());
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0, exit_spot_time: 104 });
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITOVER', barrier: 4, duration: 1, stake: 2.05 });
});

it.each(['stale', 'historical', 'unverified exit', 'exit tick not received', 'gap'])('waits for a live tick after a %s settlement candidate', async reason => {
    const buy = jest.fn(async request => ({ buy: { contract_id: 1, buy_price: request.stake } }));
    const runtime = createMirrorRuntime({ strategy: createOverProbabilityRecoveryStrategy({ symbol, windowSize: 4, entryThreshold: 75, recoveryThreshold: 50, recoveryBarrier: 4 }),
        buy, journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [0, 3, 5, 6].forEach((digit, index) => runtime.tick(digit, 100 + index, true, symbol, Date.now()));
    await flush();
    runtime.tick(5, 104, reason !== 'historical', symbol, Date.now() - (reason === 'stale' ? 1000 : 0));
    if (reason === 'gap') runtime.clearPendingTick(symbol);
    const settlement = { contract_id: 1, status: 'lost', profit: -1, sell_price: 0,
        ...(reason === 'unverified exit' ? {} : { exit_spot_time: reason === 'exit tick not received' ? 105 : 104 }) };
    runtime.settle(settlement);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(5, 106, true, symbol, Date.now());
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ barrier: 4 });
});
