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
    receive({ data: { msg_type: 'tick', tick: { symbol: 'R_50', id: 'feed', epoch: 1001, quote: 1000 } } });
    expect(listener).toHaveBeenCalledTimes(1);
});
