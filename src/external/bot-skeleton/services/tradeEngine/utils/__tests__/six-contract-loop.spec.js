import { createSixContractLoopStrategy } from '../six-contract-loop';
import { createMirrorRuntime } from '../mirror-runtime';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorStream } from '../mirror-stream';

const symbol = '1HZ25V';
const makeStrategy = options => createSixContractLoopStrategy({ symbol, ...options });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const contracts = [
    ['DIGITDIFF', 9], ['DIGITUNDER', 9], ['DIGITUNDER', 8],
    ['DIGITDIFF', 0], ['DIGITOVER', 0], ['DIGITOVER', 1], ['DIGITDIFF', 9],
];
const createRuntime = (options = {}) => {
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const journal = jest.fn();
    const strategy = makeStrategy(options.strategy);
    const runtime = createMirrorRuntime({ strategy, settings: { stake: 2, martingale: 2, ...options.settings }, buy, journal, refreshContract: async () => ({}) });
    return { runtime, buy, journal, strategy };
};
const settle = (runtime, id, result, profit) => runtime.settle({ contract_id: id, status: result, profit, sell_price: result === 'won' ? 2 + profit : 0 });

it.each(Array.from({ length: 10 }, (_, digit) => digit))('trades the selected parity after two occurrences of digit %i', digit => {
    const recoveryParity = digit % 2 === 0 ? 'EVEN' : 'ODD';
    const strategy = makeStrategy({ recoveryParity });
    const detector = strategy.createDetector();
    const risk = strategy.createRisk({ stake: 2 });
    risk.mode = 'recovery';
    risk.recoverySince = 0;
    expect(strategy.evaluate(detector, digit, risk, symbol, 1, true, true)).toBeNull();
    expect(strategy.formatJournal({ type: 'parity_progress', statistics: strategy.statistics(risk, detector) }, 'USD').message)
        .toContain(`Recovery choice: ${recoveryParity.toLowerCase()}`);
    expect(strategy.evaluate(detector, digit, risk, symbol, 2, true, true))
        .toMatchObject({ contractType: `DIGIT${recoveryParity}`, mode: 'recovery', duration: 1 });
    expect(detector.consecutive).toBe(0);
    expect(strategy.evaluate(detector, digit, risk, symbol, 3, true, true)).toBeNull();
});

it('ignores the other parity and resets an interrupted selected streak', () => {
    const strategy = makeStrategy({ confirmationTicks: 3, recoveryParity: 'ODD' });
    const detector = strategy.createDetector();
    const risk = strategy.createRisk({ stake: 2 });
    risk.mode = 'recovery';
    risk.recoverySince = 0;
    [1, 3, 0, 2, 5, 7].forEach((digit, index) => {
        expect(strategy.evaluate(detector, digit, risk, symbol, index + 1, true, true)).toBeNull();
    });
    expect(detector).toMatchObject({ parity: 'odd', consecutive: 2 });
    expect(strategy.evaluate(detector, 9, risk, symbol, 7, true, true)).toMatchObject({ contractType: 'DIGITODD' });
});

it.each([['EVEN', 1, 2, 'DIGITEVEN'], ['ODD', 2, 1, 'DIGITODD']])(
    'does not trade the unselected parity when recovery is set to %s', (selected, otherDigit, selectedDigit, contractType) => {
        const strategy = makeStrategy({ recoveryParity: selected });
        const detector = strategy.createDetector();
        const risk = strategy.createRisk({ stake: 2 });
        risk.mode = 'recovery';
        risk.recoverySince = 0;
        for (let epoch = 1; epoch <= 5; epoch++) expect(strategy.evaluate(detector, otherDigit, risk, symbol, epoch, true, true)).toBeNull();
        expect(detector.consecutive).toBe(0);
        expect(strategy.evaluate(detector, selectedDigit, risk, symbol, 6, true, true)).toBeNull();
        expect(strategy.evaluate(detector, selectedDigit, risk, symbol, 7, true, true)).toMatchObject({ contractType });
    }
);

it.each(['', 'BOTH', 'even', null, 1])('rejects unsupported recovery selection %p', recoveryParity => {
    expect(() => makeStrategy({ recoveryParity })).toThrow('Select Even or Odd');
});

it('trades immediately on the selected parity when the streak length is one', () => {
    const strategy = makeStrategy({ confirmationTicks: 1 });
    const detector = strategy.createDetector();
    const risk = strategy.createRisk({ stake: 2 });
    risk.mode = 'recovery';
    risk.recoverySince = 0;
    expect(strategy.evaluate(detector, 1, risk, symbol, 1, true, true)).toBeNull();
    expect(strategy.evaluate(detector, 4, risk, symbol, 2, true, true)).toMatchObject({ contractType: 'DIGITEVEN' });
});

it('does not trade or reuse a streak when a tick is historical', async () => {
    const { runtime, buy } = createRuntime({ strategy: { confirmationTicks: 3 } });
    runtime.tick(0, 1, true, symbol);
    await flush();
    settle(runtime, 1, 'lost', -2);
    runtime.tick(2, 2, true, symbol);
    runtime.tick(4, 3, true, symbol);
    runtime.tick(6, 4, false, symbol);
    runtime.tick(2, 5, true, symbol);
    runtime.tick(4, 6, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(6, 7, true, symbol);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 4 });
    await flush();
    runtime.stop('Test finished');
});

it.each([['EVEN', 2, 4, 'DIGITEVEN'], ['ODD', 3, 5, 'DIGITODD']])(
    'analyses buffered live %s ticks in order but only trades on the fresh last tick', async (recoveryParity, first, second, contractType) => {
        const { runtime, buy } = createRuntime({ strategy: { recoveryParity } });
        runtime.tick(0, 1, true, symbol);
        await flush();
        settle(runtime, 1, 'lost', -2);
        const observed = [];
        const marketRuntime = { ...runtime, tick: (digit, epoch, live, receivedAt, pipSize) => {
            runtime.tick(digit, epoch, live, symbol, receivedAt, pipSize);
            observed.push({ digit, live, purchases: buy.mock.calls.length });
        } };
        const stream = createMirrorStream({ runtime: marketRuntime, history: jest.fn(), journal: jest.fn() });
        const now = Date.now();
        stream.ingestBatch([{ epoch: 2, digit: first, receivedAt: now }, { epoch: 3, digit: second, receivedAt: now }]);
        expect(observed).toEqual([{ digit: first, live: false, purchases: 1 }, { digit: second, live: true, purchases: 2 }]);
        expect(buy.mock.calls[1][0]).toMatchObject({ contractType, stake: 4 });
        await flush();
        runtime.stop('Test finished');
    }
);

it('never submits a stale buffered recovery signal and counts a subsequent fresh tick', async () => {
    const { runtime, buy } = createRuntime();
    runtime.tick(0, 1, true, symbol);
    await flush();
    settle(runtime, 1, 'lost', -2);
    const now = Date.now();
    runtime.tick(2, 2, false, symbol, now);
    runtime.tick(4, 3, false, symbol, now);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(6, 4, true, symbol, now);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 4 });
    await flush();
    runtime.stop('Test finished');
});

it('does not count buffered ticks received before the loss settled', async () => {
    const { runtime, buy } = createRuntime();
    runtime.tick(0, 1, true, symbol);
    await flush();
    settle(runtime, 1, 'lost', -2);
    runtime.tick(2, 2, false, symbol, Date.now() - 1000);
    runtime.tick(4, 3, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(6, 4, true, symbol);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 4 });
    await flush();
    runtime.stop('Test finished');
});

it('counts the first live tick after gap recovery even when recovery starts later', async () => {
    let now = 1000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    const { runtime, buy } = createRuntime();
    try {
        runtime.tick(0, 1, true, symbol);
        await flush();
        settle(runtime, 1, 'lost', -2);

        let resolveHistory;
        const marketRuntime = {
            ...runtime,
            tick: (digit, epoch, live, receivedAt, pipSize) => runtime.tick(digit, epoch, live, symbol, receivedAt, pipSize),
            clearPendingTick: (_unused, receivedAt) => {
                now = 1101;
                runtime.clearPendingTick(symbol, receivedAt);
            },
        };
        const history = jest.fn(() => new Promise(resolve => { resolveHistory = resolve; }));
        const stream = createMirrorStream({ runtime: marketRuntime, history, journal: jest.fn() });
        stream.ingest({ epoch: 1, digit: 0, receivedAt: 1000 });
        now = 1100;
        stream.ingest({ epoch: 3, digit: 2, receivedAt: 1100 });
        await Promise.resolve();
        now = 1102;
        stream.ingest({ epoch: 4, digit: 4, receivedAt: 1102 });
        resolveHistory([{ epoch: 2, digit: 1 }]);
        await flush();
        expect(history).toHaveBeenCalledTimes(1);
        expect(buy).toHaveBeenCalledTimes(2);
        expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 4 });
    } finally {
        runtime.stop('Test finished');
        clock.mockRestore();
    }
});

it('updates recovery progress when it changes without repeating identical journal events', async () => {
    const { runtime, buy, journal } = createRuntime();
    runtime.tick(0, 1, true, symbol);
    await flush();
    settle(runtime, 1, 'lost', -2);
    runtime.tick(1, 2, true, symbol);
    runtime.tick(3, 3, true, symbol);
    runtime.tick(5, 4, true, symbol);
    let events = journal.mock.calls.map(([event]) => event).filter(event => event.type === 'parity_progress');
    expect(events.map(event => [event.statistics.parity, event.statistics.consecutive])).toEqual([[null, 0]]);
    runtime.tick(2, 5, true, symbol);
    events = journal.mock.calls.map(([event]) => event).filter(event => event.type === 'parity_progress');
    expect(events.map(event => [event.statistics.parity, event.statistics.consecutive])).toEqual([[null, 0], ['even', 1]]);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(4, 6, true, symbol);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 4 });
    await flush();
    runtime.stop('Test finished');
});

it('buys the six contracts in order after wins and restarts the loop', async () => {
    const { runtime, buy } = createRuntime({ strategy: { duration: 3 } });
    runtime.tick(4, 1, true, symbol);
    for (let i = 0; i < 6; i++) {
        expect(buy).toHaveBeenCalledTimes(i + 1);
        expect(buy.mock.calls[i][0]).toMatchObject({ contractType: contracts[i][0], barrier: contracts[i][1], duration: 3, stake: 2, symbol });
        runtime.tick(5, i + 2, true, symbol);
        expect(buy).toHaveBeenCalledTimes(i + 1);
        await flush();
        settle(runtime, i + 1, 'won', 0.1);
    }
    expect(buy).toHaveBeenCalledTimes(7);
    expect(buy.mock.calls[6][0]).toMatchObject({ contractType: 'DIGITDIFF', barrier: 9, stake: 2 });
    await flush();
    runtime.stop('Test finished');
});

it.each([0, 1, 2, 3, 4, 5])('enters recovery after a loss at main-loop position %i', async index => {
    const { runtime, buy } = createRuntime();
    runtime.tick(0, 1, true, symbol);
    for (let i = 0; i < index; i++) { await flush(); settle(runtime, i + 1, 'won', 0.1); }
    await flush();
    settle(runtime, index + 1, 'lost', -2);
    expect(runtime.risk).toMatchObject({ mode: 'recovery', loopIndex: index, stake: 4 });
    expect(buy).toHaveBeenCalledTimes(index + 1);
    runtime.tick(2, 2, true, symbol);
    expect(buy).toHaveBeenCalledTimes(index + 1);
    runtime.tick(4, 3, true, symbol);
    expect(buy).toHaveBeenCalledTimes(index + 2);
    expect(buy.mock.calls[index + 1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 4, symbol });
    await flush();
    runtime.stop('Test finished');
});

it('uses fresh parity patterns after recovery losses, doubles stakes, and restarts after a recovery win', async () => {
    const { runtime, buy, journal, strategy } = createRuntime({ strategy: { recoveryParity: 'ODD' } });
    runtime.tick(2, 1, true, symbol);
    await flush();
    settle(runtime, 1, 'lost', -2);
    runtime.tick(2, 2, true, symbol);
    runtime.tick(1, 3, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(3, 4, true, symbol);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITODD', stake: 4 });
    await flush();
    runtime.tick(1, 5, true, symbol);
    runtime.tick(3, 6, true, symbol);
    settle(runtime, 2, 'lost', -4);
    expect(runtime.risk.stake).toBe(8);
    expect(buy).toHaveBeenCalledTimes(2);
    runtime.tick(5, 7, true, symbol);
    expect(buy).toHaveBeenCalledTimes(2);
    runtime.tick(7, 8, true, symbol);
    expect(buy.mock.calls[2][0]).toMatchObject({ contractType: 'DIGITODD', stake: 8 });
    expect(buy.mock.calls[2][0].barrier).toBeUndefined();
    await flush();
    settle(runtime, 3, 'won', 1);
    expect(runtime.risk).toMatchObject({ mode: 'main', loopIndex: 0, stake: 2, totalProfit: -5 });
    expect(buy.mock.calls[3][0]).toMatchObject({ contractType: 'DIGITDIFF', barrier: 9, stake: 2 });
    const progress = journal.mock.calls.map(([event]) => event).filter(event => event.type === 'parity_progress');
    expect(progress.some(event => event.statistics.parity === 'odd' && event.statistics.consecutive === 1)).toBe(true);
    const displayed = strategy.formatJournal(progress.find(event => event.statistics.parity === 'odd'), 'USD').message;
    expect(displayed).toContain('Mode: Even/Odd recovery');
    expect(displayed).toContain('Loop position: 1/6');
    expect(displayed).toContain('Consecutive parity: odd 1/2');
    expect(displayed).toContain('Current stake: 4 USD');
    expect(displayed).toContain('Total profit/loss: -2 USD');
    settle(runtime, 3, 'won', 1);
    expect(buy).toHaveBeenCalledTimes(4);
    await flush();
    runtime.stop('Test finished');
});

it('requires configured confirmation ticks and ignores historical, stale and duplicate ticks', async () => {
    const { runtime, buy } = createRuntime({ strategy: { confirmationTicks: 3 } });
    runtime.tick(0, 1, true, symbol);
    await flush();
    settle(runtime, 1, 'lost', -2);
    runtime.tick(2, 2, false, symbol);
    runtime.tick(2, 3, true, symbol, Date.now() - 1000);
    runtime.tick(2, 4, true, symbol);
    runtime.tick(2, 4, true, symbol);
    runtime.tick(4, 5, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(6, 6, true, symbol);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 4 });
    await flush();
    runtime.stop('Test finished');
});

it.each([['takeProfit', 'won', 1, 'Take profit reached'], ['stopLoss', 'lost', -2, 'Stop loss reached']])(
    'enforces %s across the loop before the next purchase', async (setting, result, profit, reason) => {
        const { runtime, buy } = createRuntime({ settings: { [setting]: Math.abs(profit) } });
        runtime.tick(1, 1, true, symbol);
        await flush();
        settle(runtime, 1, result, profit);
        expect(runtime.isEnabled()).toBe(false);
        expect(runtime.risk.stopReason).toBe(reason);
        expect(buy).toHaveBeenCalledTimes(1);
    }
);

it.each([['takeProfit', 'won', 3, 1, 'Take profit reached'], ['stopLoss', 'lost', -4, 5, 'Stop loss reached']])(
    'enforces %s after a recovery settlement', async (setting, result, profit, limit, reason) => {
        const { runtime, buy } = createRuntime({ settings: { [setting]: limit } });
        runtime.tick(1, 1, true, symbol);
        await flush();
        settle(runtime, 1, 'lost', -2);
        runtime.tick(2, 2, true, symbol);
        runtime.tick(4, 3, true, symbol);
        await flush();
        settle(runtime, 2, result, profit);
        expect(runtime.isEnabled()).toBe(false);
        expect(runtime.risk.stopReason).toBe(reason);
        expect(buy).toHaveBeenCalledTimes(2);
    }
);

it('buffers an early settlement and never overlaps an outstanding purchase', async () => {
    let confirmFirst;
    const buy = jest.fn().mockImplementationOnce(() => new Promise(resolve => { confirmFirst = resolve; }))
        .mockResolvedValue({ buy: { contract_id: 2, buy_price: 2 } });
    const runtime = createMirrorRuntime({ strategy: makeStrategy(), settings: { stake: 2, martingale: 2 },
        buy, journal: jest.fn(), refreshContract: async () => ({}) });
    runtime.tick(1, 1, true, symbol);
    runtime.tick(2, 2, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    settle(runtime, 1, 'won', 0.1);
    expect(buy).toHaveBeenCalledTimes(1);
    confirmFirst({ buy: { contract_id: 1, buy_price: 2 } });
    await flush();
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITUNDER', barrier: 9 });
    runtime.stop('Test finished');
});

it.each([0, -1, 1.5, 1001, true, ''])('rejects invalid parity confirmation %p', confirmationTicks => {
    expect(() => makeStrategy({ confirmationTicks })).toThrow('Consecutive parity ticks');
});

it('uses actual Deriv request shapes for main and recovery contracts', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'six-loop-ticks' },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let id = 10;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks) return tick(100, 4);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: id++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: [symbol], martingale: 2 }, strategy: makeStrategy({ recoveryParity: 'ODD' }), journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach();
        await flush();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(buys()[0].parameters).toMatchObject({ underlying_symbol: symbol, barrier: '9', contract_type: 'DIGITDIFF', duration: 1, amount: 2 });
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 10, status: 'lost', profit: '-2', sell_price: '0' } });
        emit(tick(101, 3));
        emit(tick(102, 5));
        expect(buys()).toHaveLength(2);
        expect(buys()[1].parameters).toMatchObject({ underlying_symbol: symbol, contract_type: 'DIGITODD', duration: 1, amount: 4 });
        expect(buys()[1].parameters).not.toHaveProperty('barrier');
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 11, status: 'won', profit: '1', sell_price: '5' } });
        expect(buys()[2].parameters).toMatchObject({ contract_type: 'DIGITDIFF', barrier: '9', amount: 2 });
        await flush();
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 12, status: 'lost', profit: '-2', sell_price: '0' } });
    } finally { session.stop(); }
});
