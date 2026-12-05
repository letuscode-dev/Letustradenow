import { createDigitRecurrenceCountdownStrategy } from '../digit-recurrence-countdown';
import { createMirrorRuntime } from '../mirror-runtime';
import { createMirrorBotSession } from '../mirror-bot-session';

const round = value => Math.round(value * 100) / 100;
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const create = () => createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V' });

it('counts the exact ticks between appearances and independently schedules all ten digits', () => {
    for (let target = 0; target < 10; target++) {
        const strategy = create();
        const detector = strategy.createDetector();
        const other = (target + 1) % 10;
        const evaluate = digit => strategy.evaluate(detector, digit, {}, '1HZ25V');
        expect(evaluate(target)).toEqual([]);
        expect(evaluate(other)).toEqual([]);
        expect(evaluate(other)).toEqual([]);
        expect(evaluate(target).some(signal => signal.barrier === target)).toBe(false);
        expect(evaluate(other).some(signal => signal.barrier === target)).toBe(false);
        expect(evaluate(other).some(signal => signal.barrier === target)).toBe(false);
        expect(evaluate(other)).toEqual(expect.arrayContaining([
            expect.objectContaining({ barrier: target, elapsed: 3, contractType: 'DIGITDIFF' }),
        ]));
    }
});

it('keeps earlier countdowns for the same digit and produces every simultaneous signal', () => {
    const strategy = create();
    const detector = strategy.createDetector();
    const results = [3, 1, 3, 3, 1].map(digit => strategy.evaluate(detector, digit, {}, '1HZ25V'));
    expect(results[4].map(signal => [signal.barrier, signal.elapsed])).toEqual([[3, 2], [3, 1]]);
    expect(strategy.evaluate(detector, 4, {}, 'R_10')).toEqual([]);
    expect(detector.index).toBe(4);
});

it('sends all simultaneous countdown trades and retains early out-of-order settlements', async () => {
    const pending = [];
    const buy = jest.fn(order => new Promise(resolve => pending.push({ order, resolve })));
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal: jest.fn(), refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    [3, 4, 8, 3, 9, 9, 7].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V'));
    expect(buy.mock.calls.map(([order]) => order.barrier)).toEqual([3, 9]);
    expect(runtime.pendingBuys()).toBe(2);
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    runtime.settle({ contract_id: 2, status: 'won', profit: 0.1, sell_price: 1.1 });
    pending[1].resolve({ buy: { contract_id: 2, buy_price: 1 } });
    await flush();
    expect(runtime.risk.totalProfit).toBe(0);
    pending[0].resolve({ buy: { contract_id: 1, buy_price: 1 } });
    await flush();
    expect(runtime.tracker.active.size).toBe(0);
    expect(runtime.risk).toMatchObject({ totalProfit: -0.9, stake: 1 });
    expect(runtime.tracker.settled.has('1')).toBe(true);
    expect(runtime.tracker.settled.has('2')).toBe(true);
});

it('retains another purchase settlement when one simultaneous purchase is rejected', async () => {
    const pending = [];
    const buy = jest.fn(() => new Promise((resolve, reject) => pending.push({ resolve, reject })));
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal: jest.fn(), refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    [3, 4, 8, 3, 9, 9, 7].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V'));
    runtime.settle({ contract_id: 2, status: 'won', profit: 0.1, sell_price: 1.1 });
    pending[0].reject(new Error('Purchase rejected'));
    await flush();
    expect(runtime.isEnabled()).toBe(false);
    pending[1].resolve({ buy: { contract_id: 2, buy_price: 1 } });
    await flush();
    expect(runtime.tracker.settled.has('2')).toBe(true);
    expect(runtime.risk.totalProfit).toBe(0.1);
});

it('does not submit countdowns that expire while paused or from historical ticks', () => {
    const buy = jest.fn();
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal: jest.fn(), refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    runtime.pauseExecution();
    [3, 1, 3, 3, 1].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V'));
    runtime.resumeExecution();
    expect(buy).not.toHaveBeenCalled();
    [7, 8, 7, 1, 2].forEach((digit, index) => runtime.tick(digit, index + 5, false, '1HZ25V'));
    expect(buy).not.toHaveBeenCalled();
});

it('sends one-tick Differs contracts on the selected market for concurrent deadlines', async () => {
    const listeners = new Set();
    let id = 0;
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(100, 3);
            if (request.buy) return { buy: { contract_id: ++id, buy_price: request.price } };
            return {};
        }) };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy: create(), journal: jest.fn(), onStop: jest.fn(), round });
    const emit = data => listeners.forEach(listener => listener({ data }));
    await session.attach();
    [4, 8, 3, 9, 9, 7].forEach((digit, index) => emit(tick(101 + index, digit)));
    const buys = api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(2);
    expect(buys.map(item => item.parameters)).toEqual([
        expect.objectContaining({ contract_type: 'DIGITDIFF', underlying_symbol: '1HZ25V', duration: 1, duration_unit: 't', barrier: '3' }),
        expect.objectContaining({ contract_type: 'DIGITDIFF', underlying_symbol: '1HZ25V', duration: 1, duration_unit: 't', barrier: '9' }),
    ]);
    await flush();
    for (const contract_id of [1, 2]) emit({ msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id, status: 'won', profit: 0.1, sell_price: 1.1 } });
    session.stop();
    expect(session.isCleaned()).toBe(true);
});
