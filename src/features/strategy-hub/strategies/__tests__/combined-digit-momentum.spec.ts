import { COMBINED_DIGIT_MOMENTUM_STRATEGY, getCombinedDigitMomentumAnalysis } from '../combined-digit-momentum';

const analyse = (digits: number[], settings: Record<string, boolean | string> = {}) =>
    getCombinedDigitMomentumAnalysis(digits.map((digit, epoch) => ({ digit, epoch, quote: 100 + digit / 100 })), settings).signal;

const reference = ([a, b, c, d, e]: number[], enabled = [true, true, true, true]) => {
    const five = [a, b, c, d, e];
    if (c < d && d < e) {
        if (enabled[1] && e >= 7 && five.filter(n => n >= 4).length >= 4) return 'DIGITOVER:3';
        if (enabled[0] && e >= 4 && five.filter(n => n >= 3).length >= 3) return 'DIGITOVER:2';
    }
    if (c > d && d > e) {
        if (enabled[3] && e <= 2 && five.filter(n => n <= 5).length >= 4) return 'DIGITUNDER:6';
        if (enabled[2] && e <= 5 && five.filter(n => n <= 6).length >= 3) return 'DIGITUNDER:7';
    }
    return null;
};

describe('Combined Digit Momentum', () => {
    it.each([
        [[1, 2, 3, 4, 6], 'DIGITOVER', 2], [[4, 6, 3, 5, 8], 'DIGITOVER', 3],
        [[9, 8, 6, 5, 3], 'DIGITUNDER', 7], [[5, 4, 6, 3, 1], 'DIGITUNDER', 6],
        [[1, 2, 9, 4, 7], null, null], [[8, 3, 5, 5, 9], null, null],
        [[2, 1, 0, 1, 4], null, null], [[9, 8, 9, 8, 5], null, null],
    ])('evaluates %s', (digits, contract, barrier) => {
        const signal = analyse(digits as number[]);
        expect(signal ? [signal.contract_type, signal.barrier] : [null, null]).toEqual([contract, barrier]);
    });

    it('matches an independent reference for all 100,000 combinations and all toggle combinations', () => {
        const started = performance.now();
        for (let n = 0; n < 100000; n++) {
            const digits = String(n).padStart(5, '0').split('').map(Number);
            for (let mask = 0; mask < 16; mask++) {
                const enabled = [0, 1, 2, 3].map(bit => Boolean(mask & (1 << bit)));
                const signal = analyse(digits, { enable_over_2: enabled[0], enable_over_3: enabled[1], enable_under_7: enabled[2], enable_under_6: enabled[3] });
                const actual = signal ? `${signal.contract_type}:${signal.barrier}` : null;
                if (actual !== reference(digits, enabled)) throw new Error(`Mismatch: ${digits} mask ${mask}`);
            }
        }
        console.info(`[Combined Digit Momentum benchmark] 1,600,000 analyses and reference comparisons: ${(performance.now() - started).toFixed(2)} ms`);
    });

    it('rejects incomplete or invalid digit windows and disables starting with all contracts disabled', () => {
        expect(analyse([1, 2, 3, 4])).toBeNull();
        expect(analyse([1, 2, 3, 4, 10])).toBeNull();
        expect(COMBINED_DIGIT_MOMENTUM_STRATEGY.validate_settings?.({ enable_over_2: false, enable_over_3: false, enable_under_7: false, enable_under_6: false })).toBeTruthy();
    });

    it('measures the five-tick analysis path', () => {
        const ticks = [1, 2, 3, 4, 6].map((digit, epoch) => ({ digit, epoch, quote: 100 + digit / 100 }));
        const started = performance.now();
        for (let index = 0; index < 100000; index++) getCombinedDigitMomentumAnalysis(ticks, {});
        console.info(`[Combined Digit Momentum benchmark] 100,000 five-tick analyses: ${(performance.now() - started).toFixed(2)} ms`);
    });
});
