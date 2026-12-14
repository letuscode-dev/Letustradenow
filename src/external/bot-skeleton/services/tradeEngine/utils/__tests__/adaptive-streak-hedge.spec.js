import {
    CONTINUATION,
    digitZone,
    hedgeLegsFor,
    LOWER_ZONE,
    normalizeAdaptiveStreakHedgeSettings,
    REVERSAL,
    UPPER_ZONE,
} from '../adaptive-streak-hedge';
import { createAdaptiveStreakHedgeRuntime, selectAdaptiveStreakStrategy } from '../adaptive-streak-hedge-runtime';

const tickSeries = (runtime, digits, start = 1) => digits.forEach((digit, index) => runtime.tick(digit, start + index, true, '1HZ75V'));
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

describe('Adaptive Streak Reversal and Continuation Hedge', () => {
    it('classifies zones and maps the 70:30 hedge to the selected directional hypothesis', () => {
        expect([0, 1, 2, 3].map(digitZone)).toEqual([LOWER_ZONE, LOWER_ZONE, LOWER_ZONE, LOWER_ZONE]);
        expect([6, 7, 8, 9].map(digitZone)).toEqual([UPPER_ZONE, UPPER_ZONE, UPPER_ZONE, UPPER_ZONE]);
        expect([4, 5].map(digitZone)).toEqual(['danger', 'danger']);
        expect(hedgeLegsFor({ zone: LOWER_ZONE, strategy: REVERSAL, totalStake: 10, hedgeAllocation: 70 }))
            .toEqual(expect.arrayContaining([expect.objectContaining({ side: 'under', stake: 3 }), expect.objectContaining({ side: 'over', stake: 7 })]));
        expect(hedgeLegsFor({ zone: UPPER_ZONE, strategy: CONTINUATION, totalStake: 10, hedgeAllocation: 70 }))
            .toEqual(expect.arrayContaining([expect.objectContaining({ side: 'under', stake: 3 }), expect.objectContaining({ side: 'over', stake: 7 })]));
        expect(() => normalizeAdaptiveStreakHedgeSettings({ minimumVirtualSignals: 99 })).toThrow('Minimum virtual signals is invalid.');
    });

    it('requires 100 samples and a positive 95% lower confidence expected value', () => {
        const good = { signals: 100, wins: 80, losses: 20, netProfit: 40, sumSquares: 28,
            outcomes: { lower: 80, upper: 20, danger: 0 }, consecutiveLosses: 0, maxConsecutiveLosses: 2 };
        const weak = { signals: 100, wins: 51, losses: 49, netProfit: 0.8, sumSquares: 16,
            outcomes: { lower: 51, upper: 49, danger: 0 }, consecutiveLosses: 0, maxConsecutiveLosses: 2 };
        const records = { lower: { reversal: weak, continuation: good }, upper: { reversal: weak, continuation: weak } };
        expect(selectAdaptiveStreakStrategy(records, LOWER_ZONE, 100)?.strategy).toBe(CONTINUATION);
        expect(selectAdaptiveStreakStrategy(records, UPPER_ZONE, 100)).toBeNull();
    });

    it('records both virtual strategies only on the following tick and resets the streak on danger digits', () => {
        const journals = [];
        const strategy = { config: { ...normalizeAdaptiveStreakHedgeSettings({ streakLength: 4 }), symbol: '1HZ75V' } };
        const runtime = createAdaptiveStreakHedgeRuntime({ strategy, buyPair: jest.fn(), refreshContract: jest.fn(), journal: event => journals.push(event) });
        tickSeries(runtime, [0, 1, 2, 3]);
        let last = journals.at(-1).statistics;
        expect(last.strategies.lower.reversal.signals).toBe(0);
        expect(last.strategies.lower.continuation.signals).toBe(0);
        runtime.tick(7, 5, true, '1HZ75V');
        last = journals.at(-1).statistics;
        expect(last.strategies.lower.reversal.signals).toBe(1);
        expect(last.strategies.lower.continuation.signals).toBe(1);
        runtime.tick(4, 6, true, '1HZ75V');
        last = journals.at(-1).statistics;
        expect(last.streakLength).toBe(0);
        expect(last.currentZone).toBe('danger');
    });

    it('quotes both legs, prevents overlap, and settles the pair as one hedge after virtual validation', async () => {
        const journals = [], purchases = [], stops = [];
        const strategy = { config: { ...normalizeAdaptiveStreakHedgeSettings({ streakLength: 2, minimumVirtualSignals: 100 }), symbol: '1HZ75V' } };
        const buyPair = jest.fn(async ({ signal, legs }) => {
            const under = legs.find(leg => leg.side === 'under'), over = legs.find(leg => leg.side === 'over');
            const quotes = { under: { price: under.stake, payout: under.stake * 3, dateStart: 1000 }, over: { price: over.stake, payout: over.stake * 3, dateStart: 1000 } };
            expect(signal.validateQuotes(quotes).approved).toBe(true);
            return { quotes, purchases: [
                { status: 'fulfilled', response: { buy: { contract_id: 'under-id', buy_price: under.stake, start_time: 1000 } } },
                { status: 'fulfilled', response: { buy: { contract_id: 'over-id', buy_price: over.stake, start_time: 1000 } } },
            ] };
        });
        const runtime = createAdaptiveStreakHedgeRuntime({ strategy, buyPair, refreshContract: jest.fn(async () => ({})),
            journal: event => journals.push(event), onPurchase: buy => purchases.push(buy), onStop: reason => stops.push(reason) });
        let epoch = 1;
        for (let cycle = 0; cycle < 100; cycle += 1) {
            tickSeries(runtime, [0, 0, 0, 4], epoch);
            epoch += 4;
        }
        tickSeries(runtime, [0, 0], epoch);
        await flush();
        expect(buyPair).toHaveBeenCalledTimes(1);
        expect(purchases).toHaveLength(2);
        // A fresh qualifying streak while the pair is open cannot add a second pair.
        tickSeries(runtime, [4, 0, 0], epoch + 2);
        await flush();
        expect(buyPair).toHaveBeenCalledTimes(1);
        runtime.settle({ contract_id: 'under-id', status: 'won', profit: 1.4, sell_price: 2.1 });
        runtime.settle({ contract_id: 'over-id', status: 'lost', profit: -0.3, sell_price: 0 });
        const settlement = journals.findLast(event => event.type === 'settlement');
        expect(settlement).toMatchObject({ result: 'won', profit: 1.1, totalProfit: 1.1 });
        expect(stops).toEqual([]);
    });

    it('safety-stops and monitors the exposure if only one leg is confirmed', async () => {
        const stops = [], purchases = [];
        const strategy = { config: { ...normalizeAdaptiveStreakHedgeSettings({ streakLength: 2, minimumVirtualSignals: 100 }), symbol: '1HZ75V' } };
        const runtime = createAdaptiveStreakHedgeRuntime({ strategy, refreshContract: jest.fn(async () => ({})), onStop: reason => stops.push(reason),
            onPurchase: buy => purchases.push(buy), journal: jest.fn(), buyPair: async ({ signal, legs }) => {
                const under = legs.find(leg => leg.side === 'under'), over = legs.find(leg => leg.side === 'over');
                const quotes = { under: { price: under.stake, payout: under.stake * 3, dateStart: 99 }, over: { price: over.stake, payout: over.stake * 3, dateStart: 99 } };
                expect(signal.validateQuotes(quotes).approved).toBe(true);
                return { quotes, purchases: [
                    { status: 'fulfilled', response: { buy: { contract_id: 'only-under', buy_price: under.stake, start_time: 99 } } },
                    { status: 'rejected', reason: new Error('Over 5 rejected') },
                ] };
            } });
        let epoch = 1;
        for (let cycle = 0; cycle < 100; cycle += 1) {
            tickSeries(runtime, [0, 0, 0, 4], epoch);
            epoch += 4;
        }
        tickSeries(runtime, [0, 0], epoch);
        await flush();
        expect(purchases).toHaveLength(1);
        expect(stops).toEqual([expect.stringMatching(/Only one hedge leg was confirmed/)]);
    });
});
