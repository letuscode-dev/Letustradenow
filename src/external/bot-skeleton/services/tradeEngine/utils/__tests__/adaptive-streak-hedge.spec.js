import {
    AUTOMATIC,
    CONTINUATION,
    digitZone,
    hedgeLegsFor,
    LOWER_ZONE,
    normalizeAdaptiveStreakHedgeSettings,
    REVERSAL,
    UPPER_ZONE,
} from '../adaptive-streak-hedge';
import { createAdaptiveStreakHedgeRuntime, selectActualStreakStrategy } from '../adaptive-streak-hedge-runtime';

const tickSeries = (runtime, digits, start = 1) => digits.forEach((digit, index) => runtime.tick(digit, start + index, true, '1HZ75V'));
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
const actualRecord = ({ hedges = 0, netProfit = 0, totalPayout = 0, maxDrawdown = 0, wins = 0 } = {}) => ({
    actualHedges: hedges, wins, losses: hedges - wins, draws: 0, netProfit, totalPayout, totalStake: 0,
    peakProfit: Math.max(0, netProfit), maxDrawdown, consecutiveLosses: 0, maxConsecutiveLosses: 0,
});

describe('Adaptive Streak Reversal and Continuation Hedge', () => {
    it('classifies zones, maps the 70:30 hedge, and defaults to automatic continuation', () => {
        expect([0, 1, 2, 3].map(digitZone)).toEqual([LOWER_ZONE, LOWER_ZONE, LOWER_ZONE, LOWER_ZONE]);
        expect([6, 7, 8, 9].map(digitZone)).toEqual([UPPER_ZONE, UPPER_ZONE, UPPER_ZONE, UPPER_ZONE]);
        expect([4, 5].map(digitZone)).toEqual(['danger', 'danger']);
        expect(hedgeLegsFor({ zone: LOWER_ZONE, strategy: REVERSAL, totalStake: 10, hedgeAllocation: 70 }))
            .toEqual(expect.arrayContaining([expect.objectContaining({ side: 'under', stake: 3 }), expect.objectContaining({ side: 'over', stake: 7 })]));
        expect(hedgeLegsFor({ zone: UPPER_ZONE, strategy: CONTINUATION, totalStake: 10, hedgeAllocation: 70 }))
            .toEqual(expect.arrayContaining([expect.objectContaining({ side: 'under', stake: 3 }), expect.objectContaining({ side: 'over', stake: 7 })]));
        expect(normalizeAdaptiveStreakHedgeSettings()).toMatchObject({ strategyMode: AUTOMATIC, initialStrategy: CONTINUATION, martingaleEnabled: false });
        expect(() => normalizeAdaptiveStreakHedgeSettings({ strategyMode: 'paper' })).toThrow('Strategy selection is invalid.');
    });

    it('uses only completed actual hedges to select strategies in automatic mode', () => {
        const records = {
            lower: { reversal: actualRecord(), continuation: actualRecord() },
            upper: { reversal: actualRecord(), continuation: actualRecord() },
        };
        const automatic = { strategyMode: AUTOMATIC, initialStrategy: CONTINUATION };
        expect(selectActualStreakStrategy(records, LOWER_ZONE, automatic)).toMatchObject({ strategy: CONTINUATION });
        records.lower.continuation = actualRecord({ hedges: 1, netProfit: 0.2, totalPayout: 1.2, wins: 1 });
        expect(selectActualStreakStrategy(records, LOWER_ZONE, automatic)).toMatchObject({ strategy: REVERSAL });
        records.lower.reversal = actualRecord({ hedges: 2, netProfit: 0.8, totalPayout: 2.8, maxDrawdown: 0.1, wins: 2 });
        expect(selectActualStreakStrategy(records, LOWER_ZONE, automatic)).toMatchObject({ strategy: REVERSAL });
        records.lower.continuation = actualRecord({ hedges: 1, netProfit: -0.1, totalPayout: 0.9 });
        records.lower.reversal = actualRecord({ hedges: 2, netProfit: 0, totalPayout: 2, maxDrawdown: 0.2 });
        expect(selectActualStreakStrategy(records, LOWER_ZONE, automatic)).toBeNull();
        expect(selectActualStreakStrategy(records, LOWER_ZONE, { strategyMode: CONTINUATION, initialStrategy: REVERSAL }))
            .toMatchObject({ strategy: CONTINUATION });
    });

    it('buys immediately on a four-digit live streak and records only the completed actual hedge', async () => {
        const journals = [], purchases = [], stops = [];
        const strategy = { config: { ...normalizeAdaptiveStreakHedgeSettings({ streakLength: 4 }), symbol: '1HZ75V' } };
        const buyPair = jest.fn(async ({ signal, legs }) => {
            const under = legs.find(leg => leg.side === 'under'), over = legs.find(leg => leg.side === 'over');
            expect(signal.strategy).toBe(CONTINUATION);
            expect(signal.validateQuotes).toBeUndefined();
            return { quotes: { under: { price: under.stake, payout: 2.1, dateStart: 1000 }, over: { price: over.stake, payout: 0.9, dateStart: 1000 } }, purchases: [
                { status: 'fulfilled', response: { buy: { contract_id: 'under-id', buy_price: under.stake, start_time: 1000 } } },
                { status: 'fulfilled', response: { buy: { contract_id: 'over-id', buy_price: over.stake, start_time: 1000 } } },
            ] };
        });
        const runtime = createAdaptiveStreakHedgeRuntime({ strategy, buyPair, refreshContract: jest.fn(async () => ({})),
            journal: event => journals.push(event), onPurchase: buy => purchases.push(buy), onStop: reason => stops.push(reason) });
        tickSeries(runtime, [0, 1, 2, 3]);
        await flush();
        expect(buyPair).toHaveBeenCalledTimes(1);
        expect(purchases).toHaveLength(2);
        runtime.settle({ contract_id: 'under-id', status: 'won', profit: 1.4, sell_price: 2.1 });
        runtime.settle({ contract_id: 'over-id', status: 'lost', profit: -0.3, sell_price: 0 });
        const settlement = journals.findLast(event => event.type === 'settlement');
        expect(settlement).toMatchObject({ result: 'won', profit: 1.1, totalProfit: 1.1 });
        expect(settlement.statistics.strategies.lower.continuation).toMatchObject({ actualHedges: 1, netProfit: 1.1, totalPayout: 2.1 });
        expect(settlement.statistics.strategies.lower.reversal.actualHedges).toBe(0);
        expect(stops).toEqual([]);
    });

    it('does not overlap hedges and safety-stops if one actual leg is not confirmed', async () => {
        const stops = [], purchases = [];
        const strategy = { config: { ...normalizeAdaptiveStreakHedgeSettings({ strategyMode: REVERSAL }), symbol: '1HZ75V' } };
        const runtime = createAdaptiveStreakHedgeRuntime({ strategy, refreshContract: jest.fn(async () => ({})), onStop: reason => stops.push(reason),
            onPurchase: buy => purchases.push(buy), journal: jest.fn(), buyPair: async ({ legs }) => {
                const under = legs.find(leg => leg.side === 'under'), over = legs.find(leg => leg.side === 'over');
                return { quotes: { under: { price: under.stake, payout: 1, dateStart: 99 }, over: { price: over.stake, payout: 1, dateStart: 99 } }, purchases: [
                    { status: 'fulfilled', response: { buy: { contract_id: 'only-under', buy_price: under.stake, start_time: 99 } } },
                    { status: 'rejected', reason: new Error('Over 5 rejected') },
                ] };
            } });
        tickSeries(runtime, [6, 7, 8, 9]);
        await flush();
        expect(purchases).toHaveLength(1);
        expect(stops).toEqual([expect.stringMatching(/Only one hedge leg was confirmed/)]);
        tickSeries(runtime, [4, 0, 1, 2, 3], 10);
        await flush();
        expect(purchases).toHaveLength(1);
    });
});
