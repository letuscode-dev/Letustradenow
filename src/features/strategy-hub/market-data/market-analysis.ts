import type { AnalysisTick } from '@/pages/analysis/analysis-types';

export type BarrierAnalysis = {
    barrier_count: number;
    over_percent: number;
    under_percent: number;
};

const recentTicks = (ticks: AnalysisTick[], window: number) => ticks.slice(-Math.max(1, window));

export const clampDigitBarrier = (value: number) => Math.min(9, Math.max(0, Math.round(value)));

export const calculateBarrierAnalysis = (ticks: AnalysisTick[], window: number, barrier: number): BarrierAnalysis => {
    const sample = recentTicks(ticks, window);
    if (!sample.length) return { barrier_count: 0, over_percent: 0, under_percent: 0 };

    const normalizedBarrier = clampDigitBarrier(barrier);
    const over = sample.filter(tick => tick.digit > normalizedBarrier).length;
    const under = sample.filter(tick => tick.digit < normalizedBarrier).length;
    const atBarrier = sample.length - over - under;
    const toPercent = (count: number) => Math.round((count / sample.length) * 1000) / 10;

    return {
        barrier_count: atBarrier,
        over_percent: toPercent(over),
        under_percent: toPercent(under),
    };
};

export const calculateCurrentDigitStreak = (ticks: AnalysisTick[]) => {
    const last = ticks[ticks.length - 1];
    if (!last) return { digit: null as number | null, length: 0 };

    let length = 0;
    for (let index = ticks.length - 1; index >= 0 && ticks[index].digit === last.digit; index -= 1) {
        length += 1;
    }

    return { digit: last.digit, length };
};

export const buildTickChartPoints = (ticks: AnalysisTick[], width = 640, height = 180) => {
    const values = ticks.map(tick => tick.quote).filter(Number.isFinite);
    if (values.length < 2) return '';

    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const denominator = Math.max(values.length - 1, 1);

    return values
        .map((value, index) => {
            const x = (index / denominator) * width;
            const y = height - ((value - min) / range) * height;
            return `${x.toFixed(2)},${y.toFixed(2)}`;
        })
        .join(' ');
};
