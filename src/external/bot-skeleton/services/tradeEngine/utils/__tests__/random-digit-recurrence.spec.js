import { createRdrsEngine, RDRS_STATES, shuffleReferenceDigits } from '../random-digit-recurrence';

const options = { stake: 1, maxContracts: 10, random: () => 0.5 };
const get = (engine, reference) => engine.trackers.find(item => item.reference === reference);
const feed = (engine, digits) => digits.forEach((digit, i) => engine.tick(digit, i));

it('shuffles ten unique references once and never regenerates them', () => {
    const random = jest.fn(() => 0.5);
    const engine = createRdrsEngine({ ...options, random });
    expect(random).toHaveBeenCalledTimes(9);
    expect([...engine.references].sort((a, b) => a - b)).toEqual([0,1,2,3,4,5,6,7,8,9]);
    feed(engine, [4,7,2,8,4,6,9,3,4]);
    expect(random).toHaveBeenCalledTimes(9);
    expect(() => shuffleReferenceDigits(() => 1)).toThrow();
});

it.each([[7, 'MATCH'], [6, 'DIFFERENT']])('uses stage 2 third digit regardless of comparison %s', (first, comparison) => {
    const onSignal = jest.fn();
    const engine = createRdrsEngine({ ...options, onSignal });
    feed(engine, [4,7,2,8,4,first,9,3]);
    expect(get(engine, 4)).toMatchObject({ state: RDRS_STATES.THIRD, stage1: [7,2,8], stage2: [first,9,3], comparison, barrier: 3 });
    expect(onSignal.mock.calls.some(([signal]) => signal.reference === 4)).toBe(false);
    engine.tick(4, 123);
    expect(onSignal).toHaveBeenCalledWith(expect.objectContaining({ reference: 4, barrier: 3, duration: 3, epoch: 123, comparison }));
});

it('records repeated reference digits in observations without treating the completion tick as another occurrence', () => {
    const engine = createRdrsEngine(options);
    feed(engine, [4,4,4,4]);
    expect(get(engine, 4)).toMatchObject({ state: RDRS_STATES.SECOND, stage1: [4,4,4] });
    feed(engine, [4,4,4,4]);
    expect(get(engine, 4)).toMatchObject({ state: RDRS_STATES.THIRD, stage2: [4,4,4], barrier: 4, comparison: 'MATCH' });
});

it('reserves pending slots, marks blocked signals missed, and rejects stale confirmations', () => {
    const signals = [];
    const engine = createRdrsEngine({ ...options, maxContracts: 1, onSignal: signal => signals.push(signal) });
    const a = get(engine, 0), b = get(engine, 1);
    Object.assign(a, { state: RDRS_STATES.THIRD, barrier: 2, stage1: [1,2,3], stage2: [1,2,2], comparison: 'MATCH' });
    Object.assign(b, { state: RDRS_STATES.THIRD, barrier: 3, stage1: [1,2,3], stage2: [4,5,3], comparison: 'DIFFERENT' });
    engine.tick(0); engine.tick(1);
    expect(signals).toHaveLength(1);
    expect(engine.pendingCount()).toBe(1);
    expect(engine.totals.missed).toBe(1);
    expect(b.state).toBe(RDRS_STATES.FIRST);
    expect(engine.reject(0, signals[0].signalId, 'rejected')).toBe(true);
    expect(engine.confirm(0, signals[0].signalId, 5)).toBe(false);
    expect(engine.totals.rejected).toBe(1);
});

it('settles virtual trades on the third subsequent tick and resets only that tracker', () => {
    const engine = createRdrsEngine({ ...options, virtual: true, virtualPayout: 1.9 });
    const ref = get(engine, 4);
    Object.assign(ref, { state: RDRS_STATES.THIRD, barrier: 3, stage1: [7,2,8], stage2: [6,9,3], comparison: 'DIFFERENT' });
    engine.tick(4); expect(ref.state).toBe(RDRS_STATES.ACTIVE);
    engine.tick(3); engine.tick(8);
    expect(engine.totals.trades).toBe(1); expect(engine.totals.wins).toBe(0);
    engine.tick(5);
    expect(engine.history[0]).toMatchObject({ reference: 4, status: 'won', expiryDigit: 5, barrier: 3, virtual: true });
    expect(ref.state).toBe(RDRS_STATES.FIRST);
    expect(get(engine, 3).state).not.toBe(RDRS_STATES.FIRST);
});

it('records confirmed broker settlement after stop without accepting further signals', () => {
    const signals = [];
    const engine = createRdrsEngine({ ...options, onSignal: signal => signals.push(signal) });
    Object.assign(get(engine, 4), { state: RDRS_STATES.THIRD, barrier: 3, stage1: [7,2,8], stage2: [6,9,3], comparison: 'DIFFERENT' });
    engine.tick(4); const signal = signals[0];
    expect(engine.confirm(4, signal.signalId, 42)).toBe(true);
    engine.stop(); engine.tick(4);
    expect(signals).toHaveLength(1);
    expect(engine.settle(42, { status: 'lost', profit: -1, payout: 0 })).toBe(true);
    expect(engine.settle(42, { status: 'lost', profit: -1, payout: 0 })).toBe(false);
    expect(engine.totals).toMatchObject({ trades: 1, losses: 1, net: -1 });
});

it('resets incomplete observations on a feed interruption but preserves uncertain and active contracts', () => {
    const engine = createRdrsEngine(options);
    Object.assign(get(engine, 0), { state: RDRS_STATES.OBSERVE_FIRST, stage1: [1] });
    Object.assign(get(engine, 1), { state: RDRS_STATES.PURCHASING, signalId: 7 });
    Object.assign(get(engine, 2), { state: RDRS_STATES.ACTIVE, contractId: 8 });
    engine.resetIncomplete();
    expect(get(engine, 0).state).toBe(RDRS_STATES.FIRST);
    expect(get(engine, 1).state).toBe(RDRS_STATES.PURCHASING);
    expect(get(engine, 2).state).toBe(RDRS_STATES.ACTIVE);
});


it('stops new entries at a loss limit while continuing to accept other confirmed settlements', () => {
    const signals = [];
    const engine = createRdrsEngine({ ...options, maxConsecutiveLosses: 1, onSignal: signal => signals.push(signal) });
    for (const digit of [4, 5]) Object.assign(get(engine, digit), { state: RDRS_STATES.THIRD, barrier: 3,
        stage1: [1,2,8], stage2: [6,9,3], comparison: 'DIFFERENT' });
    engine.tick(4); engine.tick(5);
    expect(signals).toHaveLength(2);
    expect(engine.confirm(4, signals[0].signalId, 41)).toBe(true);
    expect(engine.confirm(5, signals[1].signalId, 42)).toBe(true);
    expect(engine.settle(41, { status: 'lost', profit: -1, payout: 0 })).toBe(true);
    expect(engine.isRunning()).toBe(false);
    expect(engine.settle(42, { status: 'won', profit: 0.9, payout: 1.9 })).toBe(true);
    expect(engine.totals).toMatchObject({ trades: 2, wins: 1, losses: 1 });
});

it('preserves an uncertain purchase and stops new entries if the execution adapter fails', () => {
    const engine = createRdrsEngine({ ...options, onSignal: () => { throw new Error('connection interrupted'); } });
    Object.assign(get(engine, 4), { state: RDRS_STATES.THIRD, barrier: 3, stage1: [1,2,8], stage2: [6,9,3], comparison: 'DIFFERENT' });
    engine.tick(4);
    expect(engine.isRunning()).toBe(false);
    expect(get(engine, 4).state).toBe(RDRS_STATES.PURCHASING);
    expect(engine.pendingCount()).toBe(1);
});


it('uses account precision when evaluating the take-profit limit', () => {
    const signals = [];
    const engine = createRdrsEngine({ ...options, takeProfit: 1, round: n => Math.round(n * 100) / 100, onSignal: signal => signals.push(signal) });
    const tracker = get(engine, 4);
    for (let i = 0; i < 10; i++) {
        Object.assign(tracker, { state: RDRS_STATES.THIRD, barrier: 3, stage1: [1,2,8], stage2: [6,9,3], comparison: 'DIFFERENT' });
        engine.tick(4, i);
        expect(engine.confirm(4, signals[i].signalId, i + 1)).toBe(true);
        expect(engine.settle(i + 1, { status: 'won', profit: 0.1, payout: 1.1 })).toBe(true);
    }
    expect(engine.totals.net).toBe(1);
    expect(engine.isRunning()).toBe(false);
});


it.each([1, 2, 3])('observes %i ticks per stage and uses the final second-stage digit as barrier', count => {
    const signals = [];
    const engine = createRdrsEngine({ ...options, observationTicks: count, duration: 5, onSignal: signal => signals.push(signal) });
    const first = [7, 2, 8].slice(0, count);
    const second = [6, 9, 3].slice(0, count);
    feed(engine, [4, ...first, 4, ...second]);
    expect(get(engine, 4)).toMatchObject({ state: RDRS_STATES.THIRD, stage1: first, stage2: second,
        comparison: 'DIFFERENT', barrier: second[count - 1] });
    engine.tick(4);
    expect(signals).toContainEqual(expect.objectContaining({ reference: 4, barrier: second[count - 1], duration: 5 }));
});

it('enforces valid observation length, duration and one active contract for recovery', () => {
    for (const change of [{ observationTicks: 0 }, { observationTicks: 4 }, { observationTicks: 1.5 }, { duration: 0 },
        { duration: 1.5 }, { recovery: true, maxContracts: 2 }])
        expect(() => createRdrsEngine({ ...options, ...change })).toThrow();
});

it('sets each recovery stake from accumulated confirmed losses and resets on win', () => {
    const signals = [];
    const round = value => Math.round(value * 100) / 100;
    const engine = createRdrsEngine({ stake: 1, maxContracts: 1, recovery: true, recoveryPayoutPercent: 9.6, round, onSignal: signal => signals.push(signal) });
    const tracker = get(engine, 4);
    const trade = (id, status, profit, payout) => {
        Object.assign(tracker, { state: RDRS_STATES.THIRD, barrier: 3, stage1: [1], stage2: [3], comparison: 'DIFFERENT' });
        engine.tick(4, id);
        expect(engine.confirm(4, signals[signals.length - 1].signalId, id)).toBe(true);
        expect(engine.settle(id, { status, profit, payout })).toBe(true);
    };
    trade(1, 'lost', -1, 0);
    expect(engine.getNextStake()).toBe(10.42);
    trade(2, 'lost', -10.42, 0);
    expect(engine.getAccumulatedLoss()).toBe(11.42);
    expect(engine.getNextStake()).toBe(118.96);
    trade(3, 'won', 12, 130.96);
    expect(engine.history.map(item => item.stake)).toEqual([1, 10.42, 118.96]);
    expect(engine.getNextStake()).toBe(1);
    expect(engine.getAccumulatedLoss()).toBe(0);
});


it.each([1, 2, 3])('does not filter matching first observations with %i observation ticks', count => {
    const signals = [];
    const engine = createRdrsEngine({ ...options, observationTicks: count, onSignal: signal => signals.push(signal) });
    const first = [7, 2, 8].slice(0, count);
    const second = [7, 9, 3].slice(0, count);
    feed(engine, [4, ...first, 4, ...second, 4]);
    expect(signals).toContainEqual(expect.objectContaining({ reference: 4, comparison: 'MATCH', barrier: second[count - 1] }));
});

it('stops recovery at the configured consecutive loss limit', () => {
    const signals = [];
    const engine = createRdrsEngine({ stake: 1, maxContracts: 1, recovery: true, maxConsecutiveLosses: 2,
        round: n => Math.round(n * 100) / 100, onSignal: signal => signals.push(signal) });
    const tracker = get(engine, 4);
    for (let id = 1; id <= 2; id++) {
        Object.assign(tracker, { state: RDRS_STATES.THIRD, barrier: 3, stage1: [1], stage2: [3], comparison: 'DIFFERENT' });
        engine.tick(4, id);
        const signal = signals[id - 1];
        expect(engine.confirm(4, signal.signalId, id)).toBe(true);
        expect(engine.settle(id, { status: 'lost', profit: -signal.stake, payout: 0 })).toBe(true);
    }
    expect(engine.isRunning()).toBe(false);
    expect(engine.totals.consecutiveLosses).toBe(2);
});


it('records the broker-confirmed buy price in stake statistics and trade history', () => {
    const signals = [];
    const engine = createRdrsEngine({ ...options, onSignal: signal => signals.push(signal) });
    const tracker = get(engine, 4);
    Object.assign(tracker, { state: RDRS_STATES.THIRD, barrier: 3, stage1: [1], stage2: [3], comparison: 'DIFFERENT' });
    engine.tick(4);
    expect(engine.confirm(4, signals[0].signalId, 42, 0.98)).toBe(true);
    expect(engine.totals.stake).toBe(0.98);
    expect(engine.settle(42, { status: 'lost', profit: -0.98, payout: 0 })).toBe(true);
    expect(engine.history[0].stake).toBe(0.98);
});


it('preserves other recurrence observations after a normal Differs win', () => {
    const signals = [];
    const engine = createRdrsEngine({ stake: 1, maxContracts: 1, recovery: true, underRecovery: true, onSignal: signal => signals.push(signal) });
    Object.assign(get(engine, 4), { state: RDRS_STATES.THIRD, barrier: 3, stage1: [1], stage2: [3], comparison: 'DIFFERENT' });
    engine.tick(4); expect(engine.confirm(4, signals[0].signalId, 1)).toBe(true);
    Object.assign(get(engine, 5), { state: RDRS_STATES.SECOND, stage1: [2] });
    expect(engine.settle(1, { status: 'won', profit: 0.1, payout: 1.1 })).toBe(true);
    expect(get(engine, 5)).toMatchObject({ state: RDRS_STATES.SECOND, stage1: [2] });
});


it.each([[undefined, 2.5], [25, 4], [80, 1.25]])('calculates recovery using payout percentage %s', (recoveryPayoutPercent, expected) => {
    const signals = [];
    const engine = createRdrsEngine({ stake: 1, maxContracts: 1, recovery: true, underRecovery: true,
        recoveryPayoutPercent, onSignal: signal => signals.push(signal) });
    Object.assign(get(engine, 4), { state: RDRS_STATES.THIRD, barrier: 3, stage1: [1], stage2: [3], comparison: 'DIFFERENT' });
    engine.tick(4);
    expect(engine.confirm(4, signals[0].signalId, 1)).toBe(true);
    expect(engine.settle(1, { status: 'lost', profit: -1, payout: 0 })).toBe(true);
    expect(engine.getNextStake()).toBeCloseTo(expected);
    engine.recoveryTick(2); engine.recoveryTick(3);
    expect(signals[1]).toMatchObject({ contractType: 'DIGITUNDER', barrier: 7, stake: expected });
});

it.each([0, -1, NaN, Infinity])('rejects invalid recovery payout percentage %s before trading', recoveryPayoutPercent => {
    expect(() => createRdrsEngine({ stake: 1, recovery: true, recoveryPayoutPercent })).toThrow('Recovery payout percentage');
});


it.each([
    [1, Number.MIN_VALUE],
    [1, 1e-308],
    [0.01, 1000],
])('rejects a payout that produces an unusable initial recovery stake (stake %s, payout %s)', (stake, recoveryPayoutPercent) => {
    const onSignal = jest.fn();
    expect(() => createRdrsEngine({ stake, recovery: true, recoveryPayoutPercent, onSignal,
        round: value => Number(value.toFixed(2)) })).toThrow('Recovery payout percentage');
    expect(onSignal).not.toHaveBeenCalled();
});

it('still accepts and applies a small representable recovery stake', () => {
    const signals = [];
    const engine = createRdrsEngine({ stake: 0.01, recovery: true, underRecovery: true, recoveryPayoutPercent: 100,
        round: value => Number(value.toFixed(2)), onSignal: signal => signals.push(signal) });
    Object.assign(get(engine, 4), { state: RDRS_STATES.THIRD, barrier: 3, stage1: [1], stage2: [3], comparison: 'DIFFERENT' });
    engine.tick(4);
    expect(engine.confirm(4, signals[0].signalId, 1)).toBe(true);
    expect(engine.settle(1, { status: 'lost', profit: -0.01, payout: 0 })).toBe(true);
    engine.recoveryTick(1); engine.recoveryTick(2);
    expect(signals[1].stake).toBe(0.01);
});
