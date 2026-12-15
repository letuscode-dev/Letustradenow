import { createMirrorDerivStream, mirrorTickDigit } from '../mirror-deriv-stream';

describe('Deriv mirror stream', () => {
    it('skips cached history when disabled and processes the first tick', async () => {
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 1, quote: 1.23, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }), send: jest.fn().mockResolvedValue(first) };
        const getInitialTicks = jest.fn();
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn(),
            initialCachedTicks: 0, getInitialTicks });
        try {
            await stream.attach();
            expect(getInitialTicks).not.toHaveBeenCalled();
            expect(runtime.tick).toHaveBeenCalledWith(3, 1, true);
        } finally { stream.detach(); }
    });
    it.each([
        ['1HZ25V', 1, 10, [6, 7, 8, 9], true],
        ['1HZ25V', 1, 10, [5, 7, 8, 9], false],
        ['R_25', 2, 100, [92, 94, 96, 98], true],
        ['R_25', 2, 100, [90, 94, 96, 98], false],
        ['frxEURUSD', null, 10, [5, 7, 8, 9], true],
    ])('validates initial history for %s, interval %s, first epoch %s, history %s: %s', async (symbol, tickInterval, firstEpoch, times, valid) => {
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn(), staleBufferedAnalysisOnly: true };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol, epoch: firstEpoch, quote: 1.24, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }),
            send: jest.fn(async request => request.ticks ? first : { history: { times, prices: [1.20, 1.21, 1.22, 1.23] }, pip_size: 2 }) };
        const journal = jest.fn();
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal, onDisconnect: jest.fn(), symbol, tickInterval,
            initialHistoryTicks: 4, latestHistory: true, requireConsecutiveInitialHistory: true });
        try {
            await stream.attach();
            await stream.whenReady();
            const historical = runtime.tick.mock.calls.filter(call => call[2] === false);
            expect(historical.map(call => call[1])).toEqual(valid ? times : []);
            expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: valid ? 'initial_history_ready' : 'initial_tick_history_unavailable' }));
            expect(runtime.stop).not.toHaveBeenCalled();
        } finally { stream.detach(); }
    });

    it('preserves the rate-limit error code from a rejected subscription response', async () => {
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }),
            send: jest.fn().mockResolvedValue({ error: { code: 'RateLimit', message: 'Too many requests' } }) };
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        await expect(stream.attach()).rejects.toMatchObject({ code: 'RateLimit', message: 'Too many requests' });
        stream.detach();
    });
    it('uses the displayed pip precision for the last digit', () => {
        expect(mirrorTickDigit(123.4, 2)).toBe(0);
        expect(mirrorTickDigit(123.45, 2)).toBe(5);
        expect(mirrorTickDigit(123.45, null)).toBeNull();
        expect(mirrorTickDigit('   ', 2)).toBeNull();
        expect(mirrorTickDigit(false, 2)).toBeNull();
    });

    it('uses known market precision for later ticks that omit pip_size', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 1, quote: 123.47, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn().mockResolvedValue(first) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn(), capturePrecision: true });
        await stream.attach();
        listener({ data: { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 2, quote: 123.4 } } });
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true, null, 2], [0, 2, true, null, 2]]);
        expect(runtime.stop).not.toHaveBeenCalled();
        stream.detach();
    });

    it('does not guess the last digit if the first tick has no known precision', async () => {
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 1, quote: 123.4 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }),
            send: jest.fn().mockResolvedValue(first) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        await stream.attach();
        expect(runtime.stop).toHaveBeenCalledWith('Invalid tick; continuity cannot be verified');
        expect(runtime.tick).not.toHaveBeenCalled();
        stream.detach();
    });

    it.each([3, -1, 'bad', '', true])('stops when tick precision changes or is invalid: %s', async precision => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 1, quote: 123.47, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn().mockResolvedValue(first) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        await stream.attach();
        listener({ data: { ...first, tick: { ...first.tick, epoch: 2, pip_size: precision } } });
        expect(runtime.stop).toHaveBeenCalledWith('Invalid or changed tick precision; continuity cannot be verified');
        expect(runtime.tick).toHaveBeenCalledTimes(1);
        stream.detach();
    });

    it('requests the correct symbol and tick count when recovering a standard market gap', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 'standard' }, tick: { symbol: 'R_10', epoch: 1, quote: 1.27, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn(async request => request.ticks ? first : { history: { times: [3], prices: [1.24] }, pip_size: 2 }) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn(), symbol: 'R_10' });
        await stream.attach();
        listener({ data: { ...first, tick: { ...first.tick, epoch: 5, quote: 1.27 } } });
        await stream.whenReady();
        expect(api.send).toHaveBeenCalledWith({ ticks_history: 'R_10', start: 3, end: '3', count: 1, style: 'ticks' });
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true], [4, 3, false], [7, 5, true]]);
        stream.detach();
    });

    it('uses the established precision when recovering a gap after a tick omits pip_size', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 'standard' }, tick: { symbol: 'R_10', epoch: 1, quote: 1.27, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn(async request => request.ticks ? first : { history: { times: [3], prices: [1.2] }, pip_size: 2 }) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn(), symbol: 'R_10' });
        await stream.attach();
        listener({ data: { msg_type: 'tick', subscription: { id: 'standard' }, tick: { symbol: 'R_10', epoch: 5, quote: 1.25 } } });
        await stream.whenReady();
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true], [0, 3, false], [5, 5, true]]);
        expect(runtime.stop).not.toHaveBeenCalled();
        stream.detach();
    });

    it('accepts only the dedicated subscription and forwards settlement updates', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', tick: { symbol: '1HZ75V', id: 'mine', epoch: 1, quote: 123.4, pip_size: 2 }, subscription: { id: 'mine' } };
        const api = {
            connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn(async () => { listener({ data: first }); return first; }),
        };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        await stream.attach();
        listener({ data: { ...first, tick: { ...first.tick, id: 'other', epoch: 2 }, subscription: { id: 'other' } } });
        listener({ data: { msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 42 } } });
        expect(runtime.tick).toHaveBeenCalledTimes(1);
        expect(runtime.tick).toHaveBeenCalledWith(0, 1, true);
        expect(runtime.settle).toHaveBeenCalledWith({ contract_id: 42 });
        stream.detach();
    });

    it('reuses an existing tick subscription if Deriv reports AlreadySubscribed', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const api = {
            connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn().mockRejectedValue({ error: { code: 'AlreadySubscribed' } }),
        };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn(),
            getExistingSubscription: () => 'existing' });
        await stream.attach();
        listener({ data: { msg_type: 'tick', subscription: { id: 'existing' },
            tick: { symbol: '1HZ75V', epoch: 2, quote: 123.4, pip_size: 2 } } });
        expect(runtime.tick).toHaveBeenCalledWith(0, 2, true);
    });

    it('forgets a subscription that arrives after the bot was stopped', async () => {
        let finishSubscribe;
        const api = {
            connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }),
            send: jest.fn(request => request.ticks ? new Promise(resolve => { finishSubscribe = resolve; }) : Promise.resolve({})),
        };
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        const attaching = stream.attach();
        stream.detach();
        finishSubscribe({ subscription: { id: 'late' } });
        await attaching;
        expect(api.send).toHaveBeenCalledWith({ forget: 'late' });
    });

    it('does not forget an old subscription on a replacement socket when its response arrives late', async () => {
        let finishSubscribe;
        const oldConnection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
        const newConnection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
        const api = { connection: oldConnection,
            onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }),
            send: jest.fn(request => request.ticks ? new Promise(resolve => { finishSubscribe = resolve; }) : Promise.resolve({})) };
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        const attaching = stream.attach();
        api.connection = newConnection;
        stream.detach();
        finishSubscribe({ subscription: { id: 'old-subscription' } });
        await attaching;
        expect(api.send).not.toHaveBeenCalledWith({ forget: 'old-subscription' });
    });

    it('does not forget an old subscription on a replacement socket when stopped', async () => {
        const oldConnection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
        const newConnection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
        const api = { connection: oldConnection,
            onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }),
            send: jest.fn(async request => request.ticks ? { msg_type: 'tick', subscription: { id: 'old-subscription' },
                tick: { symbol: '1HZ75V', epoch: 1, quote: 1.27, pip_size: 2 } } : {}) };
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        await stream.attach();
        api.connection = newConnection;
        stream.detach();
        expect(api.send).not.toHaveBeenCalledWith({ forget: 'old-subscription' });
    });

    it('accepts an identical initial snapshot after reconnect without evaluating it twice', async () => {
        let listener;
        let close;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const journal = jest.fn();
        const api = {
            connection: { readyState: 1, addEventListener: (_event, fn) => { close = fn; }, removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn(async () => {
                const data = { msg_type: 'tick', subscription: { id: 'stream' },
                    tick: { symbol: '1HZ75V', epoch: 10, quote: 123.45, pip_size: 2 } };
                listener({ data });
                return data;
            }),
        };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal, onDisconnect: jest.fn() });
        await stream.attach();
        close();
        await stream.attach();
        listener({ data: { msg_type: 'tick', subscription: { id: 'stream' },
            tick: { symbol: '1HZ75V', epoch: 11, quote: 123.46, pip_size: 2 } } });
        expect(runtime.stop).not.toHaveBeenCalled();
        expect(runtime.tick.mock.calls).toEqual([[5, 10, true], [6, 11, true]]);
        expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'replayed_subscription_snapshot', epoch: 10 }));
    });

    it('processes the subscription response once when its event arrives later', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 1, quote: 1.27, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn().mockResolvedValue(first) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        await stream.attach();
        listener({ data: first });
        listener({ data: { ...first, tick: { ...first.tick, epoch: 2, quote: 1.24 } } });
        expect(runtime.stop).not.toHaveBeenCalled();
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true], [4, 2, true]]);
    });

    it('ignores the response echo even if a newer tick arrives first', async () => {
        let listener;
        const journal = jest.fn();
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 1, quote: 1.27, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn().mockResolvedValue(first) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal, onDisconnect: jest.fn() });
        await stream.attach();
        listener({ data: { ...first, tick: { ...first.tick, epoch: 2, quote: 1.24 } } });
        listener({ data: first });
        listener({ data: { ...first, tick: { ...first.tick, epoch: 3, quote: 1.25 } } });
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true], [4, 2, true], [5, 3, true]]);
        expect(journal).toHaveBeenCalledWith({ type: 'replayed_subscription_response', epoch: 1 });
        expect(runtime.stop).not.toHaveBeenCalled();
        listener({ data: first });
        expect(runtime.stop).toHaveBeenCalledWith('Duplicate or out-of-order tick');
    });

    it('processes the initial response before later buffered ticks', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 1, quote: 1.27, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn(async () => { listener({ data: { ...first, tick: { ...first.tick, epoch: 2, quote: 1.24 } } }); return first; }) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        await stream.attach();
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true], [4, 2, true]]);
    });

    it.each([[1500, true], [3000, false]])('analyses all buffered ticks and executes only a fresh latest tick at %i', async (now, lastExecutable) => {
        let listener;
        let resolveSubscribe;
        let clock = 1000;
        const clockSpy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn(), staleBufferedAnalysisOnly: true };
        const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 's' },
            tick: { symbol: '1HZ75V', epoch, quote: 1 + digit / 100, pip_size: 2 } });
        const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn(request => request.ticks ? new Promise(resolve => { resolveSubscribe = resolve; }) : Promise.resolve({})) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        try {
            const attaching = stream.attach();
            listener({ data: tick(2, 3) });
            clock = 1400;
            listener({ data: tick(3, 5) });
            clock = now;
            resolveSubscribe(tick(1, 1));
            await attaching;
            expect(runtime.tick.mock.calls).toEqual([[1, 1, false, now], [3, 2, false, 1000], [5, 3, lastExecutable, 1400]]);
            expect(runtime.stop).not.toHaveBeenCalled();
        } finally {
            stream.detach();
            clockSpy.mockRestore();
        }
    });

    it('processes a tick with an omitted symbol when its subscription identifies the market', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 1, quote: 1.27, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn(async () => { listener({ data: first }); return first; }) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        await stream.attach();
        listener({ data: { msg_type: 'tick', subscription: { id: 's' }, tick: { epoch: 2, quote: 1.24, pip_size: 2 } } });
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true], [4, 2, true]]);
    });

    it('stops instead of inventing a timestamp for a malformed tick', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 1, quote: 1.27, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn(async () => { listener({ data: first }); return first; }) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn() });
        await stream.attach();
        listener({ data: { ...first, tick: { ...first.tick, epoch: null } } });
        expect(runtime.stop).toHaveBeenCalledWith('Invalid tick; continuity cannot be verified');
        expect(runtime.tick).toHaveBeenCalledTimes(1);
    });

    it('uses the two immediately preceding cached ticks to evaluate the first live tick', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 3, quote: 1.27, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn(async () => { listener({ data: first }); return first; }) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn(),
            getInitialTicks: () => [{ epoch: 1, quote: 1.27 }, { epoch: 2, quote: 1.24 }, { epoch: 3, quote: 1.27 }] });
        await stream.attach();
        expect(runtime.tick.mock.calls).toEqual([[7, 1, false], [4, 2, false], [7, 3, true]]);
    });

    it('does not seed across an invalid cache entry', async () => {
        let listener;
        const runtime = { tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn(), settle: jest.fn() };
        const first = { msg_type: 'tick', subscription: { id: 's' }, tick: { symbol: '1HZ75V', epoch: 3, quote: 1.27, pip_size: 2 } };
        const api = { connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: callback => { listener = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn(async () => { listener({ data: first }); return first; }) };
        const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn(),
            getInitialTicks: () => [{ epoch: 1, quote: 1.27 }, { epoch: null, quote: 1.28 }, { epoch: 2, quote: 1.24 }] });
        await stream.attach();
        expect(runtime.tick.mock.calls).toEqual([[7, 3, true]]);
    });
});
