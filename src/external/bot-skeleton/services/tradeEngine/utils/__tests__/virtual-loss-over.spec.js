import { createVirtualLossOverStrategy } from '../virtual-loss-over';

const symbol = '1HZ75V';
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const createRuntime = (config = {}, buyOverride = null) => {
    const strategy = createVirtualLossOverStrategy({ symbol, ...config });
    let id = 0;
    const buy = buyOverride || jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const events = [];
    const onStop = jest.fn();
    const runtime = strategy.createRuntime({ settings: { symbols: strategy.config.symbols }, strategy, buy, journal: event => events.push(event),
        refreshContract: async () => ({}), onStop, round: value => Math.round(value * 100) / 100 });
    return { runtime, buy, events, onStop };
};
const feed = (runtime, digits, start = 100) => digits.forEach((digit, index) => runtime.tick(digit, start + index, true, symbol));

it('applies configurable martingale to confirmed virtual-loss strategy contracts and resets after a win', async () => {
    const { runtime, buy } = createRuntime({ threshold2: 1, martingale: 2 });
    runtime.tick(0, 100, true, symbol);
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0, exit_spot_time: 101 });
    runtime.tick(0, 102, true, symbol);
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: 0.2, sell_price: 2.2, exit_spot_time: 103 });
    runtime.tick(0, 104, true, symbol);
    expect(buy.mock.calls.map(([order]) => order.stake)).toEqual([1, 2, 1]);
    await flush();
    runtime.settle({ contract_id: 3, status: 'won', profit: 0.1, sell_price: 1.1, exit_spot_time: 105 });
});

it('stops new trades at the loss limit while tracking an already open contract', async () => {
    const other = '1HZ10V';
    const { runtime, buy, onStop } = createRuntime({ symbols: [symbol, other], threshold2: 1, maxContracts: 2, stopLoss: 1, martingale: 2 });
    runtime.tick(0, 100, true, symbol);
    runtime.tick(0, 100, true, other);
    await flush();
    expect(buy).toHaveBeenCalledTimes(2);
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0, exit_spot_time: 101 });
    expect(onStop).toHaveBeenCalledWith('Stop loss reached');
    runtime.tick(0, 102, true, symbol);
    expect(buy).toHaveBeenCalledTimes(2);
    expect(runtime.tracker.active.size).toBe(1);
    runtime.settle({ contract_id: 2, status: 'lost', profit: -1, sell_price: 0, exit_spot_time: 101 });
    expect(runtime.tracker.active.size).toBe(0);
    expect(runtime.risk.totalProfit).toBe(-2);
});

it('trades only Over 2 after the default four consecutive virtual losses', async () => {
    const { runtime, buy } = createRuntime();
    feed(runtime, [9, 2, 0, 1]);
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(2, 104, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy).toHaveBeenCalledWith({ barrier: 2, stake: 1, symbol, contractType: 'DIGITOVER', duration: 1 });
    await flush();
    expect(runtime.risk.trackers).toHaveLength(1);
    expect(runtime.risk.trackers[0]).toMatchObject({ barrier: 2, virtualContracts: 5, virtualWins: 1,
        virtualLosses: 4, consecutiveVirtualLosses: 4, actualTrades: 1, state: 'CONTRACT_ACTIVE' });
});

it.each([1, 5, 10])('executes only after the configured %i virtual losses', threshold2 => {
    const { runtime, buy } = createRuntime({ threshold2 });
    feed(runtime, Array(threshold2 - 1).fill(0));
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(2, 100 + threshold2 - 1, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ barrier: 2, contractType: 'DIGITOVER' });
});

it('requires only two losses when the Over 2 threshold is configured to two', async () => {
    const { runtime, buy } = createRuntime({ threshold2: 2 });
    feed(runtime, [6, 8, 2]);
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(0, 103, true, symbol);
    expect(buy.mock.calls[0][0]).toMatchObject({ barrier: 2, stake: 1 });
    await flush();
});

it('ignores legacy Over 1 settings and never creates or buys an Over 1 tracker', async () => {
    const { runtime, buy } = createRuntime({ enableOver1: 1, threshold1: 2, threshold2: 3, stake1: 9, priority: 'OVER1' });
    feed(runtime, [0, 1]);
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(2, 102, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ barrier: 2, stake: 1 });
    expect(runtime.risk.trackers.map(item => item.barrier)).toEqual([2]);
    await flush();
});

it('resets a virtual loss streak after an Over 2 virtual win', async () => {
    const { runtime, buy } = createRuntime({ threshold2: 2 });
    feed(runtime, [2, 3, 0]);
    expect(buy).not.toHaveBeenCalled();
    expect(runtime.risk.trackers[0]).toMatchObject({ virtualContracts: 3, virtualWins: 1, virtualLosses: 2, consecutiveVirtualLosses: 1 });
    runtime.tick(1, 103, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    await flush();
});

it('requires a fresh virtual loss sequence after settlement and keeps the stake fixed', async () => {
    const { runtime, buy } = createRuntime({ threshold2: 3 });
    feed(runtime, [2, 0, 1]);
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 103 });
    feed(runtime, [0, 1], 104);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(2, 106, true, symbol);
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ barrier: 2, stake: 1 });
    await flush();
});

it('tracks every market separately and applies the contract limit across the scanner', async () => {
    const other = '1HZ10V';
    const { runtime, buy } = createRuntime({ symbols: [symbol, other], threshold2: 2, maxContracts: 1 });
    runtime.tick(0, 100, true, symbol);
    runtime.tick(0, 200, true, other);
    runtime.tick(1, 101, true, symbol);
    expect(buy.mock.calls[0][0]).toMatchObject({ symbol, barrier: 2 });
    runtime.tick(2, 201, true, other);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(runtime.risk.trackers.find(item => item.symbol === other))
        .toMatchObject({ barrier: 2, virtualContracts: 2, missedSignals: 1, consecutiveVirtualLosses: 0 });
    await flush();
});

it('settles concurrent Over 2 contracts independently by market and uses the configured fixed stake', async () => {
    const other = '1HZ10V';
    const { runtime, buy } = createRuntime({ symbols: [symbol, other], threshold2: 2, maxContracts: 2,
        useSharedStake: 0, stake2: 0.7, actualDuration: 3 });
    runtime.tick(0, 100, true, other);
    runtime.tick(1, 101, true, other);
    runtime.tick(0, 1000, true, symbol);
    runtime.tick(2, 1001, true, symbol);
    expect(buy.mock.calls.map(([order]) => [order.symbol, order.barrier, order.stake, order.duration]))
        .toEqual([[other, 2, 0.7, 3], [symbol, 2, 0.7, 3]]);
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-0.7', sell_price: '0' });
    expect(runtime.risk.trackers.find(item => item.symbol === other)).toMatchObject({ actualLosses: 1, state: 'VIRTUAL_OBSERVATION' });
    expect(runtime.risk.trackers.find(item => item.symbol === symbol)).toMatchObject({ actualLosses: 0, state: 'CONTRACT_ACTIVE' });
    runtime.tick(0, 102, true, other);
    expect(runtime.risk.trackers.find(item => item.symbol === other).consecutiveVirtualLosses).toBe(1);
    runtime.settle({ contract_id: 2, status: 'won', profit: '0.4', sell_price: '1.1' });
    expect(runtime.risk).toMatchObject({ actualWins: 1, actualLosses: 1, totalProfit: -0.3 });
});

it('keeps gap resets independent for each market', () => {
    const other = '1HZ10V';
    const { runtime } = createRuntime({ symbols: [symbol, other], threshold2: 2 });
    runtime.tick(0, 100, true, symbol);
    runtime.tick(0, 200, true, other);
    runtime.resetWindow(symbol);
    expect(runtime.risk.trackers.find(item => item.symbol === symbol).consecutiveVirtualLosses).toBe(0);
    expect(runtime.risk.trackers.find(item => item.symbol === other).consecutiveVirtualLosses).toBe(1);
});

it('simulates non-overlapping multi-tick Over 2 contracts without buying in virtual-only mode', () => {
    const { runtime, buy, events } = createRuntime({ virtualDuration: 2, threshold2: 2, mode: 'VIRTUAL' });
    feed(runtime, [9, 0, 9, 2]);
    expect(buy).not.toHaveBeenCalled();
    expect(runtime.risk.trackers[0]).toMatchObject({ barrier: 2, virtualContracts: 2, virtualLosses: 2, consecutiveVirtualLosses: 0 });
    expect(events.filter(event => event.type === 'virtual_signal').map(event => event.barrier)).toEqual([2]);
});

it.each(['VIRTUAL', 'LIVE'])('continues analyzing ticks delivered during %s signal logging', mode => {
    const strategy = createVirtualLossOverStrategy({ symbol, threshold2: 2, mode });
    const buy = jest.fn();
    let runtime;
    const journal = event => {
        if (event.type === (mode === 'VIRTUAL' ? 'virtual_signal' : 'missed')) runtime.tick(0, 102, true, symbol);
    };
    runtime = strategy.createRuntime({ strategy, buy, journal, refreshContract: async () => ({}), round: value => value });
    if (mode === 'LIVE') runtime.pauseExecution();
    feed(runtime, [0, 1]);
    expect(buy).not.toHaveBeenCalled();
    expect(runtime.risk.trackers[0]).toMatchObject({ virtualContracts: 3, consecutiveVirtualLosses: 1, state: 'VIRTUAL_OBSERVATION' });
});

it('never executes a historical signal after its entry opportunity', () => {
    const { runtime, buy } = createRuntime({ threshold2: 2 });
    runtime.tick(0, 100, false, symbol);
    runtime.tick(1, 101, false, symbol);
    expect(buy).not.toHaveBeenCalled();
    expect(runtime.risk.trackers[0]).toMatchObject({ missedSignals: 1, consecutiveVirtualLosses: 0 });
    runtime.tick(2, 102, true, symbol);
    expect(buy).not.toHaveBeenCalled();
});

it.each([
    [{ stopLoss: 1 }, { status: 'lost', profit: '-1', sell_price: '0' }, 'Stop loss reached'],
    [{ takeProfit: 0.5 }, { status: 'won', profit: '0.5', sell_price: '1.5' }, 'Take profit reached'],
    [{ maxLosses: 1 }, { status: 'lost', profit: '-1', sell_price: '0' }, 'Maximum consecutive actual losses reached'],
    [{ maxTrades: 1 }, { status: 'won', profit: '0.5', sell_price: '1.5' }, 'Maximum trades reached'],
])('stops trading after a configured actual session limit', async (config, outcome, reason) => {
    const { runtime, buy, onStop } = createRuntime({ threshold2: 2, ...config });
    feed(runtime, [0, 1]);
    await flush();
    runtime.settle({ contract_id: 1, exit_spot_time: 101, ...outcome });
    expect(onStop).toHaveBeenCalledWith(reason);
    feed(runtime, [0, 1, 0], 102);
    expect(buy).toHaveBeenCalledTimes(1);
});

it('continues monitoring another market’s contract after a take-profit stop', async () => {
    const other = '1HZ10V';
    const { runtime, buy, onStop } = createRuntime({ symbols: [symbol, other], threshold2: 2, maxContracts: 2, takeProfit: 0.5 });
    [symbol, other].forEach(market => { runtime.tick(0, 100, true, market); runtime.tick(1, 101, true, market); });
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: '0.5', sell_price: '1.5', exit_spot_time: 102 });
    expect(onStop).toHaveBeenCalledWith('Take profit reached');
    expect(runtime.tracker.active.size).toBe(1);
    feed(runtime, [0, 1], 103);
    expect(buy).toHaveBeenCalledTimes(2);
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 102 });
    expect(runtime.risk).toMatchObject({ actualTrades: 2, actualWins: 1, actualLosses: 1, totalProfit: -0.5 });
    const message = createVirtualLossOverStrategy({ symbol }).formatJournal({ type: 'stop', reason: 'Take profit reached', statistics: runtime.risk }, 'USD').message;
    expect(message).toContain('Actual trades: 2 | Wins: 1 | Losses: 1 | Session profit: -0.5 USD');
});

it('handles settlement before purchase confirmation without losing or duplicating the result', async () => {
    let confirm;
    const buy = jest.fn(() => new Promise(resolve => { confirm = resolve; }));
    const { runtime } = createRuntime({ threshold2: 2 }, buy);
    feed(runtime, [0, 1]);
    runtime.settle({ contract_id: 7, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 102 });
    confirm({ buy: { contract_id: 7, buy_price: 1 } });
    await flush();
    runtime.settle({ contract_id: 7, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 102 });
    expect(runtime.risk).toMatchObject({ actualTrades: 1, actualLosses: 1, totalProfit: -1 });
    expect(runtime.risk.trackers[0]).toMatchObject({ barrier: 2, state: 'VIRTUAL_OBSERVATION', actualLosses: 1, contractId: null });
});

it('retains an early exit time when a less complete duplicate arrives before purchase confirmation', async () => {
    let confirm;
    const buy = jest.fn().mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }))
        .mockImplementation(async order => ({ buy: { contract_id: 8, buy_price: order.stake } }));
    const { runtime } = createRuntime({ threshold2: 2 }, buy);
    feed(runtime, [0, 1]);
    runtime.settle({ contract_id: 7, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 104 });
    runtime.settle({ contract_id: 7, status: 'lost', profit: '-1', sell_price: '0' });
    confirm({ buy: { contract_id: 7, buy_price: 1 } });
    await flush();
    feed(runtime, [0, 1, 2], 102);
    expect(buy).toHaveBeenCalledTimes(1);
    feed(runtime, [0, 1], 105);
    expect(buy).toHaveBeenCalledTimes(2);
    await flush();
});

it.each([
    [{ stopLoss: 1 }, { status: 'lost', profit: '-1', sell_price: '0' }, 'Stop loss reached'],
    [{ takeProfit: 0.5 }, { status: 'won', profit: '0.5', sell_price: '1.5' }, 'Take profit reached'],
    [{ maxLosses: 1 }, { status: 'lost', profit: '-1', sell_price: '0' }, 'Maximum consecutive actual losses reached'],
    [{ maxTrades: 1 }, { status: 'won', profit: '0.5', sell_price: '1.5' }, 'Maximum trades reached'],
])('applies a session limit before display callbacks can trigger a new order', async (config, outcome, reason) => {
    const other = '1HZ10V';
    const strategy = createVirtualLossOverStrategy({ symbols: [symbol, other], threshold2: 2, ...config });
    const buy = jest.fn(async order => ({ buy: { contract_id: 1, buy_price: order.stake } }));
    const callbacks = [];
    let runtime;
    runtime = strategy.createRuntime({ strategy, buy, journal: jest.fn(), refreshContract: async () => ({}), round: value => value,
        onStop: () => callbacks.push('stop'), onContractUpdate: () => {
            callbacks.push('display');
            runtime.tick(0, 102, true, other);
            runtime.tick(1, 103, true, other);
        } });
    feed(runtime, [0, 1]);
    await flush();
    runtime.settle({ contract_id: 1, exit_spot_time: 101, ...outcome });
    expect(runtime.risk).toMatchObject({ stopped: true, stopReason: reason });
    expect(buy).toHaveBeenCalledTimes(1);
    expect(callbacks).toEqual(['display', 'stop']);
});

it('updates settlement state before display callbacks analyze another market', async () => {
    const other = '1HZ10V';
    const strategy = createVirtualLossOverStrategy({ symbols: [symbol, other], threshold2: 2 });
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    let observedProfit;
    let runtime;
    runtime = strategy.createRuntime({ strategy, buy, journal: jest.fn(), refreshContract: async () => ({}), round: value => value,
        onContractUpdate: () => {
            observedProfit = runtime.risk.totalProfit;
            runtime.tick(0, 102, true, other);
            runtime.tick(1, 103, true, other);
        } });
    feed(runtime, [0, 1]);
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 101 });
    expect(observedProfit).toBe(-1);
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ symbol: other, barrier: 2 });
    await flush();
});

it('applies stop loss before displaying a purchase with an early buffered settlement', async () => {
    const other = '1HZ10V';
    const strategy = createVirtualLossOverStrategy({ symbols: [symbol, other], threshold2: 2, stopLoss: 1 });
    let confirm;
    const buy = jest.fn(() => new Promise(resolve => { confirm = resolve; }));
    let runtime;
    runtime = strategy.createRuntime({ strategy, buy, journal: jest.fn(), refreshContract: async () => ({}), round: value => value,
        onPurchase: () => { runtime.tick(0, 102, true, other); runtime.tick(1, 103, true, other); } });
    feed(runtime, [0, 1]);
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 101 });
    confirm({ buy: { contract_id: 1, buy_price: 1 } });
    await flush();
    expect(runtime.risk).toMatchObject({ stopped: true, stopReason: 'Stop loss reached' });
    expect(buy).toHaveBeenCalledTimes(1);
});

it('continues tracking a submitted purchase if journal output fails', async () => {
    const strategy = createVirtualLossOverStrategy({ symbol, threshold2: 2 });
    const buy = jest.fn(async order => ({ buy: { contract_id: 9, buy_price: order.stake } }));
    const runtime = strategy.createRuntime({ strategy, buy, journal: () => { throw new Error('journal unavailable'); },
        refreshContract: async () => ({}), round: value => value });
    feed(runtime, [0, 1]);
    await flush();
    expect(runtime.tracker.active.has('9')).toBe(true);
    runtime.settle({ contract_id: 9, status: 'lost', profit: '-1', sell_price: '0' });
    expect(runtime.risk).toMatchObject({ actualTrades: 1, actualLosses: 1, totalProfit: -1 });
});

it.each([
    ['threshold2', 0], ['threshold2', -1], ['threshold2', 2.5], ['threshold2', Number.MAX_SAFE_INTEGER + 1], ['virtualDuration', 0], ['actualDuration', 4],
    ['maxContracts', 3], ['mode', 'unknown'], ['stopLoss', -1], ['stake2', 0], ['enableOver2', 0],
])('rejects invalid %s configuration', (name, value) => {
    expect(() => createVirtualLossOverStrategy({ symbol, [name]: value })).toThrow();
});
