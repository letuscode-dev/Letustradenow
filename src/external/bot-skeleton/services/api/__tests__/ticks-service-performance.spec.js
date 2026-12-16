import { api_base } from '../api-base';
import TicksService from '../ticks_service';

jest.mock('../api-base', () => ({ api_base: {} }));

const deferred = () => {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
};

let service;
beforeEach(() => {
    api_base.api = undefined;
    service = new TicksService();
});
afterEach(() => jest.restoreAllMocks());

it('shares an in-flight history request and merges chronological ticks without discarding live data', async () => {
    const response = deferred();
    api_base.api = { send: jest.fn(() => response.promise) };
    service.updateTicksAndCallListeners('R_50', [{ epoch: 3, quote: 30 }, { epoch: 4, quote: 40 }]);
    const first = service.requestHistoryFill('R_50', 4);
    const second = service.requestHistoryFill('R_50', 4);
    expect(second).toBe(first);
    expect(api_base.api.send).toHaveBeenCalledTimes(1);
    response.resolve({ history: { times: [3, 1, 2], prices: [31, 10, 20] } });
    await expect(first).resolves.toEqual([{ epoch: 1, quote: 10 }, { epoch: 2, quote: 20 }, { epoch: 3, quote: 31 }, { epoch: 4, quote: 40 }]);
    expect(service.getCachedTicks('R_50')).toHaveLength(4);
});

it.each([
    ['overlapping ordered histories', [1, 2, 3, 4], [3, 4, 5, 6]],
    ['older ordered history', [5, 6, 7], [1, 2, 3]],
    ['newer ordered history', [1, 2, 3], [4, 5, 6]],
    ['out-of-order history', [1, 3, 5], [4, 2, 3]],
    ['duplicate epochs in history', [1, 2, 4], [2, 3, 2]],
    ['out-of-order existing cache', [3, 1, 2], [2, 4, 5]],
    ['invalid epochs in the existing cache', [1, NaN, 3], [2, 3, 4]],
])('preserves the reference merge for %s', async (_label, leftEpochs, rightEpochs) => {
    const existing = leftEpochs.map((epoch, index) => ({ epoch, quote: 100 + index }));
    const original = existing.map(tick => ({ ...tick }));
    const incoming = rightEpochs.map((epoch, index) => ({ epoch, quote: 200 + index }));
    api_base.api = { send: jest.fn(async () => ({ history: { times: rightEpochs, prices: incoming.map(tick => tick.quote) } })) };
    service.updateTicksAndCallListeners('R_50', existing);
    const expected = new Map();
    for (const tick of [...existing, ...incoming]) {
        if (tick && tick.epoch != null && Number.isFinite(Number(tick.epoch))) expected.set(Number(tick.epoch), tick);
    }
    const result = await service.requestHistoryFill('R_50', 10);
    expect(result).toEqual([...expected.values()].sort((a, b) => Number(a.epoch) - Number(b.epoch)).slice(-1000));
    expect(existing).toEqual(original);
});

it('caps large overlapping ordered history while retaining incoming prices and newer live ticks', async () => {
    const existing = Array.from({ length: 800 }, (_, index) => ({ epoch: index + 201, quote: index }));
    const times = Array.from({ length: 850 }, (_, index) => index + 1);
    api_base.api = { send: jest.fn(async () => ({ history: { times, prices: times.map(value => value + 5000) } })) };
    service.updateTicksAndCallListeners('R_50', existing);
    const merged = await service.requestHistoryFill('R_50', 1000);
    expect(merged).toHaveLength(1000);
    expect(merged[0]).toEqual({ epoch: 1, quote: 5001 });
    expect(merged[849]).toEqual({ epoch: 850, quote: 5850 });
    expect(merged[850]).toEqual({ epoch: 851, quote: 650 });
    expect(merged[999]).toEqual({ epoch: 1000, quote: 799 });
});

it('shares fresh tick requests, preserves the cache, and respects the refresh cooldown', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(10000);
    const response = deferred();
    api_base.api = { send: jest.fn(() => response.promise) };
    service.updateTicksAndCallListeners('R_50', [{ epoch: 1, quote: 10 }, { epoch: 2, quote: 20 }]);
    const first = service.requestFreshTicks('R_50', 5, 2000, true);
    const second = service.requestFreshTicks('R_50', 5, 2000, true);
    expect(second).toBe(first);
    response.resolve({ history: { times: [2, 3], prices: [21, 30] } });
    await expect(first).resolves.toEqual([{ epoch: 1, quote: 10 }, { epoch: 2, quote: 21 }, { epoch: 3, quote: 30 }]);
    await service.requestFreshTicks('R_50', 5, 2000, true);
    expect(api_base.api.send).toHaveBeenCalledTimes(1);
});

it('shares a pending subscription attempt for the same market', async () => {
    const response = deferred();
    service.requestTicks = jest.fn(() => response.promise);
    const first = service.ensureTickSubscription('R_50');
    expect(service.ensureTickSubscription('R_50')).toBe(first);
    expect(service.requestTicks).toHaveBeenCalledTimes(1);
    response.resolve([]);
    await first;
});

it('requests only the needed tick history for a short scan subscription', async () => {
    api_base.api = { send: jest.fn(async () => ({ history: { times: [1, 2], prices: [10, 11] } })) };
    await expect(service.requestTicks({ symbol: 'R_50', style: 'ticks', count: 2 })).resolves.toHaveLength(2);
    expect(api_base.api.send).toHaveBeenCalledWith(expect.objectContaining({ ticks_history: 'R_50', count: 2, subscribe: 1 }));
});

it('detaches a scan listener without removing other market listeners', () => {
    const first = jest.fn(), second = jest.fn();
    service.tickListeners = service.tickListeners.setIn(['R_50', 'scan'], first).setIn(['R_50', 'other'], second);
    service.detachTickListener('R_50', 'scan');
    service.updateTicksAndCallListeners('R_50', [{ epoch: 1, quote: 1 }], { live: true });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
});

it('tracks scan freshness until the tip becomes stale and notices a new tick', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(10000);
    service.updateTicksAndCallListeners('R_50', [{ epoch: 1, quote: 10 }]);
    expect(service.isScanTipFresh('R_50')).toBe(true);
    now.mockReturnValue(13000);
    expect(service.isScanTipFresh('R_50')).toBe(false);
    service.updateTicksAndCallListeners('R_50', [{ epoch: 1, quote: 10 }, { epoch: 2, quote: 11 }]);
    expect(service.isScanTipFresh('R_50')).toBe(true);
});

it('updates live tick snapshots in order without mutating earlier snapshots or notifying on duplicates', () => {
    let receive;
    api_base.pushSubscription = jest.fn();
    api_base.api = { onMessage: () => ({ subscribe: fn => { receive = fn; return {}; } }) };
    service = new TicksService();
    const old = Array.from({ length: 1000 }, (_, i) => ({ epoch: i + 1, quote: i }));
    const listener = jest.fn();
    service.updateTicksAndCallListeners('R_50', old);
    service.tickListeners = service.tickListeners.setIn(['R_50', 'listener'], listener);
    receive({ data: { msg_type: 'tick', tick: { symbol: 'R_50', id: 'feed', epoch: 1001, quote: 1000 } } });
    const current = service.getCachedTicks('R_50');
    expect(current).toHaveLength(1000);
    expect(current[0].epoch).toBe(2);
    expect(current[999]).toEqual({ epoch: 1001, quote: 1000 });
    expect(old[0].epoch).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(current, { live: true });
    receive({ data: { msg_type: 'tick', tick: { symbol: 'R_50', id: 'feed', epoch: 1001, quote: 1000 } } });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(service.getLastDiscardedTickEpoch('R_50')).toBe(1001);
});
