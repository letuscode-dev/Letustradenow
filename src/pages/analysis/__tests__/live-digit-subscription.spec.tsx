import { act, renderHook } from '@testing-library/react';
import chart_api from '@/external/bot-skeleton/services/api/chart-api';
import { subscribeToTicks, useAnalysisMarketData } from '../use-analysis-market-data';

jest.mock('@/external/bot-skeleton', () => ({
    api_base: { active_symbols: [{ symbol: '1HZ50V', display_name: 'Volatility 50 (1s) Index',
        market: 'synthetic_index', exchange_is_open: true, pip: 0.01 }] },
}));
jest.mock('@/external/bot-skeleton/services/api/chart-api', () => ({ __esModule: true, default: { api: null, init: jest.fn() } }));

const symbol = '1HZ50V';
const message = (id: string, epoch: number, quote: number) => ({
    msg_type: 'tick', subscription: { id }, tick: { symbol, epoch, quote },
});
const makeApi = () => {
    const listeners = new Set<(event: { data: any }) => void>();
    const api = {
        connection: { readyState: WebSocket.OPEN },
        forget: jest.fn().mockResolvedValue({}),
        onMessage: () => ({ subscribe: (listener: (event: { data: any }) => void) => {
            listeners.add(listener);
            return { unsubscribe: () => listeners.delete(listener) };
        } }),
        send: jest.fn(),
    };
    (chart_api as any).api = api;
    return { api, listeners, emit: (data: any) => [...listeners].forEach(listener => listener({ data })) };
};

afterEach(() => {
    jest.useRealTimers();
    (chart_api as any).api = null;
});

it('isolates its subscription from chart ticks, including messages received before acknowledgement', async () => {
    const { api, listeners, emit } = makeApi();
    let acknowledge!: (value: any) => void;
    api.send.mockReturnValue(new Promise(resolve => { acknowledge = resolve; }));
    const onTick = jest.fn();
    const interrupted = jest.fn();
    const pending = subscribeToTicks(symbol, () => 0.01, onTick, interrupted);
    await Promise.resolve();
    emit(message('chart', 1, 100.01));
    emit(message('analysis', 1, 100.02));
    emit(message('analysis', 2, 100.03));
    acknowledge({ subscription: { id: 'analysis' }, tick: { symbol, epoch: 1, quote: 100.02 } });
    const cleanup = await pending;
    expect(onTick.mock.calls.map(([tick]) => tick.digit)).toEqual([2, 3]);
    emit(message('chart', 3, 100.04));
    emit(message('analysis', 3, 100.05));
    expect(onTick.mock.calls.map(([tick]) => tick.digit)).toEqual([2, 3, 5]);
    emit({ msg_type: 'forget_all', echo_req: { forget_all: 'ticks' } });
    expect(interrupted).toHaveBeenCalledTimes(1);
    cleanup();
    expect(listeners.size).toBe(0);
    expect(api.forget).toHaveBeenCalledWith('analysis');
});

it.each(['reject', 'error response', 'missing id'])('removes the listener when subscription fails: %s', async failure => {
    const { api, listeners } = makeApi();
    if (failure === 'reject') api.send.mockRejectedValue(new Error('Unstable tick stream'));
    else if (failure === 'error response') api.send.mockResolvedValue({ error: { message: 'Unstable tick stream' } });
    else api.send.mockResolvedValue({ tick: { quote: 100, epoch: 1 } });
    await expect(subscribeToTicks(symbol, () => 0.01, jest.fn())).rejects.toThrow();
    expect(listeners.size).toBe(0);
});

it('retries an unstable subscription, clears the error on a live tick, and cleans up', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(100000);
    const { api, listeners } = makeApi();
    let attempts = 0;
    api.send.mockImplementation((request: any) => {
        if (request.ticks_history) return Promise.resolve({ history: { prices: [100.01], times: [1] } });
        attempts += 1;
        if (attempts === 1) return Promise.reject(new Error('Unstable tick stream'));
        return Promise.resolve({ subscription: { id: 'live' }, tick: { symbol, epoch: 2, quote: 100.02 } });
    });
    const { result, unmount } = renderHook(() => useAnalysisMarketData());
    await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
    expect(result.current.error).toBe('Unstable tick stream');
    expect(listeners.size).toBe(0);
    await act(async () => { await jest.advanceTimersByTimeAsync(2000); });
    expect(attempts).toBe(2);
    expect(result.current.error).toBe('');
    expect(result.current.status).toBe('live');
    expect(result.current.ticks.map(tick => tick.digit)).toEqual([1, 2]);
    unmount();
    expect(listeners.size).toBe(0);
    expect(api.forget).toHaveBeenCalledWith('live');
});

it('gives a newly attached subscription time to deliver a tick after a stall', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(100000);
    const { api, emit } = makeApi();
    let attempts = 0;
    let historyRequests = 0;
    api.send.mockImplementation((request: any) => {
        if (request.ticks_history) {
            historyRequests += 1;
            return Promise.resolve({ history: historyRequests === 1 ? { prices: [], times: [] }
                : { prices: [100.01, 100.02, 100.03, 100.04], times: [1, 2, 3, 4] } });
        }
        attempts += 1;
        return Promise.resolve({ subscription: { id: `live-${attempts}` },
            ...(attempts === 1 ? { tick: { symbol, epoch: 1, quote: 100.01 } } : {}) });
    });
    const { result, unmount } = renderHook(() => useAnalysisMarketData());
    await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
    await act(async () => { await jest.advanceTimersByTimeAsync(1000); emit(message('live-1', 2, 100.02)); });
    await act(async () => { await jest.advanceTimersByTimeAsync(9000); });
    expect(attempts).toBe(2);
    expect(result.current.ticks.map(tick => tick.digit)).toEqual([1, 2, 3, 4]);
    await act(async () => { await jest.advanceTimersByTimeAsync(6000); });
    expect(attempts).toBe(2);
    unmount();
});

it('starts the live subscription without waiting for the initial history request', async () => {
    const { api } = makeApi();
    api.send.mockImplementation((request: any) => request.ticks_history ? new Promise(() => undefined)
        : Promise.resolve({ subscription: { id: 'live' }, tick: { symbol, epoch: 2, quote: 100.02 } }));
    const { result, unmount } = renderHook(() => useAnalysisMarketData());
    await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
    expect(result.current.status).toBe('live');
    expect(result.current.ticks.map(tick => tick.digit)).toEqual([2]);
    unmount();
});
