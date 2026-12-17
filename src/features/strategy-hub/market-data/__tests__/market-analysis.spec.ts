import type { AnalysisTick } from '@/pages/analysis/analysis-types';
import { appendAnalysisTick, mergeTickHistory } from '@/pages/analysis/use-analysis-market-data';
import {
    buildTickChartPoints,
    calculateBarrierAnalysis,
    calculateCurrentDigitStreak,
    clampDigitBarrier,
} from '../market-analysis';

const tick = (epoch: number, digit: number, quote = 100 + digit): AnalysisTick => ({ digit, epoch, quote });

describe('Strategy Hub market analysis', () => {
    it('derives barrier percentages from the selected rolling window', () => {
        const ticks = [tick(1, 1), tick(2, 4), tick(3, 5), tick(4, 9)];

        expect(calculateBarrierAnalysis(ticks, 3, 4)).toEqual({
            barrier_count: 1,
            over_percent: 66.7,
            under_percent: 0,
        });
        expect(clampDigitBarrier(-2)).toBe(0);
        expect(clampDigitBarrier(12)).toBe(9);
    });

    it('reports the active digit streak and chart points without fabricated values', () => {
        const ticks = [tick(1, 2, 100.02), tick(2, 2, 100.12), tick(3, 2, 100.22)];

        expect(calculateCurrentDigitStreak(ticks)).toEqual({ digit: 2, length: 3 });
        expect(buildTickChartPoints(ticks, 100, 50)).toBe('0.00,50.00 50.00,25.00 100.00,0.00');
        expect(buildTickChartPoints([ticks[0]])).toBe('');
    });

    it('keeps historical and incoming ticks chronological and de-duplicated', () => {
        const history = [tick(2, 2, 100.02), tick(4, 4, 100.04)];
        const merged = mergeTickHistory(history, [tick(3, 3, 100.03), tick(4, 4, 100.04)]);

        expect(merged.map(current => current.epoch)).toEqual([2, 3, 4]);
        expect(appendAnalysisTick(merged, tick(1, 1, 100.01)).map(current => current.epoch)).toEqual([1, 2, 3, 4]);
        expect(appendAnalysisTick(merged, tick(4, 4, 100.04))).toBe(merged);
    });
});
