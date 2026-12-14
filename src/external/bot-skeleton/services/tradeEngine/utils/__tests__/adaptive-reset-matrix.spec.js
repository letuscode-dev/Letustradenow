import { classifyResetPattern, createAdaptiveResetMatrix, selectAdaptiveResetQuote, simulateResetOutcome } from '../adaptive-reset-matrix';
import { createAdaptiveResetProbabilityStrategy } from '../adaptive-reset-probability';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorDerivStream } from '../mirror-deriv-stream';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('classifies trends and alternating price movements, and excludes flat or mixed sequences', () => {
    expect(classifyResetPattern([1, 2, 3, 4], 3)).toBe('up');
    expect(classifyResetPattern([4, 3, 2, 1], 3)).toBe('down');
    expect(classifyResetPattern([1, 2, 1, 2], 3)).toBe('alternating');
    expect(classifyResetPattern([1, 2, 2, 1], 3)).toBeNull();
    expect(classifyResetPattern([1, 2, 3, 2], 3)).toBeNull();
});

it('uses the favourable reset barrier and treats equality as a loss', () => {
    expect(simulateResetOutcome(100, 90, 95)).toEqual({ RESETCALL: true, RESETPUT: true });
    expect(simulateResetOutcome(100, 110, 105)).toEqual({ RESETCALL: true, RESETPUT: true });
    expect(simulateResetOutcome(100, 90, 90)).toEqual({ RESETCALL: false, RESETPUT: true });
    expect(simulateResetOutcome(100, 110, 110)).toEqual({ RESETCALL: true, RESETPUT: false });
    expect(simulateResetOutcome(100, 100, 100)).toEqual({ RESETCALL: false, RESETPUT: false });
});

it('matches independent chronological simulations and removes observations outside the rolling window', () => {
    const size = 12, length = 2, duration = 4;
    const matrix = createAdaptiveResetMatrix({ windowSize: size, patternLength: length, duration, durationUnit: 's' });
    const values = [10, 11, 12, 11, 12, 11, 10, 9, 10, 11, 12, 11, 10, 9, 8, 9, 10, 9, 10, 11, 12, 11, 12, 13, 12, 11, 10];
    values.forEach((price, index) => {
        matrix.advance({ quote: price, epoch: index + 1 });
        for (const pattern of ['up', 'down', 'alternating']) {
            const completed = [];
            for (let start = Math.max(length, index - size + 1 + length); start + duration <= index; start++) {
                if (classifyResetPattern(values.slice(0, start + 1), length) !== pattern) continue;
                completed.push(simulateResetOutcome(values[start + 1], values[start + duration / 2], values[start + duration]));
            }
            const stats = matrix.snapshot(pattern);
            expect(stats.observations).toBe(completed.length);
            expect(stats.RESETCALL).toBe(completed.length ? completed.filter(item => item.RESETCALL).length / completed.length : null);
            expect(stats.RESETPUT).toBe(completed.length ? completed.filter(item => item.RESETPUT).length / completed.length : null);
        }
    });
});

it('does not invent a midpoint when the first entry tick arrives after it', () => {
    const matrix = createAdaptiveResetMatrix({ windowSize: 20, patternLength: 1, duration: 4, durationUnit: 's' });
    matrix.advance({ quote: 1, epoch: 1 });
    matrix.advance({ quote: 2, epoch: 2 });
    matrix.advance({ quote: 3, epoch: 10 });
    matrix.advance({ quote: 4, epoch: 11 });
    expect(matrix.snapshot('up').observations).toBe(0);
});

it('matures tick-duration simulations only after the approximated entry, midpoint and expiry ticks', () => {
    const matrix = createAdaptiveResetMatrix({ windowSize: 30, patternLength: 1, duration: 5, durationUnit: 't' });
    for (let epoch = 1; epoch <= 7; epoch++) matrix.advance({ quote: epoch, epoch });
    expect(matrix.snapshot('up').observations).toBe(0);
    matrix.advance({ quote: 8, epoch: 8 });
    expect(matrix.snapshot('up')).toMatchObject({ observations: 1, RESETCALL: 1, RESETPUT: 0 });
});

it('maintains the default 10,000-tick window as observations mature and expire', () => {
    const matrix = createAdaptiveResetMatrix({ windowSize: 10000, patternLength: 5, duration: 2, durationUnit: 'm' });
    for (let epoch = 1; epoch <= 10000; epoch++) matrix.advance({ quote: epoch, epoch });
    expect(matrix.snapshot('up')).toMatchObject({ observations: 9875, RESETCALL: 1, RESETPUT: 0 });
    matrix.advance({ quote: 10001, epoch: 10001 });
    expect(matrix.snapshot('up')).toMatchObject({ observations: 9875, RESETCALL: 1, RESETPUT: 0 });
});

it('selects only a fresh positive expected-value quote meeting probability and margin requirements', () => {
    const quotes = { RESETCALL: { id: 'call', ask_price: 1, payout: 1.5 }, RESETPUT: { id: 'put', ask_price: 1, payout: 1.2 } };
    const config = { stats: { observations: 100, RESETCALL: 0.8, RESETPUT: 0.9 }, quotes, minimumProbability: 75, minimumObservations: 100, margin: 2 };
    expect(selectAdaptiveResetQuote(config)).toMatchObject({ selected: 'RESETCALL' });
    expect(selectAdaptiveResetQuote({ ...config, minimumObservations: 101 }).selected).toBeNull();
    const noObservations = selectAdaptiveResetQuote({ ...config, stats: { observations: 0, RESETCALL: null, RESETPUT: null } });
    expect(noObservations).toMatchObject({ selected: null, reason: 'Insufficient completed observations', evaluated: { RESETCALL: { price: 1, payout: 1.5 } } });
    expect(selectAdaptiveResetQuote({ ...config, margin: 20 }).selected).toBeNull();
    expect(selectAdaptiveResetQuote({ ...config, quotes: { ...quotes, RESETPUT: null } }).selected).toBeNull();
    expect(selectAdaptiveResetQuote({ ...config, stats: { observations: 100, RESETCALL: 0.8, RESETPUT: 0.8 }, quotes: { RESETCALL: quotes.RESETCALL, RESETPUT: { ...quotes.RESETCALL, id: 'put' } } }).reason).toBe('Equal expected returns');
    const tiny = { RESETCALL: { id: 'c', ask_price: 1e-8, payout: 1.5e-8 }, RESETPUT: { id: 'p', ask_price: 1e-8, payout: 1.50001e-8 } };
    expect(selectAdaptiveResetQuote({ ...config, quotes: tiny, stats: { observations: 100, RESETCALL: 0.8, RESETPUT: 0.8 } }).selected).toBe('RESETPUT');
});

it('requests both proposals and buys the selected proposal using completed history', async () => {
    const symbol = '1HZ75V', listeners = new Set();
    const tick = (epoch, price) => ({ msg_type: 'tick', subscription: { id: 'adaptive-ticks' }, tick: { symbol, epoch, quote: price, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: [100, 101, 102, 103, 104, 105], times: [100, 101, 102, 103, 104, 105] }, pip_size: 2 };
            if (request.ticks) return tick(106, 106);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.proposal) return { proposal: { id: request.contract_type === 'RESETCALL' ? 'call-id' : 'put-id', ask_price: 1, payout: 1.5 } };
            if (request.buy) return { buy: { contract_id: 9, buy_price: 1 } };
            return {};
        }) };
    const strategy = createAdaptiveResetProbabilityStrategy({ symbol, windowSize: 6, patternLength: 1, duration: 2, durationUnit: 's', minimumObservations: 1, minimumProbability: 50 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol], martingale: 1 }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach(); await flush(); await flush();
        const requests = api.send.mock.calls.map(([request]) => request);
        expect(requests.filter(request => request.proposal)).toHaveLength(2);
        expect(requests.find(request => request.buy)).toEqual({ buy: 'call-id', price: 1 });
        listeners.forEach(fn => fn({ data: { msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 9, status: 'won', profit: '0.5', sell_price: '1.5' } } }));
    } finally { session.stop(); }
});

it('skips an unqualified proposal without stopping the bot or buying a contract', async () => {
    const symbol = '1HZ75V', listeners = new Set(), journal = jest.fn();
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: [100, 101, 102, 103, 104, 105], times: [100, 101, 102, 103, 104, 105] }, pip_size: 2 };
            if (request.ticks) return { msg_type: 'tick', subscription: { id: 'no-edge' }, tick: { symbol, epoch: 106, quote: 106, pip_size: 2 } };
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.proposal) return { proposal: { id: request.contract_type, ask_price: 1, payout: 1.5 } };
            return {};
        }) };
    const strategy = createAdaptiveResetProbabilityStrategy({ symbol, windowSize: 6, patternLength: 1, duration: 2, durationUnit: 's', minimumObservations: 1, minimumProbability: 50, margin: 90 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol], martingale: 1 }, strategy, journal, onStop: jest.fn() });
    try {
        await session.attach(); await flush(); await flush();
        expect(api.send.mock.calls.filter(([request]) => request.proposal)).toHaveLength(2);
        expect(api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
        expect(session.runtime.isEnabled()).toBe(true);
        expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'signal', status: 'skipped', reason: 'No proposal meets the entry thresholds' }));
    } finally { session.stop(); }
});

it('cancels a signal if another tick arrives while proposals are pending', async () => {
    const symbol = '1HZ75V', listeners = new Set(), pending = [];
    const tick = (epoch, price) => ({ msg_type: 'tick', subscription: { id: 'adaptive-stale' }, tick: { symbol, epoch, quote: price, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(request => {
            if (request.ticks_history) return Promise.resolve({ history: { prices: [100, 101, 102, 103, 104, 105], times: [100, 101, 102, 103, 104, 105] }, pip_size: 2 });
            if (request.ticks) return Promise.resolve(tick(106, 106));
            if (request.proposal_open_contract && request.subscribe) return Promise.resolve({ subscription: { id: 'contracts' } });
            if (request.proposal && pending.length < 2) return new Promise(resolve => pending.push(() => resolve({ proposal: { id: request.contract_type, ask_price: 1, payout: 1.5 } })));
            if (request.proposal) return Promise.resolve({ proposal: { id: request.contract_type, ask_price: 1, payout: 1.5 } });
            if (request.buy) return Promise.resolve({ buy: { contract_id: 9, buy_price: 1 } });
            return Promise.resolve({});
        }) };
    const strategy = createAdaptiveResetProbabilityStrategy({ symbol, windowSize: 6, patternLength: 1, duration: 2, durationUnit: 's', minimumObservations: 1, minimumProbability: 50 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: [symbol], martingale: 1 }, strategy, journal: jest.fn(), onStop: jest.fn() });
    try {
        await session.attach(); await flush();
        expect(pending).toHaveLength(2);
        listeners.forEach(fn => fn({ data: tick(107, 107) }));
        pending.forEach(resolve => resolve());
        await flush(); await flush();
        expect(api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
        expect(session.runtime.isEnabled()).toBe(true);
        expect(session.runtime.pendingBuys()).toBe(0);
        listeners.forEach(fn => fn({ data: tick(108, 108) }));
        await flush(); await flush();
        expect(api.send.mock.calls.some(([request]) => request.buy === 'RESETCALL')).toBe(true);
        listeners.forEach(fn => fn({ data: { msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 9, status: 'won', profit: '0.5', sell_price: '1.5' } } }));
    } finally { session.stop(); }
});

it('paginates historical prices in chronological order without placing historical trades', async () => {
    const ticks = jest.fn();
    const runtime = { captureQuote: true, staleBufferedAnalysisOnly: true, tick: ticks, resetWindow: jest.fn(), stop: jest.fn() };
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }),
        send: jest.fn(async request => {
            if (request.ticks) return { msg_type: 'tick', subscription: { id: 'page-ticks' }, tick: { symbol: '1HZ75V', epoch: 106, quote: 106, pip_size: 2 } };
            if (request.ticks_history) {
                const end = Number(request.end), start = Math.max(101, end - request.count + 1);
                const times = Array.from({ length: end - start + 1 }, (_, index) => start + index);
                return { history: { times, prices: times }, pip_size: 2 };
            }
            return {};
        }) };
    const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn(), symbol: '1HZ75V',
        initialHistoryTicks: 5, latestHistory: true, historyPageSize: 2, requireConsecutiveInitialHistory: true, capturePrecision: true });
    try {
        await stream.attach(); await stream.whenReady();
        expect(api.send.mock.calls.map(([request]) => request).filter(request => request.ticks_history).map(request => [request.end, request.count]))
            .toEqual([['105', 2], ['103', 2], ['101', 1]]);
        expect(ticks.mock.calls.map(call => [call[1], call[2], call[5]])).toEqual([
            [101, false, 101], [102, false, 102], [103, false, 103], [104, false, 104], [105, false, 105], [106, true, 106],
        ]);
    } finally { stream.detach(); }
});

it('stops rather than trading from an incomplete paginated history', async () => {
    const runtime = { captureQuote: true, staleBufferedAnalysisOnly: true, tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn() };
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }),
        send: jest.fn(async request => request.ticks
            ? { msg_type: 'tick', subscription: { id: 'bad-history' }, tick: { symbol: '1HZ75V', epoch: 106, quote: 106, pip_size: 2 } }
            : { history: { times: [], prices: [] } }) };
    const stream = createMirrorDerivStream({ runtime, getApi: () => api, journal: jest.fn(), onDisconnect: jest.fn(), symbol: '1HZ75V',
        initialHistoryTicks: 5, latestHistory: true, historyPageSize: 2, abortOnHistoryFailure: true, capturePrecision: true });
    try {
        await stream.attach();
        await expect(stream.whenReady()).rejects.toThrow('Initial history unavailable');
        expect(runtime.stop).toHaveBeenCalledWith(expect.stringContaining('Initial history unavailable'));
        expect(runtime.tick).not.toHaveBeenCalled();
    } finally { stream.detach(); }
});
