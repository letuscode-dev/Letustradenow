import { createRdrsEngine } from '../random-digit-recurrence';
import { backtestRdrs } from '../random-digit-recurrence-backtest';

it('uses the same virtual engine and preserves incomplete contracts at the data boundary', () => {
    const ticks = Array.from({ length: 600 }, (_, index) => (index * 7 + Math.floor(index / 4)) % 10);
    const options = { ticks, stake: 1, payout: 1.9, maxContracts: 3, random: () => 0.5 };
    const result = backtestRdrs(options);
    const live = createRdrsEngine({ stake: 1, virtual: true, virtualPayout: 1.9, maxContracts: 3, random: () => 0.5 });
    ticks.forEach(digit => live.tick(digit));
    expect(result.trades).toBe(live.history.length);
    expect(result.history).toEqual(live.history);
    expect(result.pending).toBe(live.pendingCount());
    expect(Object.values(result.byBarrier).reduce((sum, group) => sum + group.trades, 0)).toBe(result.trades);
    expect(result.breakEvenWinRate).toBeCloseTo(1 / 1.9);
    expect(result.theoreticalUniformWinRate).toBe(0.9);
});

it('reports insufficient data rather than inventing outcomes', () => {
    const result = backtestRdrs({ ticks: [4, 7, 2, 8], stake: 1, payout: 1.9 });
    expect(result.trades).toBe(0);
    expect(result.winRate).toBeNull();
    expect(result.expectedValuePerTrade).toBeNull();
});
