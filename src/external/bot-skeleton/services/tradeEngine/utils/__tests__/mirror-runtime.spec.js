import { createMirrorRuntime as createSharedRuntime } from '../mirror-runtime';
import { createTestSignalStrategy } from '../../../../../../test-utils/trade-signal-strategy';

const createMirrorRuntime = options => createSharedRuntime({ strategy: createTestSignalStrategy(), ...options });

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('mirror runtime', () => {
    it('submits the next settled order before a purchase display callback returns', async () => {
        const events = [];
        let id = 0;
        let runtime;
        const buy = jest.fn(async order => {
            events.push(`buy-${id + 1}`);
            return { buy: { contract_id: ++id, buy_price: order.stake } };
        });
        runtime = createMirrorRuntime({ settings: {}, journal: jest.fn(), buy, refreshContract: async () => ({}),
            onPurchase: confirmation => {
                if (confirmation.contract_id !== 1) return;
                events.push('display-start');
                expect(runtime.pendingBuys()).toBe(0);
                runtime.settle({ contract_id: 1, status: 'lost', sell_price: 0, profit: -5 });
                events.push('display-end');
            } });
        [7, 4, 7, 4].forEach((digit, index) => runtime.tick(digit, index));
        await flush();
        expect(events).toEqual(['buy-1', 'display-start', 'buy-2', 'display-end']);
        expect(buy.mock.calls[1][0]).toMatchObject({ barrier: 7, stake: expect.closeTo(52.0833333) });
        expect(runtime.tracker.active.has('2')).toBe(true);
        runtime.settle({ contract_id: 2, status: 'won', sell_price: 57.08, profit: 5 });
        expect(runtime.isEnabled()).toBe(true);
    });

    it('does not place another order from a display callback before the confirmed contract settles', async () => {
        let runtime;
        const buy = jest.fn(async order => ({ buy: { contract_id: 1, buy_price: order.stake } }));
        runtime = createMirrorRuntime({ settings: {}, journal: jest.fn(), buy, refreshContract: async () => ({}),
            onPurchase: () => { runtime.tick(4, 4); expect(buy).toHaveBeenCalledTimes(1); } });
        [7, 4, 7].forEach((digit, index) => runtime.tick(digit, index));
        await flush();
        expect(runtime.tracker.active.has('1')).toBe(true);
        expect(runtime.queuedSignals()).toBe(1);
        runtime.stop('Test finished');
        runtime.settle({ contract_id: 1, status: 'won', sell_price: 5.48, profit: 0.48 });
    });
    it('submits the buy before formatting the signal for display', async () => {
        const order = [];
        const strategy = { ...createTestSignalStrategy(), formatPattern: () => { order.push('format'); return 'signal description'; } };
        const runtime = createMirrorRuntime({ strategy, settings: {}, journal: () => order.push('journal'),
            buy: () => { order.push('buy'); return Promise.resolve({ buy: { contract_id: 1, buy_price: 5 } }); },
            refreshContract: async () => ({}) });
        [7, 4, 7].forEach(digit => runtime.tick(digit, 1));
        expect(order.slice(0, 3)).toEqual(['buy', 'format', 'journal']);
        expect(runtime.signals[0].pattern).toBe('signal description');
        await flush();
        runtime.settle({ contract_id: 1, status: 'won', sell_price: 5.48, profit: 0.48 });
        expect(runtime.risk.totalProfit).toBeCloseTo(0.48);
    });

    it('tracks and settles a purchase if display formatting fails', async () => {
        const strategy = { ...createTestSignalStrategy(), formatPattern: () => { throw new Error('format failure'); } };
        const runtime = createMirrorRuntime({ strategy, settings: {}, journal: jest.fn(),
            buy: async () => ({ buy: { contract_id: 1, buy_price: 5 } }), refreshContract: async () => ({}) });
        [7, 4, 7].forEach(digit => runtime.tick(digit, 1));
        await flush();
        expect(runtime.tracker.active.has('1')).toBe(true);
        expect(runtime.signals[0].pattern).toBe('Digit Differs 4');
        runtime.settle({ contract_id: 1, status: 'won', sell_price: 5.48, profit: 0.48 });
        expect(runtime.risk.totalProfit).toBeCloseTo(0.48);
    });

    it('continues ordering and deduplicating settlements after a long session', async () => {
        let id = 0;
        const strategy = { ...createTestSignalStrategy(),
            evaluate: (_detector, digit, _risk, _symbol, timestamp) => ({ tickIndex: timestamp, barrier: digit }) };
        const runtime = createMirrorRuntime({ strategy, settings: { profitThreshold: 1000 }, journal: jest.fn(),
            buy: async () => ({ buy: { contract_id: ++id, buy_price: 5 } }), refreshContract: async () => ({}) });
        for (let index = 1; index <= 300; index++) {
            runtime.tick(index % 10, index);
            await Promise.resolve();
            runtime.settle({ contract_id: index, status: 'won', sell_price: 5.48, profit: 0.48 });
        }
        expect(id).toBe(300);
        expect(runtime.risk.totalProfit).toBeCloseTo(144);
        runtime.settle({ contract_id: 1, status: 'won', sell_price: 5.48, profit: 0.48 });
        expect(runtime.risk.totalProfit).toBeCloseTo(144);
        expect(runtime.isEnabled()).toBe(true);
    });

    it('records overlapping patterns and submits them after each settlement in order', async () => {
        const requests = [];
        const journal = jest.fn();
        const buy = jest.fn(order => new Promise(resolve => requests.push({ order, resolve })));
        const runtime = createMirrorRuntime({ buy, journal, refreshContract: async () => ({}), settings: {} });
        [7, 4, 7, 4, 7].forEach((digit, index) => runtime.tick(digit, index));
        expect(buy.mock.calls.map(([order]) => order.barrier)).toEqual([4]);
        expect(runtime.pendingBuys()).toBe(1);
        expect(runtime.queuedSignals()).toBe(2);
        requests[0].resolve({ buy: { contract_id: 1, buy_price: 5 } });
        await flush();
        expect(runtime.tracker.active.size).toBe(1);
        expect(buy).toHaveBeenCalledTimes(1);
        runtime.settle({ contract_id: 1, status: 'lost', sell_price: 0, profit: -5 });
        expect(runtime.risk.stake).toBeCloseTo(52.0833333);
        expect(buy.mock.calls[1][0].barrier).toBe(7);
        expect(buy.mock.calls[1][0].stake).toBeCloseTo(52.0833333);
        requests[1].resolve({ buy: { contract_id: 2, buy_price: 52.08 } });
        await flush();
        runtime.settle({ contract_id: 2, status: 'won', sell_price: 57.08, profit: 5 });
        expect(buy.mock.calls[2][0]).toEqual({ barrier: 4, stake: 5 });
        requests[2].resolve({ buy: { contract_id: 3, buy_price: 5 } });
        await flush();
        runtime.settle({ contract_id: 3, status: 'won', sell_price: 5.48, profit: 0.48 });
        expect(runtime.risk.stake).toBe(5);
        expect(journal.mock.calls.filter(([event]) => event.type === 'purchase')).toHaveLength(3);
    });

    it('records recovered signals without buying them', () => {
        const buy = jest.fn();
        const journal = jest.fn();
        const runtime = createMirrorRuntime({ buy, journal, refreshContract: jest.fn(), settings: {} });
        [7, 4, 7].forEach(digit => runtime.tick(digit, 0, false));
        expect(buy).not.toHaveBeenCalled();
        expect(runtime.signals[0]).toMatchObject({ status: 'restricted', reason: 'Recovered historical tick' });
    });

    it('bounds recent diagnostic signals while retaining every journal event', () => {
        const strategy = { ...createTestSignalStrategy(), skipBusySignals: true,
            evaluate: (_detector, digit, _risk, _symbol, timestamp) => ({ tickIndex: timestamp, barrier: digit }) };
        const journal = jest.fn();
        const runtime = createMirrorRuntime({ strategy, buy: jest.fn(), journal, refreshContract: jest.fn(), settings: {} });
        runtime.pauseExecution();
        for (let index = 0; index < 1200; index++) runtime.tick(index % 10, index);
        expect(runtime.signals).toHaveLength(1000);
        expect(runtime.signals[0].timestamp).toBe(200);
        expect(runtime.signals[999].timestamp).toBe(1199);
        expect(journal).toHaveBeenCalledTimes(1200);
    });

    it('halts after an unconfirmed purchase without retrying', async () => {
        const buy = jest.fn().mockRejectedValue(new Error('disconnected'));
        const onStop = jest.fn();
        const runtime = createMirrorRuntime({ buy, onStop, journal: jest.fn(), refreshContract: jest.fn(), settings: {} });
        [7, 4, 7].forEach(digit => runtime.tick(digit, 0));
        await flush();
        expect(runtime.isEnabled()).toBe(false);
        expect(onStop).toHaveBeenCalledTimes(1);
        [4, 7, 4].forEach(digit => runtime.tick(digit, 0));
        expect(buy).toHaveBeenCalledTimes(1);
    });

    it('keeps the contract id visible when a purchase response is incomplete', async () => {
        const journal = jest.fn();
        const runtime = createMirrorRuntime({ settings: {}, journal,
            buy: async () => ({ buy: { contract_id: 91 } }), refreshContract: jest.fn() });
        [7, 4, 7].forEach(digit => runtime.tick(digit, 1));
        await flush();
        const event = journal.mock.calls.map(([item]) => item).find(item => item.type === 'purchase_error');
        expect(event.signal.contractId).toBe(91);
        expect(runtime.isEnabled()).toBe(false);
    });

    it('continues tracking a confirmed trade even if the display callback fails', async () => {
        const journal = jest.fn();
        const runtime = createMirrorRuntime({ settings: {}, journal,
            buy: async () => ({ buy: { contract_id: 91, buy_price: 5 } }),
            refreshContract: async () => ({}),
            onPurchase: () => { throw new Error('display unavailable'); },
            onContractUpdate: () => { throw new Error('display unavailable'); } });
        [7, 4, 7].forEach(digit => runtime.tick(digit, 1));
        await flush();
        runtime.settle({ contract_id: 91, status: 'lost', sell_price: 0, profit: -5 });
        expect(runtime.risk.totalLoss).toBe(5);
        expect(runtime.isEnabled()).toBe(true);
        expect(journal.mock.calls.filter(([event]) => event.type === 'display_error')).toHaveLength(2);
    });

    it('does not count a confirmed purchase as unconfirmed while its status request is pending', async () => {
        let resolveStatus;
        const runtime = createMirrorRuntime({ settings: {}, journal: jest.fn(),
            buy: async () => ({ buy: { contract_id: 9, buy_price: 5 } }),
            refreshContract: () => new Promise(resolve => { resolveStatus = resolve; }) });
        [7, 4, 7].forEach(digit => runtime.tick(digit, 1));
        await Promise.resolve();
        expect(runtime.tracker.active.has('9')).toBe(true);
        expect(runtime.pendingBuys()).toBe(0);
        resolveStatus({ proposal_open_contract: { contract_id: 9, status: 'open' } });
        await flush();
    });

    it('cancels queued signals when the pending purchase is rejected', async () => {
        let rejectFirst;
        const journal = jest.fn();
        const runtime = createMirrorRuntime({ settings: {}, journal,
            buy: () => new Promise((_, reject) => { rejectFirst = reject; }),
            refreshContract: async () => ({}) });
        [7, 4, 7, 4].forEach(digit => runtime.tick(digit, 1));
        expect(runtime.queuedSignals()).toBe(1);
        rejectFirst(new Error('Purchase rejected'));
        await flush();
        expect(runtime.isEnabled()).toBe(false);
        expect(runtime.queuedSignals()).toBe(0);
        expect(journal.mock.calls.some(([event]) => event.type === 'signal' && event.status === 'restricted')).toBe(true);
    });

    it('queues signals without submitting them when execution is paused', async () => {
        const journal = jest.fn();
        const buy = jest.fn(async () => ({ buy: { contract_id: 2, buy_price: 5 } }));
        const runtime = createMirrorRuntime({ settings: {}, journal,
            buy,
            refreshContract: async () => ({}) });
        runtime.pauseExecution();
        [7, 4, 7].forEach(digit => runtime.tick(digit, 1));
        expect(buy).not.toHaveBeenCalled();
        expect(runtime.queuedSignals()).toBe(1);
        expect(journal.mock.calls.some(([event]) => event.status === 'queued' && event.reason === 'Waiting for connection recovery')).toBe(true);
        runtime.resumeExecution();
        expect(buy).toHaveBeenCalledWith({ barrier: 4, stake: 5 });
    });

    it('stops before another queued trade after the consecutive-loss limit', async () => {
        let id = 0;
        const onStop = jest.fn();
        const runtime = createMirrorRuntime({ settings: {}, journal: jest.fn(), onStop,
            buy: async () => ({ buy: { contract_id: ++id, buy_price: 5 } }), refreshContract: async () => ({}) });
        [7, 4, 7, 4, 7].forEach((digit, index) => runtime.tick(digit, index));
        await flush();
        runtime.settle({ contract_id: 1, status: 'lost', sell_price: 0, profit: -5 });
        await flush();
        expect(runtime.isEnabled()).toBe(true);
        runtime.settle({ contract_id: 2, status: 'lost', sell_price: 0, profit: -5 });
        expect(runtime.isEnabled()).toBe(false);
        expect(onStop).toHaveBeenCalledWith('Maximum consecutive losses reached');
        expect(id).toBe(2);
        expect(runtime.queuedSignals()).toBe(0);
    });

    it('stops submitting new orders when confirmed total profit reaches the target', async () => {
        const buy = jest.fn(async () => ({ buy: { contract_id: 1, buy_price: 5 } }));
        const onStop = jest.fn();
        const runtime = createMirrorRuntime({ settings: { profitThreshold: 10 }, journal: jest.fn(), onStop,
            buy, refreshContract: async () => ({}) });
        [7, 4, 7, 4].forEach(digit => runtime.tick(digit, 1));
        await flush();
        runtime.settle({ contract_id: 1, status: 'won', sell_price: 15, profit: 10 });
        [4, 7, 4].forEach(digit => runtime.tick(digit, 2));
        expect(onStop).toHaveBeenCalledWith('Profit threshold reached');
        expect(buy).toHaveBeenCalledTimes(1);
    });
});
