import { createDigitRecurrenceCountdownStrategy } from '../digit-recurrence-countdown';
import { createMirrorRuntime } from '../mirror-runtime';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorStream } from '../mirror-stream';

const round = value => Math.round(value * 100) / 100;
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const create = () => createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V', recoveryEnabled: 0 });

it('uses the default two-below-five condition and payout until the loss is fully recovered', () => {
    const strategy = createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V' });
    const risk = strategy.createRisk({ stake: 1 });
    const detector = strategy.createDetector();
    strategy.applySettlement(risk, { result: 'lost', profit: -1, signal: { contractType: 'DIGITDIFF' } }, round);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 1, stake: 1.59 });
    expect(strategy.evaluate(detector, 7, risk, '1HZ25V')).toEqual([]);
    expect(strategy.evaluate(detector, 4, risk, '1HZ25V')).toEqual([]);
    const first = strategy.evaluate(detector, 3, risk, '1HZ25V')[0];
    expect(first).toMatchObject({ contractType: 'DIGITOVER', barrier: 3, duration: 1, recovery: true });
    strategy.evaluate(detector, 9, risk, '1HZ25V', 1, true, false);
    strategy.evaluate(detector, 8, risk, '1HZ25V', 2, true, false);
    strategy.applySettlement(risk, { result: 'lost', profit: -1.59, signal: first }, round);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 2.59, stake: 4.11 });
    const retry = strategy.afterSettlement(detector, risk);
    expect(retry).toMatchObject({ contractType: 'DIGITOVER', barrier: 3, recovery: true });
    strategy.applySettlement(risk, { result: 'won', profit: 2, signal: retry }, round);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 0.59, stake: 1 });
    expect(strategy.afterSettlement(detector, risk)).toBeNull();
    expect(strategy.evaluate(detector, 2, risk, '1HZ25V')).toEqual([]);
    const last = strategy.evaluate(detector, 1, risk, '1HZ25V')[0];
    expect(last).toMatchObject({ contractType: 'DIGITOVER', barrier: 3 });
    strategy.applySettlement(risk, { result: 'won', profit: 0.59, signal: last }, round);
    expect(risk).toMatchObject({ recovery: false, totalLoss: 0, stake: 1 });
});

it('supports configurable recovery conditions and stops before exceeding a configured limit', () => {
    const strategy = createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V', payoutPercent: 40, recoverySide: 'UNDER',
        recoveryPrediction: 7, conditionSide: 'ABOVE', conditionDigit: 5, conditionCount: 3,
        recoveryDuration: 2, maxStake: 8, maxLosses: 3, stopLoss: 20, takeProfit: 10 });
    const risk = strategy.createRisk({ stake: 1 });
    const detector = strategy.createDetector();
    strategy.applySettlement(risk, { result: 'lost', profit: -1, signal: { contractType: 'DIGITDIFF' } }, round);
    [6, 7].forEach(digit => expect(strategy.evaluate(detector, digit, risk, '1HZ25V')).toEqual([]));
    const signal = strategy.evaluate(detector, 8, risk, '1HZ25V')[0];
    expect(signal).toMatchObject({ contractType: 'DIGITUNDER', barrier: 7, duration: 2 });
    expect(risk.stake).toBe(2.5);
    strategy.applySettlement(risk, { result: 'lost', profit: -2.5, signal }, round);
    expect(risk).toMatchObject({ stopped: true, stopReason: 'Maximum stake exceeded' });
    expect(strategy.afterSettlement(detector, risk)).toBeNull();
    expect(() => createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V', payoutPercent: 0 })).toThrow();
    expect(() => createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V', recoveryPrediction: 9 })).toThrow();
});

it('honors disabled recovery and configurable take-profit and stop-loss limits', () => {
    const strategy = createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V', recoveryEnabled: 0, takeProfit: 0.5, stopLoss: 2 });
    const lossRisk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(lossRisk, { result: 'lost', profit: -1, signal: { contractType: 'DIGITDIFF' } }, round);
    expect(lossRisk).toMatchObject({ recovery: false, stake: 1, stopped: false });
    strategy.applySettlement(lossRisk, { result: 'lost', profit: -1, signal: { contractType: 'DIGITDIFF' } }, round);
    expect(lossRisk).toMatchObject({ stopped: true, stopReason: 'Stop loss reached' });
    const winRisk = strategy.createRisk({ stake: 1 });
    strategy.applySettlement(winRisk, { result: 'won', profit: 0.5, signal: { contractType: 'DIGITDIFF' } }, round);
    expect(winRisk).toMatchObject({ stopped: true, stopReason: 'Take profit reached' });
});

it('uses the configured recovery direction, prediction and duration in the purchase request', async () => {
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
    const strategy = createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V', payoutPercent: 40, recoverySide: 'UNDER',
        recoveryPrediction: 7, conditionSide: 'ABOVE', conditionDigit: 5, conditionCount: 3, recoveryDuration: 2 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy, journal: jest.fn(), onStop: jest.fn(), round });
    const emit = data => listeners.forEach(listener => listener({ data }));
    const settle = (contract_id, status, profit, sell_price) => emit({ msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id, status, profit, sell_price } });
    await session.attach();
    [4, 8, 3, 9, 9, 7].forEach((digit, index) => emit(tick(101 + index, digit)));
    await flush();
    settle(1, 'lost', -1, 0);
    const buys = api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys[1]).toMatchObject({ price: 2.5, parameters: {
        contract_type: 'DIGITUNDER', barrier: '7', duration: 2, duration_unit: 't', underlying_symbol: '1HZ25V',
    } });
    await flush();
    settle(2, 'won', 1, 3.5);
    session.stop();
});

it('trades Over 3 after a Differs loss and immediately retries recovery losses', async () => {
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
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy: createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V' }),
        journal: jest.fn(), onStop: jest.fn(), round });
    const emit = data => listeners.forEach(listener => listener({ data }));
    const settle = (contract_id, status, profit, sell_price) => emit({ msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id, status, profit, sell_price } });
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    await session.attach();
    [4, 8, 3, 9, 9, 7].forEach((digit, index) => emit(tick(101 + index, digit)));
    expect(buys()).toHaveLength(1);
    expect(buys()[0].parameters).toMatchObject({ contract_type: 'DIGITDIFF', barrier: '3', duration: 1 });
    await flush();
    settle(1, 'lost', -1, 0);
    expect(buys()).toHaveLength(1);
    emit(tick(107, 4));
    emit(tick(108, 2));
    expect(buys()[1]).toMatchObject({ price: 1.59, parameters: { contract_type: 'DIGITOVER', barrier: '3', duration: 1, underlying_symbol: '1HZ25V' } });
    await flush();
    emit(tick(109, 9));
    emit(tick(110, 8));
    settle(2, 'lost', -1.59, 0);
    expect(buys()[2]).toMatchObject({ price: 4.11, parameters: { contract_type: 'DIGITOVER', barrier: '3' } });
    await flush();
    settle(3, 'won', 2.59, 6.7);
    expect(session.runtime.risk).toMatchObject({ recovery: false, stake: 1, totalLoss: 0 });
    emit(tick(111, 1));
    emit(tick(112, 1));
    emit(tick(113, 5));
    expect(buys()[3]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITDIFF', barrier: '4' } });
    await flush();
    settle(4, 'won', 0.1, 1.1);
    session.stop();
});

it('starts recovery immediately after a Differs loss when the latest two digits already meet the condition', async () => {
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V' }),
        buy, journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [3, 4, 8, 3, 9, 9, 7].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V'));
    await flush();
    runtime.tick(4, 7, true, '1HZ25V');
    runtime.tick(3, 8, true, '1HZ25V');
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITOVER', barrier: 3, stake: 1.59, duration: 1 });
});

it('stops at the consecutive-loss limit before placing an immediate recovery retry', async () => {
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V', maxLosses: 2 }),
        buy, journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [3, 4, 8, 3, 9, 9, 7].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V'));
    await flush();
    runtime.tick(4, 7, true, '1HZ25V');
    runtime.tick(3, 8, true, '1HZ25V');
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    expect(buy).toHaveBeenCalledTimes(2);
    await flush();
    runtime.settle({ contract_id: 2, status: 'lost', profit: -1.59, sell_price: 0 });
    expect(buy).toHaveBeenCalledTimes(2);
    expect(runtime.isEnabled()).toBe(false);
    expect(runtime.risk.stopReason).toBe('Maximum consecutive losses reached');
});

it('reconciles a loss received before the Differs purchase confirmation without overlapping orders', async () => {
    let confirm;
    const buy = jest.fn().mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }))
        .mockImplementationOnce(async order => ({ buy: { contract_id: 2, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V' }),
        buy, journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [3, 4, 8, 3, 9, 9, 7].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V'));
    runtime.tick(4, 7, true, '1HZ25V');
    runtime.tick(3, 8, true, '1HZ25V');
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    expect(buy).toHaveBeenCalledTimes(1);
    confirm({ buy: { contract_id: 1, buy_price: 1 } });
    await flush();
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITOVER', barrier: 3, stake: 1.59 });
});

it('waits for a live tick to retry a recovery loss reconciled during a disconnect', async () => {
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V' }),
        buy, journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [3, 4, 8, 3, 9, 9, 7].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V'));
    await flush();
    runtime.tick(4, 7, true, '1HZ25V');
    runtime.tick(3, 8, true, '1HZ25V');
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    await flush();
    runtime.pauseExecution();
    runtime.settle({ contract_id: 2, status: 'lost', profit: -1.59, sell_price: 0 });
    runtime.resumeExecution();
    expect(buy).toHaveBeenCalledTimes(2);
    runtime.tick(9, 9, false, '1HZ25V');
    expect(buy).toHaveBeenCalledTimes(2);
    runtime.tick(8, 10, true, '1HZ25V');
    expect(buy).toHaveBeenCalledTimes(3);
    expect(buy.mock.calls[2][0]).toMatchObject({ contractType: 'DIGITOVER', barrier: 3, stake: 4.11 });
});

it('does not start conditional recovery from stale digits while a tick gap is being restored', async () => {
    let restore;
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createDigitRecurrenceCountdownStrategy({ symbol: '1HZ25V' }),
        buy, journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    const stream = createMirrorStream({ runtime: { ...runtime,
        tick: (digit, epoch, live, receivedAt) => runtime.tick(digit, epoch, live, '1HZ25V', receivedAt) },
        history: () => new Promise(resolve => { restore = resolve; }), journal: jest.fn() });
    [3, 4, 8, 3, 9, 9, 7].forEach((digit, epoch) => stream.ingest({ epoch, digit }));
    await flush();
    stream.ingest({ epoch: 7, digit: 4 });
    stream.ingest({ epoch: 8, digit: 3 });
    stream.ingest({ epoch: 10, digit: 9 });
    await Promise.resolve();
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    expect(buy).toHaveBeenCalledTimes(1);
    restore([{ epoch: 9, digit: 9 }]);
    await stream.whenReady();
    expect(buy).toHaveBeenCalledTimes(1);
    stream.ingest({ epoch: 11, digit: 4 });
    stream.ingest({ epoch: 12, digit: 3 });
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITOVER', barrier: 3, stake: 1.59 });
});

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
