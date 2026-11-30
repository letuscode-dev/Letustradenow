import { createEvenOddMultipleStrategy, validateEvenOddSettings } from '../even-odd-multiple';

const settings = { stake: 2, multiplier: 2, takeProfit: 100, stopLoss: 500,
    lookback: 4, threshold: 75, maxSteps: 3, maxSameLosses: 2, symbols: ['1HZ10V', 'R_10'] };
const round = value => Math.round(value * 100) / 100;
const create = () => {
    const strategy = createEvenOddMultipleStrategy(settings);
    return { strategy, detector: strategy.createDetector(), risk: strategy.createRisk(settings) };
};
const feed = (ctx, symbol, digits, lastEpoch = 100, live = false) => digits.map((digit, index) =>
    ctx.strategy.evaluate(ctx.detector, digit, ctx.risk, symbol, lastEpoch - (digits.length - 1 - index) * (symbol.startsWith('R_') ? 2 : 1), live));
const settle = (ctx, signal, result, profit) => ctx.strategy.applySettlement(ctx.risk, { signal, result, profit }, round);

it('selects the strongest fresh market and trades the opposite parity on its own tick', () => {
    const ctx = create();
    feed(ctx, '1HZ10V', [0, 2, 4, 6]);
    feed(ctx, 'R_10', [1, 3, 5, 7]);
    // Equal strength resolves in the XML market order; trade only on that market's tick.
    expect(feed(ctx, 'R_10', [9], 102, true)[0]).toBeNull();
    const signal = feed(ctx, '1HZ10V', [8], 102, true)[0];
    expect(signal).toMatchObject({ symbol: '1HZ10V', contractType: 'DIGITODD', percent: 100 });
    expect(feed(ctx, '1HZ10V', [1], 103, true)[0]).toBeNull(); // R_10 is stronger
    expect(feed(ctx, 'R_10', [1], 104, true)[0]).toMatchObject({ symbol: 'R_10', contractType: 'DIGITEVEN' });
});

it('trades ready markets without waiting for other histories, while ignoring historical and stale ticks', () => {
    const ctx = create();
    expect(feed(ctx, '1HZ10V', [0, 2, 4], 99, true).every(value => value === null)).toBe(true);
    expect(feed(ctx, '1HZ10V', [6], 100, true)[0]).toMatchObject({ symbol: '1HZ10V', contractType: 'DIGITODD' });
    expect(feed(ctx, 'R_10', [1, 3, 5, 7], 100, false).every(value => value === null)).toBe(true);
    expect(feed(ctx, '1HZ10V', [8], 120, true)[0]).toMatchObject({ symbol: '1HZ10V' });
});

it('applies the XML martingale, blocks a repeated losing combination, and resets after a win', () => {
    const ctx = create();
    const signal = { symbol: '1HZ10V', contractType: 'DIGITODD' };
    settle(ctx, signal, 'lost', -2);
    expect(ctx.risk).toMatchObject({ stake: 4, lossCount: 1, blockedKey: null });
    settle(ctx, signal, 'lost', -4);
    expect(ctx.risk).toMatchObject({ stake: 8, lossCount: 2, blockedKey: '1HZ10V|DIGITODD' });
    feed(ctx, '1HZ10V', [0, 2, 4, 6]);
    feed(ctx, 'R_10', [1, 3, 5, 7]);
    expect(feed(ctx, '1HZ10V', [8], 102, true)[0]).toBeNull();
    expect(feed(ctx, 'R_10', [9], 102, true)[0]).toMatchObject({ symbol: 'R_10', contractType: 'DIGITEVEN' });
    settle(ctx, signal, 'lost', -8);
    expect(ctx.risk).toMatchObject({ stake: 2, lossCount: 0 });
    settle(ctx, { symbol: 'R_10', contractType: 'DIGITEVEN' }, 'won', 1.9);
    expect(ctx.risk).toMatchObject({ stake: 2, blockedKey: null, inARow: 0, totalProfit: -12.1 });
});

it('stops at the configured take profit and stop loss', () => {
    const winning = create();
    settle(winning, { symbol: '1HZ10V', contractType: 'DIGITODD' }, 'won', 100);
    expect(winning.risk).toMatchObject({ stopped: true, stopReason: 'Take profit reached' });
    const losing = create();
    settle(losing, { symbol: '1HZ10V', contractType: 'DIGITODD' }, 'lost', -500);
    expect(losing.risk).toMatchObject({ stopped: true, stopReason: 'Stop loss reached' });
});

it('rejects invalid financial and scan settings', () => {
    for (const change of [{ stake: 0 }, { multiplier: -1 }, { takeProfit: 0 }, { stopLoss: 0 },
        { lookback: 0 }, { lookback: 1001 }, { threshold: 49 }, { threshold: 101 }, { maxSteps: 0 }, { maxSameLosses: 1.5 }, { scanLimit: 0 }, { scanLimit: 14 }]) {
        expect(() => validateEvenOddSettings({ ...settings, ...change })).toThrow();
    }
});


it('reports confirmed purchases and settled results with the actual market and direction', () => {
    const { strategy } = create();
    const signal = { symbol: 'R_10', contractType: 'DIGITEVEN' };
    const bought = strategy.formatJournal({ type: 'purchase', signal, contractId: 42, stake: 2 }, 'USD');
    expect(bought.message).toContain('CONTRACT BOUGHT');
    expect(bought.message).toContain('R_10 Even');
    expect(bought.message).toContain('ID: 42');
    const result = strategy.formatJournal({ type: 'settlement', signal, contract_id: 42, result: 'lost',
        profit: -2, totalProfit: -2, nextStake: 4 }, 'USD');
    expect(result.message).toContain('LOST');
    expect(result.message).toContain('Next stake: 4 USD');
});


it('expands the XML scan limit one market at a time, without advancing while a trade is busy', () => {
    const options = { ...settings, symbols: ['1HZ10V', '1HZ25V', '1HZ50V'] };
    const strategy = createEvenOddMultipleStrategy(options);
    const detector = strategy.createDetector(); const risk = strategy.createRisk(options);
    for (const code of options.symbols) {
        const digits = code === '1HZ50V' ? [0, 2, 4, 6] : [0, 1, 2, 3];
        digits.forEach((digit, index) => strategy.evaluate(detector, digit, risk, code, 97 + index, false));
    }
    expect(strategy.evaluate(detector, 4, risk, '1HZ10V', 101, true, false)).toBeNull();
    expect(detector.scanLimit).toBe(1);
    expect(strategy.evaluate(detector, 2, risk, '1HZ25V', 101, true, true)).toBeNull();
    expect(detector.scanLimit).toBe(2);
    expect(strategy.evaluate(detector, 8, risk, '1HZ50V', 101, true, true)).toMatchObject({ symbol: '1HZ50V', contractType: 'DIGITODD' });
});


it('compares an already-received newer market tick when feeds arrive out of order', () => {
    const ctx = create();
    feed(ctx, '1HZ10V', [0, 2, 4, 6], 102, false);
    feed(ctx, 'R_10', [1, 3, 5, 0], 99, false);
    // R_10 qualifies, but the already-received 1HZ10V quote is stronger.
    expect(feed(ctx, 'R_10', [7], 101, true)[0]).toBeNull();
    expect(feed(ctx, '1HZ10V', [8], 103, true)[0]).toMatchObject({ symbol: '1HZ10V', contractType: 'DIGITODD', percent: 100 });
});


it('does not enter from a triggering tick that is too far behind another ready market', () => {
    const ctx = create();
    feed(ctx, '1HZ10V', [0, 2, 4, 6], 100, false);
    feed(ctx, 'R_10', [1, 3, 5, 7], 110, false);
    expect(feed(ctx, '1HZ10V', [8], 101, true)[0]).toBeNull();
});
