import { createLastTwoHighUnderEightStrategy } from '../last-two-high-under-eight';
import { createMirrorRuntime } from '../mirror-runtime';

const symbols = ['1HZ10V', 'R_10'];
const create = () => createLastTwoHighUnderEightStrategy({ symbols });
const round = value => Math.round(value * 100) / 100;
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('uses the configured duration for the Under contract', () => {
    const rule = createLastTwoHighUnderEightStrategy({ symbols, count: 2, barrier: 5, duration: 4 });
    const detector = rule.createDetector();
    rule.evaluate(detector, 8, {}, '1HZ10V');
    expect(rule.evaluate(detector, 9, {}, '1HZ10V')).toMatchObject({ contractType: 'DIGITUNDER', barrier: 5, duration: 4 });
    expect(() => createLastTwoHighUnderEightStrategy({ symbols, duration: 0 })).toThrow('between 1 and 10 ticks');
});

it('passes the chosen duration to the Under purchase request', () => {
    const buy = jest.fn(() => new Promise(() => {}));
    const runtime = createMirrorRuntime({ strategy: createLastTwoHighUnderEightStrategy({ symbols, duration: 4 }),
        buy, journal: jest.fn(), refreshContract: jest.fn(), settings: { stake: 1 } });
    runtime.tick(8, 1, true, '1HZ10V', Date.now(), 2);
    runtime.tick(9, 2, true, '1HZ10V', Date.now(), 2);
    expect(buy).toHaveBeenCalledWith(expect.objectContaining({ barrier: 8, contractType: 'DIGITUNDER', duration: 4 }));
});

it('trades Under 8 only when both of the latest two digits are 8 or 9', () => {
    for (let previousDigit = 0; previousDigit < 10; previousDigit += 1) {
        for (let currentDigit = 0; currentDigit < 10; currentDigit += 1) {
            const strategy = create();
            const detector = strategy.createDetector();
            strategy.evaluate(detector, previousDigit, {}, '1HZ10V');
            const signal = strategy.evaluate(detector, currentDigit, {}, '1HZ10V', 2, true, true, Date.now(), 2);
            if (previousDigit > 7 && currentDigit > 7) {
                expect(signal).toMatchObject({
                    previousDigit,
                    currentDigit,
                    contractType: 'DIGITUNDER',
                    barrier: 8,
                    duration: 1,
                });
            } else {
                expect(signal).toBeNull();
            }
        }
    }
});

it('uses a configurable consecutive count and barrier independently on each market', () => {
    const strategy = createLastTwoHighUnderEightStrategy({ symbols, count: 3, barrier: 5 });
    const detector = strategy.createDetector();
    expect(strategy.evaluate(detector, 8, {}, '1HZ10V')).toBeNull();
    expect(strategy.evaluate(detector, 9, {}, 'R_10')).toBeNull();
    expect(strategy.evaluate(detector, 9, {}, '1HZ10V')).toBeNull();
    expect(strategy.evaluate(detector, 7, {}, '1HZ10V')).toBeNull();
    expect(strategy.evaluate(detector, 8, {}, '1HZ10V')).toBeNull();
    expect(strategy.evaluate(detector, 9, {}, '1HZ10V')).toBeNull();
    const signal = strategy.evaluate(detector, 8, {}, '1HZ10V', 3, true, true, Date.now(), 2);
    expect(signal).toMatchObject({ highCount: 3, barrier: 5, contractType: 'DIGITUNDER', duration: 1 });
    const risk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(risk, { signal, exitSpot: '100.05', result: 'lost', profit: -1 }, round);
    expect(risk.losses).toBe(1);
});

it.each([[0, 8], [1.5, 8], [1001, 8], [2, 0], [2, 10], [2, 4.5]])(
    'rejects invalid count %s or barrier %s', (count, barrier) => {
        expect(() => createLastTwoHighUnderEightStrategy({ symbols, count, barrier })).toThrow();
    }
);

it('trades the latest fresh signal after settlement without mixing market feeds', async () => {
    let contractId = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++contractId, buy_price: order.stake, payout: 1.1 } }));
    const events = [];
    const runtime = createMirrorRuntime({
        strategy: create(),
        buy,
        journal: event => events.push(event),
        refreshContract: async () => ({}),
        round,
        settings: { stake: 1 },
    });

    runtime.tick(8, 1, true, '1HZ10V', Date.now(), 2);
    runtime.tick(8, 1, true, 'R_10', Date.now(), 2);
    runtime.tick(9, 3, true, 'R_10', Date.now(), 2);
    await flush();

    expect(buy).toHaveBeenCalledWith(expect.objectContaining({
        symbol: 'R_10',
        contractType: 'DIGITUNDER',
        barrier: 8,
        duration: 1,
        stake: 1,
    }));

    runtime.tick(9, 2, true, '1HZ10V', Date.now(), 2);
    runtime.tick(1, 5, true, 'R_10', Date.now(), 2);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1', exit_spot: '100.07' });
    await flush();

    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({
        symbol: '1HZ10V',
        contractType: 'DIGITUNDER',
        barrier: 8,
        duration: 1,
    });
    expect(events.find(event => event.type === 'signal' && event.symbol === '1HZ10V')).toMatchObject({
        previousDigit: 8, currentDigit: 9, status: 'submitted',
    });
});

it.each(['new low digit', 'stale signal', 'gap on market'])('does not trade a busy signal invalidated by %s', async reason => {
    const buy = jest.fn(async order => ({ buy: { contract_id: 1, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal: jest.fn(), refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    const now = Date.now();
    runtime.tick(8, 1, true, 'R_10', now, 2);
    runtime.tick(9, 3, true, 'R_10', now, 2);
    await flush();
    const signalTime = reason === 'stale signal' ? Date.now() - 1000 : Date.now();
    runtime.tick(8, 1, true, '1HZ10V', signalTime, 2);
    runtime.tick(9, 2, true, '1HZ10V', signalTime, 2);
    if (reason === 'new low digit') runtime.tick(7, 3, true, '1HZ10V', Date.now(), 2);
    if (reason === 'gap on market') runtime.clearPendingTick('1HZ10V');
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1', exit_spot: '100.07' });
    expect(buy).toHaveBeenCalledTimes(1);
});

it('retains a fresh signal on one market when another market has a gap', async () => {
    let contractId = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++contractId, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal: jest.fn(), refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    runtime.tick(8, 1, true, 'R_10', Date.now(), 2);
    runtime.tick(9, 3, true, 'R_10', Date.now(), 2);
    await flush();
    runtime.tick(8, 1, true, '1HZ10V', Date.now(), 2);
    runtime.tick(9, 2, true, '1HZ10V', Date.now(), 2);
    runtime.clearPendingTick('R_10');
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1', exit_spot: '100.07' });
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ symbol: '1HZ10V', barrier: 8 });
});

it('selects the most recent eligible market when several signals arrive while busy', async () => {
    let contractId = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++contractId, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal: jest.fn(), refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    runtime.tick(8, 1, true, 'R_10', Date.now(), 2);
    runtime.tick(9, 3, true, 'R_10', Date.now(), 2);
    await flush();
    runtime.tick(8, 1, true, '1HZ10V', Date.now(), 2);
    runtime.tick(9, 2, true, '1HZ10V', Date.now(), 2);
    runtime.tick(8, 5, true, 'R_10', Date.now(), 2);
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.1', sell_price: '1.1', exit_spot: '100.07' });
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ symbol: 'R_10', barrier: 8 });
});

it.each([
    [7, 'won', 0.1],
    [8, 'lost', -1],
])('records a settlement digit of %i as %s for Under 8', (digit, result, profit) => {
    const strategy = create();
    const risk = strategy.createRisk({ stake: 1 });
    strategy.recordPurchase(risk);
    strategy.applySettlement(risk, {
        signal: { pipSize: 2 },
        exitSpot: `100.${String(digit).padStart(2, '0')}`,
        result,
        profit,
    }, round);
    expect(strategy.statistics(risk)).toMatchObject({
        trades: 1,
        wins: result === 'won' ? 1 : 0,
        losses: result === 'lost' ? 1 : 0,
        profit,
    });
});
