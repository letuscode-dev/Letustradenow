import chart_api from '@/external/bot-skeleton/services/api/chart-api';
import { evaluateDigitCrossover } from '@/features/strategy-hub/strategies/digit-crossover';
import DigitPanel from '@/pages/bot-builder/digit-panel/digit-panel';
import { act, render, renderHook, screen, within } from '@testing-library/react';
import { parseTick, subscribeToTicks, useAnalysisMarketData } from '../use-analysis-market-data';

jest.mock('@/external/bot-skeleton', () => ({
    api_base: { active_symbols: [{ symbol: '1HZ50V', display_name: 'Volatility 50 (1s) Index',
        market: 'synthetic_index', exchange_is_open: true, pip: 0.01 }] },
}));
jest.mock('@/external/bot-skeleton/services/api/chart-api', () => ({ __esModule: true, default: { api: null, init: jest.fn() } }));
jest.mock('@/pages/bot-builder/digit-panel/trade-market', () => ({
    readTradeMarket: () => ({ market: 'synthetic_index', submarket: 'random_index', symbol: '1HZ50V',
        options: [{ label: 'Volatility 50 (1s) Index', value: '1HZ50V' }] }),
    applyTradeSymbol: jest.fn(),
}));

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

it('uses market precision and trailing zeroes when producing crossover digits', () => {
    const previous = parseTick({ epoch: 1, quote: 100.2 }, 0.01);
    const current = parseTick({ epoch: 2, quote: 100.24 }, 0.01);
    expect([previous.digit, current.digit]).toEqual([0, 4]);
    expect(evaluateDigitCrossover([previous, current], 'over3')).toMatchObject({ contract_type: 'DIGITOVER', barrier: 3 });
    expect(parseTick({ epoch: 3, quote: 100.2 }, 0.001).digit).toBe(0);
});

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

it.each(['rejection', 'response'])('reuses an existing market subscription on AlreadySubscribed %s without forgetting it', async mode => {
    const { api, emit, listeners } = makeApi();
    if (mode === 'rejection') api.send.mockRejectedValue({ error: { code: 'AlreadySubscribed' } });
    else api.send.mockResolvedValue({ error: { code: 'AlreadySubscribed' } });
    const onTick = jest.fn();
    const interrupted = jest.fn();
    const cleanup = await subscribeToTicks(symbol, () => 0.01, onTick, interrupted);
    emit(message('existing-chart', 10, 100.07));
    emit(message('existing-chart', 11, 100.08));
    expect(onTick.mock.calls.map(([tick]) => tick.digit)).toEqual([7, 8]);
    emit({ msg_type: 'forget', echo_req: { forget: 'other-stream' } });
    expect(interrupted).not.toHaveBeenCalled();
    emit({ msg_type: 'forget', echo_req: { forget: 'existing-chart' } });
    expect(interrupted).toHaveBeenCalledTimes(1);
    cleanup();
    expect(listeners.size).toBe(0);
    expect(api.forget).not.toHaveBeenCalled();
});

it('processes an existing subscription tick received before the duplicate-request response', async () => {
    const { api, emit } = makeApi();
    let reject!: (value: any) => void;
    api.send.mockReturnValue(new Promise((_resolve, rejectPromise) => { reject = rejectPromise; }));
    const onTick = jest.fn();
    const pending = subscribeToTicks(symbol, () => 0.01, onTick);
    await Promise.resolve();
    emit(message('existing-chart', 10, 100.07));
    reject({ code: 'AlreadySubscribed' });
    const cleanup = await pending;
    expect(onTick.mock.calls.map(([tick]) => tick.digit)).toEqual([7]);
    cleanup();
    expect(api.forget).not.toHaveBeenCalled();
});

it('updates the Bot Builder digit panel from an existing market subscription', async () => {
    const { api, emit } = makeApi();
    api.send.mockImplementation((request: any) => request.ticks_history
        ? Promise.resolve({ history: { prices: [100.01, 100.02], times: [1, 2] } })
        : Promise.reject({ error: { code: 'AlreadySubscribed' } }));
    const { unmount } = render(<DigitPanel onClose={jest.fn()} />);
    await act(async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); });
    await act(async () => { emit(message('builder-chart', 3, 100.02)); });
    const digits = within(screen.getByRole('list', { name: 'Digit percentages' })).getAllByRole('listitem');
    expect(digits[1]).toHaveTextContent('33.3%');
    expect(digits[2]).toHaveTextContent('66.7%');
    expect(screen.getByLabelText('Latest digits')).toHaveTextContent('122');
    await act(async () => { emit(message('builder-chart', 4, 100.03)); });
    expect(digits[1]).toHaveTextContent('25.0%');
    expect(digits[2]).toHaveTextContent('50.0%');
    expect(digits[3]).toHaveTextContent('25.0%');
    expect(screen.getByLabelText('Latest digits')).toHaveTextContent('1223');
    unmount();
    expect(api.forget).not.toHaveBeenCalled();
});

it('reconnects and keeps updating after the chart forgets a shared subscription', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(100000);
    const { api, emit } = makeApi();
    let subscriptions = 0;
    api.send.mockImplementation((request: any) => {
        if (request.ticks_history) return Promise.resolve({ history: { prices: [100.01], times: [1] } });
        subscriptions += 1;
        if (subscriptions === 1) return Promise.reject({ code: 'AlreadySubscribed' });
        return Promise.resolve({ subscription: { id: 'analysis-new' }, tick: { symbol, epoch: 3, quote: 100.03 } });
    });
    const { result, unmount } = renderHook(() => useAnalysisMarketData());
    await act(async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); });
    await act(async () => { emit(message('chart-shared', 2, 100.02)); });
    await act(async () => {
        emit({ msg_type: 'forget', echo_req: { forget: 'chart-shared' } });
        await jest.advanceTimersByTimeAsync(400);
    });
    expect(subscriptions).toBe(2);
    await act(async () => { emit(message('analysis-new', 4, 100.04)); });
    expect(result.current.ticks.map(tick => tick.digit)).toEqual([1, 2, 3, 4]);
    unmount();
    expect(api.forget).toHaveBeenCalledTimes(1);
    expect(api.forget).toHaveBeenCalledWith('analysis-new');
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
