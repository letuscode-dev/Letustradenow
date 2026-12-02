import { createRdrsEngine } from './random-digit-recurrence';

/** Backtests pre-extracted ticks using the same virtual state machine as live observation. */
export const backtestRdrs = ({ ticks, stake, payout, maxContracts = 1, random = Math.random }) => {
    if (!ticks || typeof ticks[Symbol.iterator] !== 'function') throw new Error('Ticks must be iterable.');
    const engine = createRdrsEngine({ stake, maxContracts, virtual: true, virtualPayout: payout, random });
    let count = 0;
    for (const item of ticks) {
        const digit = typeof item === 'number' ? item : item?.digit;
        engine.tick(digit, typeof item === 'number' ? null : item?.epoch ?? null);
        count++;
    }
    const group = records => {
        const wins = records.filter(record => record.status === 'won').length;
        const losses = records.length - wins;
        return { trades: records.length, wins, losses, winRate: records.length ? wins / records.length : null,
            net: records.reduce((total, record) => total + record.profit, 0) };
    };
    const all = group(engine.history);
    const grossProfit = engine.history.reduce((total, record) => total + Math.max(0, record.profit), 0);
    const grossLoss = engine.history.reduce((total, record) => total + Math.max(0, -record.profit), 0);
    return {
        tickCount: count, references: [...engine.references], signals: engine.totals.signals, missed: engine.totals.missed,
        pending: engine.pendingCount(), ...all, maxConsecutiveLosses: engine.totals.maxLosses,
        maxDrawdown: engine.totals.maxDrawdown, expectedValuePerTrade: all.trades ? all.net / all.trades : null,
        breakEvenWinRate: Number(stake) / Number(payout), theoreticalUniformWinRate: 0.9,
        grossProfit, grossLoss, profitFactor: grossLoss ? grossProfit / grossLoss : null,
        averageWin: all.wins ? grossProfit / all.wins : null, averageLoss: all.losses ? grossLoss / all.losses : null,
        byComparison: Object.fromEntries(['MATCH', 'DIFFERENT'].map(key => [key, group(engine.history.filter(record => record.comparison === key))])),
        byReference: Object.fromEntries(Array.from({ length: 10 }, (_, key) => [key, group(engine.history.filter(record => record.reference === key))])),
        byBarrier: Object.fromEntries(Array.from({ length: 10 }, (_, key) => [key, group(engine.history.filter(record => record.barrier === key))])),
        history: engine.history,
    };
};
