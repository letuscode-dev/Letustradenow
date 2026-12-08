import { createVirtualLossOverStrategy } from '../virtual-loss-over';

const symbol = '1HZ75V';
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const createRuntime = (config = {}, buyOverride = null) => {
    const strategy = createVirtualLossOverStrategy({ symbol, ...config });
    let id = 0;
    const buy = buyOverride || jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const events = [];
    const onStop = jest.fn();
    const runtime = strategy.createRuntime({ settings: { symbols: [symbol] }, strategy, buy, journal: event => events.push(event),
        refreshContract: async () => ({}), onStop, round: value => Math.round(value * 100) / 100 });
    return { runtime, buy, events, onStop };
};
const feed = (runtime, digits, start = 100) => digits.forEach((digit, index) => runtime.tick(digit, start + index, true, symbol));

it('starts the default Over 1 trade exactly after two virtual losses and records independent counters', async () => {
    const { runtime, buy } = createRuntime();
    feed(runtime, [7, 5, 0]);
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(1, 103, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy).toHaveBeenCalledWith({ barrier: 1, stake: 1, symbol, contractType: 'DIGITOVER', duration: 1 });
    await flush();
    expect(runtime.risk.trackers[0]).toMatchObject({ virtualContracts: 4, virtualWins: 2, virtualLosses: 2,
        consecutiveVirtualLosses: 2, actualTrades: 1, state: 'CONTRACT_ACTIVE' });
    expect(runtime.risk.trackers[1]).toMatchObject({ virtualContracts: 4, consecutiveVirtualLosses: 2, actualTrades: 0 });
});

it('resets a virtual loss streak after a virtual win', async () => {
    const { runtime, buy } = createRuntime({ enableOver2: 0 });
    feed(runtime, [0, 8, 0]);
    expect(buy).not.toHaveBeenCalled();
    expect(runtime.risk.trackers[0]).toMatchObject({ virtualContracts: 3, virtualWins: 1, virtualLosses: 2, consecutiveVirtualLosses: 1 });
    runtime.tick(1, 103, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    await flush();
});

it('requires the configured third loss and never carries a missed signal forward', async () => {
    const { runtime, buy } = createRuntime({ enableOver1: 0, threshold2: 3 });
    feed(runtime, [9, 2, 0]);
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(1, 103, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ barrier: 2 });
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 104 });
    feed(runtime, [0, 1], 105);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.tick(2, 107, true, symbol);
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ barrier: 2, stake: 1 });
});

it('requires three losses for Over 1 when configured', async () => {
    const { runtime, buy } = createRuntime({ enableOver2: 0, threshold1: 3 });
    feed(runtime, [8, 1, 0]);
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(1, 103, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ barrier: 1, stake: 1 });
    await flush();
});

it('enters Over 2 after two losses when its threshold is configured to two', async () => {
    const { runtime, buy } = createRuntime({ threshold2: 2 });
    feed(runtime, [6, 8, 2]);
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(0, 103, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ barrier: 2, stake: 1 });
    await flush();
});

it.each([
    ['OVER1', 1], ['OVER2', 2], ['ALTERNATE', 1], ['BOTH', 1],
])('uses %s when both trackers trigger and only one contract is permitted', async (priority, barrier) => {
    const { runtime, buy } = createRuntime({ threshold1: 2, threshold2: 2, priority });
    feed(runtime, [0, 1]);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0].barrier).toBe(barrier);
    const skipped = runtime.risk.trackers.find(item => item.barrier !== barrier);
    expect(skipped).toMatchObject({ missedSignals: 1, consecutiveVirtualLosses: 0, state: 'VIRTUAL_OBSERVATION' });
    await flush();
});

it('alternates simultaneous priority after the first contract settles', async () => {
    const { runtime, buy } = createRuntime({ threshold1: 2, threshold2: 2, priority: 'ALTERNATE' });
    feed(runtime, [0, 1]);
    await flush();
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.5', sell_price: '1.5', exit_spot_time: 101 });
    feed(runtime, [0, 1], 102);
    expect(buy.mock.calls.map(([order]) => order.barrier)).toEqual([1, 2]);
    await flush();
});

it('does not advance alternate priority when both signals are historical and missed', async () => {
    const { runtime, buy } = createRuntime({ threshold1: 2, threshold2: 2, priority: 'ALTERNATE' });
    runtime.tick(0, 100, false, symbol);
    runtime.tick(1, 101, false, symbol);
    expect(buy).not.toHaveBeenCalled();
    feed(runtime, [0, 1], 102);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0].barrier).toBe(1);
    await flush();
});

it('buys both simultaneous signals with independent fixed stakes when two contracts are permitted', async () => {
    const { runtime, buy } = createRuntime({ threshold1: 2, threshold2: 2, priority: 'BOTH', maxContracts: 2,
        useSharedStake: 0, stake1: 0.35, stake2: 0.7, actualDuration: 3 });
    feed(runtime, [0, 1]);
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls.map(([order]) => [order.barrier, order.stake, order.duration])).toEqual([[1, 0.35, 3], [2, 0.7, 3]]);
    await flush();
    expect(runtime.tracker.active.size).toBe(2);
    runtime.settle({ contract_id: 2, status: 'lost', profit: '-0.7', sell_price: '0', exit_spot_time: 102 });
    expect(runtime.risk.trackers[1]).toMatchObject({ state: 'VIRTUAL_OBSERVATION', actualLosses: 1, consecutiveVirtualLosses: 0 });
    expect(runtime.risk.trackers[0]).toMatchObject({ state: 'CONTRACT_ACTIVE', actualLosses: 0 });
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.3', sell_price: '0.65', exit_spot_time: 102 });
    expect(runtime.risk).toMatchObject({ actualTrades: 2, actualWins: 1, actualLosses: 1, totalProfit: -0.4 });
});

it('tracks each 1-second market independently and applies the contract limit across markets', async () => {
    const other = '1HZ10V';
    const { runtime, buy } = createRuntime({ symbols: [symbol, other], enableOver2: 0, threshold1: 2, maxContracts: 1 });
    runtime.tick(0, 100, true, symbol);
    runtime.tick(0, 200, true, other);
    runtime.tick(1, 101, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ symbol, barrier: 1 });
    runtime.tick(1, 201, true, other);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(runtime.risk.trackers.find(item => item.symbol === other && item.barrier === 1))
        .toMatchObject({ virtualContracts: 2, missedSignals: 1, consecutiveVirtualLosses: 0 });
    const message = createVirtualLossOverStrategy({ symbols: [symbol, other] }).formatJournal({
        type: 'missed', symbol: other, barrier: 1, reason: 'Contract limit', statistics: runtime.risk,
    }, 'USD').message;
    expect(message).toContain(`Market: ${other}`);
    expect(message).toContain('Over 1: virtual 2');
    await flush();
});

it('settles same-barrier contracts independently by market, without borrowing another market’s tick time', async () => {
    const other = '1HZ10V';
    const { runtime, buy } = createRuntime({ symbols: [symbol, other], enableOver2: 0, threshold1: 2, maxContracts: 2 });
    runtime.tick(0, 100, true, other);
    runtime.tick(1, 101, true, other);
    runtime.tick(0, 1000, true, symbol);
    runtime.tick(1, 1001, true, symbol);
    expect(buy.mock.calls.map(([order]) => [order.symbol, order.barrier])).toEqual([[other, 1], [symbol, 1]]);
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0' });
    expect(runtime.risk.trackers.find(item => item.symbol === other && item.barrier === 1))
        .toMatchObject({ actualLosses: 1, state: 'VIRTUAL_OBSERVATION' });
    expect(runtime.risk.trackers.find(item => item.symbol === symbol && item.barrier === 1))
        .toMatchObject({ actualLosses: 0, state: 'CONTRACT_ACTIVE' });
    runtime.tick(0, 102, true, other);
    expect(runtime.risk.trackers.find(item => item.symbol === other && item.barrier === 1).consecutiveVirtualLosses).toBe(1);
    runtime.settle({ contract_id: 2, status: 'won', profit: '0.5', sell_price: '1.5' });
    expect(runtime.risk).toMatchObject({ actualWins: 1, actualLosses: 1, totalProfit: -0.5 });
});

it('keeps alternate priority and gap resets independent for each market', async () => {
    const other = '1HZ10V';
    const { runtime, buy } = createRuntime({ symbols: [symbol, other], threshold1: 2, threshold2: 2, maxContracts: 2, priority: 'ALTERNATE' });
    runtime.tick(0, 100, true, symbol);
    runtime.tick(0, 200, true, other);
    runtime.resetWindow(symbol);
    expect(runtime.risk.trackers.find(item => item.symbol === symbol && item.barrier === 1).consecutiveVirtualLosses).toBe(0);
    expect(runtime.risk.trackers.find(item => item.symbol === other && item.barrier === 1).consecutiveVirtualLosses).toBe(1);
    runtime.tick(1, 201, true, other);
    runtime.tick(0, 101, true, symbol);
    runtime.tick(1, 102, true, symbol);
    expect(buy.mock.calls.map(([order]) => [order.symbol, order.barrier])).toEqual([[other, 1], [symbol, 1]]);
    await flush();
});

it('continues monitoring the other contract after a take-profit stop', async () => {
    const { runtime, buy, onStop } = createRuntime({ threshold1: 2, threshold2: 2, priority: 'BOTH', maxContracts: 2, takeProfit: 0.5 });
    feed(runtime, [0, 1]);
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: '0.5', sell_price: '1.5', exit_spot_time: 102 });
    expect(onStop).toHaveBeenCalledWith('Take profit reached');
    expect(runtime.tracker.active.size).toBe(1);
    feed(runtime, [0, 1], 103);
    expect(buy).toHaveBeenCalledTimes(2);
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 102 });
    expect(runtime.risk).toMatchObject({ actualTrades: 2, actualWins: 1, actualLosses: 1, totalProfit: -0.5 });
    expect(runtime.tracker.active.size).toBe(0);
    const message = createVirtualLossOverStrategy({ symbol }).formatJournal({ type: 'stop', reason: 'Take profit reached', statistics: runtime.risk }, 'USD').message;
    expect(message).toContain('Actual trades: 2 | Wins: 1 | Losses: 1 | Session profit: -0.5 USD');
    expect(message).not.toContain('undefined');
});

it('continues the other tracker during an actual contract and drops a signal when the limit is full', async () => {
    const { runtime, buy } = createRuntime({ threshold1: 2, threshold2: 3 });
    feed(runtime, [0, 1]);
    await flush();
    runtime.tick(0, 102, true, symbol);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(runtime.risk.trackers[0]).toMatchObject({ virtualContracts: 2, state: 'CONTRACT_ACTIVE' });
    expect(runtime.risk.trackers[1]).toMatchObject({ virtualContracts: 3, missedSignals: 1, consecutiveVirtualLosses: 0 });
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 102 });
    runtime.tick(0, 102, true, symbol);
    expect(runtime.risk.trackers[0].virtualContracts).toBe(2);
    feed(runtime, [0, 1], 103);
    expect(buy).toHaveBeenCalledTimes(2);
    await flush();
});

it('simulates non-overlapping multi-tick contracts and never buys in virtual-only mode', () => {
    const { runtime, buy, events } = createRuntime({ virtualDuration: 2, threshold1: 2, threshold2: 2, mode: 'VIRTUAL' });
    feed(runtime, [9, 0, 9, 1]);
    expect(buy).not.toHaveBeenCalled();
    expect(runtime.risk.trackers[0]).toMatchObject({ virtualContracts: 2, virtualLosses: 2, consecutiveVirtualLosses: 0 });
    expect(events.filter(event => event.type === 'virtual_signal').map(event => event.barrier)).toEqual([1, 2]);
});

it.each([
    [{ stopLoss: 1 }, { status: 'lost', profit: '-1', sell_price: '0' }, 'Stop loss reached'],
    [{ takeProfit: 0.5 }, { status: 'won', profit: '0.5', sell_price: '1.5' }, 'Take profit reached'],
    [{ maxLosses: 1 }, { status: 'lost', profit: '-1', sell_price: '0' }, 'Maximum consecutive actual losses reached'],
    [{ maxTrades: 1 }, { status: 'won', profit: '0.5', sell_price: '1.5' }, 'Maximum trades reached'],
])('stops trading after a configured actual session limit', async (config, outcome, reason) => {
    const { runtime, buy, onStop } = createRuntime(config);
    feed(runtime, [0, 1]);
    await flush();
    runtime.settle({ contract_id: 1, exit_spot_time: 101, ...outcome });
    expect(onStop).toHaveBeenCalledWith(reason);
    feed(runtime, [0, 1, 0], 102);
    expect(buy).toHaveBeenCalledTimes(1);
});

it('handles settlement before purchase confirmation without losing or duplicating the result', async () => {
    let confirm;
    const buy = jest.fn(() => new Promise(resolve => { confirm = resolve; }));
    const { runtime } = createRuntime({ enableOver2: 0 }, buy);
    feed(runtime, [0, 1]);
    runtime.settle({ contract_id: 7, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 102 });
    confirm({ buy: { contract_id: 7, buy_price: 1 } });
    await flush();
    runtime.settle({ contract_id: 7, status: 'lost', profit: '-1', sell_price: '0', exit_spot_time: 102 });
    expect(runtime.risk).toMatchObject({ actualTrades: 1, actualLosses: 1, totalProfit: -1 });
    expect(runtime.risk.trackers[0]).toMatchObject({ state: 'VIRTUAL_OBSERVATION', actualLosses: 1, contractId: null });
});

it('continues tracking a submitted purchase if journal output fails', async () => {
    const strategy = createVirtualLossOverStrategy({ symbol, enableOver2: 0 });
    const buy = jest.fn(async order => ({ buy: { contract_id: 9, buy_price: order.stake } }));
    const runtime = strategy.createRuntime({ strategy, buy, journal: () => { throw new Error('journal unavailable'); },
        refreshContract: async () => ({}), round: value => value });
    feed(runtime, [0, 1]);
    await flush();
    expect(buy).toHaveBeenCalledTimes(1);
    expect(runtime.tracker.active.has('9')).toBe(true);
    runtime.settle({ contract_id: 9, status: 'lost', profit: '-1', sell_price: '0' });
    expect(runtime.risk).toMatchObject({ actualTrades: 1, actualLosses: 1, totalProfit: -1 });
});

it.each([
    ['threshold1', 1], ['threshold2', 4], ['virtualDuration', 0], ['actualDuration', 4],
    ['maxContracts', 3], ['priority', 'unknown'], ['mode', 'unknown'], ['stopLoss', -1], ['stake1', 0],
])('rejects invalid %s configuration', (name, value) => {
    expect(() => createVirtualLossOverStrategy({ symbol, [name]: value })).toThrow();
});
