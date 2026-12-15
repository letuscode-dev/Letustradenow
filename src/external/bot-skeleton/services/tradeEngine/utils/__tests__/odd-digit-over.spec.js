import { mirrorTickDigit } from '../mirror-deriv-stream';
import { createMirrorRuntime } from '../mirror-runtime';
import { createOddDigitOverStrategy } from '../odd-digit-over';

const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
const setup = (options = {}) => {
    const strategy = createOddDigitOverStrategy({ symbol: '1HZ75V', ...options });
    const buy = jest.fn(async ({ stake }) => ({ buy: { contract_id: '1', buy_price: stake } }));
    const onStop = jest.fn();
    const runtime = createMirrorRuntime({ strategy, settings: { stake: strategy.config.stake, takeProfit: strategy.config.takeProfit,
        stopLoss: strategy.config.stopLoss, martingale: 1 }, buy, refreshContract: () => Promise.resolve({}), journal: jest.fn(), onStop });
    return { strategy, runtime, buy, onStop };
};

it('uses market precision and buys only on odd live ticks without overlap', async () => {
    expect(mirrorTickDigit(123.4, 2)).toBe(0);
    expect(mirrorTickDigit(123.41, 2)).toBe(1);
    const { runtime, buy } = setup();
    runtime.tick(2, 1, true, '1HZ75V');
    runtime.tick(1, 2, false, '1HZ75V');
    expect(buy).not.toHaveBeenCalled();
    runtime.tick(3, 3, true, '1HZ75V');
    runtime.tick(5, 4, true, '1HZ75V');
    await flush();
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy).toHaveBeenCalledWith(expect.objectContaining({ contractType: 'DIGITOVER', barrier: 2, duration: 2, stake: 0.5 }));
    runtime.settle({ contract_id: '1', status: 'lost', profit: -0.5, sell_price: 0 });
    expect(runtime.risk.stake).toBe(0.5);
});

it('applies Martingale only after losses and stops before exceeding exposure', () => {
    const strategy = createOddDigitOverStrategy({ symbol: 'R_100', stake: 0.5, martingaleEnabled: true, multiplier: 2, maxSteps: 3, maxStake: 5, stopLoss: 2 });
    const risk = strategy.createRisk();
    strategy.applySettlement(risk, { result: 'lost', profit: -0.5, stake: 0.5 }, value => value);
    expect(risk).toMatchObject({ stake: 1, level: 1, stopped: false });
    strategy.applySettlement(risk, { result: 'won', profit: 0.8, stake: 1 }, value => value);
    expect(risk).toMatchObject({ stake: 0.5, level: 0 });
    strategy.applySettlement(risk, { result: 'lost', profit: -0.5, stake: 0.5 }, value => value);
    strategy.applySettlement(risk, { result: 'lost', profit: -1, stake: 1 }, value => value);
    expect(risk.stopped).toBe(true);
    expect(risk.stopReason).toMatch(/risk limit/);
});

it('stops at the Martingale step limit and validates initial exposure', () => {
    expect(() => setup({ stake: 2, stopLoss: 1 })).toThrow(/risk limit/);
    const strategy = createOddDigitOverStrategy({ symbol: 'R_100', martingaleEnabled: true, maxSteps: 0 });
    const risk = strategy.createRisk();
    strategy.applySettlement(risk, { result: 'lost', profit: -0.5, stake: 0.5 }, value => value);
    expect(risk.stopReason).toMatch(/steps/);
});

it('submits fresh odd ticks immediately while coalescing dashboard updates and respects settlement locks', async () => {
    jest.useFakeTimers();
    try {
        const strategy = createOddDigitOverStrategy({ symbol: '1HZ75V', martingaleEnabled: true });
        const journal = jest.fn();
        let id = 0;
        const buy = jest.fn(async ({ stake }) => ({ buy: { contract_id: ++id, buy_price: stake } }));
        const runtime = createMirrorRuntime({ strategy, settings: { stake: 0.5 }, buy,
            refreshContract: () => Promise.resolve({}), journal });
        runtime.tick(2, 1, true, '1HZ75V');
        runtime.tick(4, 2, true, '1HZ75V');
        runtime.tick(3, 3, true, '1HZ75V');
        expect(buy).toHaveBeenCalledTimes(1);
        expect(journal.mock.calls.filter(([event]) => event.type === 'matrix_progress')).toHaveLength(0);
        expect(journal.mock.calls.filter(([event]) => event.type === 'signal')).toHaveLength(0);
        await flush();
        runtime.tick(7, 4, true, '1HZ75V');
        expect(buy).toHaveBeenCalledTimes(1);
        runtime.settle({ contract_id: 1, status: 'lost', profit: -0.5, sell_price: 0 });
        runtime.tick(8, 5, true, '1HZ75V');
        expect(buy).toHaveBeenCalledTimes(1);
        runtime.tick(9, 6, true, '1HZ75V');
        expect(buy).toHaveBeenCalledTimes(2);
        expect(buy.mock.calls[1][0].stake).toBe(1);
        jest.advanceTimersByTime(100);
        expect(journal.mock.calls.filter(([event]) => event.type === 'matrix_progress')).toHaveLength(1);
        await flush();
        runtime.settle({ contract_id: 2, status: 'won', profit: 0.5, sell_price: 1.5 });
        runtime.stop('Test completed');
    } finally { jest.useRealTimers(); }
});

it('enforces stop loss immediately without waiting for a dashboard update', async () => {
    jest.useFakeTimers();
    try {
        const { runtime, buy, onStop } = setup({ stopLoss: 0.5 });
        runtime.tick(1, 1, true, '1HZ75V');
        await flush();
        runtime.settle({ contract_id: '1', status: 'lost', profit: -0.5, sell_price: 0 });
        runtime.tick(3, 2, true, '1HZ75V');
        expect(buy).toHaveBeenCalledTimes(1);
        expect(onStop).toHaveBeenCalledTimes(1);
        expect(runtime.isEnabled()).toBe(false);
    } finally { jest.useRealTimers(); }
});
