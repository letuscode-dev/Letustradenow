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

it('submits only the first of three simultaneous signals while the purchase is pending', async () => {
    let confirm;
    const buy = jest.fn(() => new Promise(resolve => { confirm = resolve; }));
    const journal = jest.fn();
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal, refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    [1, 0, 0, 1, 0, 0].forEach((digit, index) => runtime.tick(digit, index, false, '1HZ25V'));
    runtime.tick(0, 6, true, '1HZ25V');
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0].barrier).toBe(1);
    expect(runtime.pendingBuys()).toBe(1);
    expect(runtime.queuedSignals()).toBe(0);
    expect(journal.mock.calls.filter(([event]) => event.type === 'signal' && event.status === 'skipped')).toHaveLength(2);
    confirm({ buy: { contract_id: 1, buy_price: 1 } });
    await flush();
    expect(runtime.tracker.active.size).toBe(1);
    runtime.settle({ contract_id: 1, status: 'won', profit: 0.1, sell_price: 1.1 });
    expect(buy).toHaveBeenCalledTimes(1);
    expect(runtime.queuedSignals()).toBe(0);
});

it('continues tracking digits while a contract is open and waits for a new countdown after settlement', async () => {
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal: jest.fn(), refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    [3, 4, 8, 3, 9, 9, 7].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V'));
    expect(buy.mock.calls.map(([order]) => order.barrier)).toEqual([3]);
    await flush();
    runtime.tick(3, 7, true, '1HZ25V');
    runtime.tick(4, 8, true, '1HZ25V');
    [8, 7, 2].forEach((digit, index) => runtime.tick(digit, index + 9, true, '1HZ25V'));
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(2, 12, true, '1HZ25V');
    runtime.tick(0, 13, true, '1HZ25V');
    expect(buy.mock.calls.map(([order]) => order.barrier)).toEqual([3, 2]);
});

it('stops without retrying other simultaneous signals if a purchase is rejected', async () => {
    let reject;
    const buy = jest.fn(() => new Promise((_, fail) => { reject = fail; }));
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal: jest.fn(), refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    [3, 4, 8, 3, 9, 9, 7].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V'));
    expect(buy).toHaveBeenCalledTimes(1);
    reject(new Error('Purchase rejected'));
    await flush();
    expect(runtime.isEnabled()).toBe(false);
    expect(runtime.queuedSignals()).toBe(0);
    expect(buy).toHaveBeenCalledTimes(1);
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

it('restarts countdowns after disconnecting from a market without a fixed tick interval', async () => {
    const oldListeners = new Set();
    const newListeners = new Set();
    let close;
    const oldConnection = { readyState: 1, addEventListener: (_event, handler) => { close = handler; }, removeEventListener: jest.fn() };
    const newConnection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: 'frxEURUSD', epoch, quote: 1 + digit / 100, pip_size: 2 } });
    const api = { connection: oldConnection,
        onMessage: () => {
            const listeners = api.connection === oldConnection ? oldListeners : newListeners;
            return { subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } };
        },
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return api.connection === oldConnection ? tick(100, 3) : tick(103, 9);
            if (request.buy) return { buy: { contract_id: 1, buy_price: request.price } };
            return {};
        }) };
    const journal = jest.fn();
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, symbols: ['frxEURUSD'] }, strategy: createDigitRecurrenceCountdownStrategy({ symbol: 'frxEURUSD' }),
        journal, onStop: jest.fn(), round });
    const emit = (listeners, data) => listeners.forEach(listener => listener({ data }));
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    await session.attach();
    emit(oldListeners, tick(101, 4));
    emit(oldListeners, tick(102, 3));
    close();
    emit(oldListeners, tick(103, 8));
    api.connection = newConnection;
    await session.attach();
    emit(newListeners, tick(104, 5));
    expect(buys()).toHaveLength(0);
    expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'countdown_reset', symbol: 'frxEURUSD' }));
    emit(newListeners, tick(105, 8));
    emit(newListeners, tick(106, 7));
    emit(newListeners, tick(107, 6));
    expect(buys()).toHaveLength(0);
    emit(newListeners, tick(108, 9));
    emit(newListeners, tick(109, 2));
    emit(newListeners, tick(110, 4));
    emit(newListeners, tick(111, 1));
    emit(newListeners, tick(112, 0));
    emit(newListeners, tick(113, 6));
    expect(buys()).toHaveLength(1);
    expect(buys()[0].parameters).toMatchObject({ contract_type: 'DIGITDIFF', barrier: '9', underlying_symbol: 'frxEURUSD' });
    await flush();
    emit(newListeners, { msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id: 1, status: 'won', profit: 0.1, sell_price: 1.1 } });
    session.stop();
});

it('restores missing fixed-interval ticks and preserves countdowns after reconnecting', async () => {
    const oldListeners = new Set();
    const newListeners = new Set();
    let close;
    const oldConnection = { readyState: 1, addEventListener: (_event, handler) => { close = handler; }, removeEventListener: jest.fn() };
    const newConnection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: oldConnection,
        onMessage: () => {
            const listeners = api.connection === oldConnection ? oldListeners : newListeners;
            return { subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } };
        },
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks_history) return { history: { times: [103], prices: [100.05] }, pip_size: 2 };
            if (request.ticks) return api.connection === oldConnection ? tick(100, 3) : tick(104, 6);
            if (request.buy) return { buy: { contract_id: 1, buy_price: request.price } };
            return {};
        }) };
    const journal = jest.fn();
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy: create(), journal, onStop: jest.fn(), round });
    const emit = (listeners, data) => listeners.forEach(listener => listener({ data }));
    await session.attach();
    emit(oldListeners, tick(101, 4));
    emit(oldListeners, tick(102, 3));
    close();
    api.connection = newConnection;
    await session.attach();
    const buys = api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(1);
    expect(buys[0].parameters).toMatchObject({ contract_type: 'DIGITDIFF', barrier: '3', underlying_symbol: '1HZ25V' });
    expect(journal).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'countdown_reset' }));
    await flush();
    emit(newListeners, { msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id: 1, status: 'won', profit: 0.1, sell_price: 1.1 } });
    session.stop();
});

it('sends only one one-tick Differs contract on the selected market for simultaneous deadlines', async () => {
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
    expect(buys).toHaveLength(1);
    expect(buys[0].parameters).toEqual(expect.objectContaining({ contract_type: 'DIGITDIFF', underlying_symbol: '1HZ25V', duration: 1, duration_unit: 't', barrier: '3' }));
    await flush();
    emit({ msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id: 1, status: 'won', profit: 0.1, sell_price: 1.1 } });
    expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    session.stop();
    expect(session.isCleaned()).toBe(true);
});
