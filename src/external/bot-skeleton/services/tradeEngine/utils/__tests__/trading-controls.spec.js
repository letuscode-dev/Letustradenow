import { createAnchorTransitionMatrixStrategy } from '../anchor-transition-matrix';
import { createMirrorRuntime } from '../mirror-runtime';
import { createThreeReferenceOverStrategy } from '../three-reference-over';
import { normalizeTradingControls } from '../trading-controls';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const makeRuntime = settings => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 2 });
    rule.evaluate = (state, digit, _risk, _market, _epoch, live, available) => live && available
        ? { tickIndex: ++state.signalId, barrier: digit, contractType: 'DIGITDIFF', duration: 1 } : null;
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const onStop = jest.fn();
    const runtime = createMirrorRuntime({ strategy: rule, settings: { stake: 1, ...settings }, buy,
        refreshContract: async () => ({}), journal: jest.fn(), onStop, round: value => Math.round(value * 100) / 100 });
    return { runtime, buy, onStop };
};

it('applies martingale to confirmed losses and resets to the initial stake after a win', async () => {
    const { runtime, buy } = makeRuntime({ martingale: 2 });
    runtime.tick(4, 1, true, '1HZ25V');
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    runtime.tick(4, 2, true, '1HZ25V');
    await flush();
    runtime.settle({ contract_id: 2, status: 'lost', profit: -2, sell_price: 0 });
    runtime.tick(4, 3, true, '1HZ25V');
    await flush();
    runtime.settle({ contract_id: 3, status: 'won', profit: 0.4, sell_price: 4.4 });
    runtime.tick(4, 4, true, '1HZ25V');
    expect(buy.mock.calls.map(([order]) => order.stake)).toEqual([1, 2, 4, 1]);
    await flush();
    runtime.settle({ contract_id: 4, status: 'won', profit: 0.1, sell_price: 1.1 });
});

it.each([
    [{ takeProfit: 0.1 }, 'won', 0.1, 1.1, 'Take profit reached'],
    [{ stopLoss: 1 }, 'lost', -1, 0, 'Stop loss reached'],
])('stops at the session limit after settlement and does not buy again', async (settings, result, profit, sellPrice, reason) => {
    const { runtime, buy, onStop } = makeRuntime(settings);
    runtime.tick(4, 1, true, '1HZ25V');
    await flush();
    runtime.settle({ contract_id: 1, status: result, profit, sell_price: sellPrice });
    runtime.tick(4, 2, true, '1HZ25V');
    expect(onStop).toHaveBeenCalledWith(reason);
    expect(runtime.isEnabled()).toBe(false);
    expect(buy).toHaveBeenCalledTimes(1);
});

it('keeps fixed stake and continues after a loss when controls are disabled', async () => {
    const { runtime, buy } = makeRuntime({});
    runtime.tick(4, 1, true, '1HZ25V');
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    runtime.tick(4, 2, true, '1HZ25V');
    expect(buy.mock.calls.map(([order]) => order.stake)).toEqual([1, 1]);
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: 0.1, sell_price: 1.1 });
});

it('stops before another purchase if the next martingale stake overflows', async () => {
    const { runtime, buy, onStop } = makeRuntime({ martingale: Number.MAX_VALUE });
    runtime.tick(4, 1, true, '1HZ25V');
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    runtime.tick(4, 2, true, '1HZ25V');
    expect(onStop).toHaveBeenCalledWith('Unable to process a confirmed settlement');
    expect(buy).toHaveBeenCalledTimes(1);
});

it('uses martingale in place of the Three Reference recovery stake when enabled', async () => {
    const rule = createThreeReferenceOverStrategy({ symbol: '1HZ25V', payoutPercent: 50, useMartingale: true });
    rule.evaluate = (state, digit, _risk, _market, _epoch, live, available) => live && available
        ? { tickIndex: ++state.signalId, barrier: digit, contractType: 'DIGITOVER', duration: 1 } : null;
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: rule, settings: { stake: 1, martingale: 2 }, buy,
        refreshContract: async () => ({}), journal: jest.fn(), round: value => Math.round(value * 100) / 100 });
    runtime.tick(4, 1, true, '1HZ25V');
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0 });
    runtime.tick(4, 2, true, '1HZ25V');
    expect(buy.mock.calls.map(([order]) => order.stake)).toEqual([1, 2]);
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: 0.2, sell_price: 2.2 });
});

it.each([{ takeProfit: -1 }, { stopLoss: -1 }, { martingale: 0 }, { martingale: 0.5 }, { martingale: Infinity }, { stopLoss: '' }])(
    'rejects invalid controls before starting: %p', settings => {
        expect(() => normalizeTradingControls(settings)).toThrow();
    }
);
