import { COMBINED_DIGIT_MOMENTUM_STRATEGY, evaluateCombinedDigitMomentumSignal, getCombinedDigitMomentumAnalysis } from '../combined-digit-momentum';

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
            const ticks = digits.map((digit, epoch) => ({ digit, epoch, quote: 100 + digit / 100 }));
            for (let mask = 0; mask < 16; mask++) {
                const enabled = [0, 1, 2, 3].map(bit => Boolean(mask & (1 << bit)));
                const settings = { enable_over_2: enabled[0], enable_over_3: enabled[1], enable_under_7: enabled[2], enable_under_6: enabled[3] };
                const signal = getCombinedDigitMomentumAnalysis(ticks, settings).signal;
                const fastSignal = evaluateCombinedDigitMomentumSignal(ticks, settings);
                const actual = signal ? `${signal.contract_type}:${signal.barrier}` : null;
                if (actual !== reference(digits, enabled)) throw new Error(`Mismatch: ${digits} mask ${mask}`);
                if (JSON.stringify(fastSignal) !== JSON.stringify(signal)) throw new Error(`Live signal mismatch: ${digits} mask ${mask}`);
            }
        }
        console.info(`[Combined Digit Momentum benchmark] 1,600,000 analyses and reference comparisons: ${(performance.now() - started).toFixed(2)} ms`);
    });

    it('rejects incomplete or invalid digit windows and disables starting with all contracts disabled', () => {
        expect(analyse([1, 2, 3, 4])).toBeNull();
        expect(analyse([1, 2, 3, 4, 10])).toBeNull();
        for (const digits of [[1, 2, 3, 4], [1, 2, 3, 4, 10], [NaN, 2, 3, 4, 6], [1.5, 2, 3, 4, 6], [9, 1, 2, 3, 4, 6]]) {
            const ticks = digits.map((digit, epoch) => ({ digit, epoch, quote: 100 + digit / 100 }));
            expect(evaluateCombinedDigitMomentumSignal(ticks, {})).toEqual(getCombinedDigitMomentumAnalysis(ticks, {}).signal);
        }
        expect(COMBINED_DIGIT_MOMENTUM_STRATEGY.validate_settings?.({ enable_over_2: false, enable_over_3: false, enable_under_7: false, enable_under_6: false })).toBeTruthy();
    });

    it('measures the five-tick analysis path', () => {
        const ticks = [1, 2, 3, 4, 6].map((digit, epoch) => ({ digit, epoch, quote: 100 + digit / 100 }));
        const started = performance.now();
        for (let index = 0; index < 100000; index++) getCombinedDigitMomentumAnalysis(ticks, {});
        console.info(`[Combined Digit Momentum benchmark] 100,000 five-tick analyses: ${(performance.now() - started).toFixed(2)} ms`);
    });

    it('measures the live signal evaluation path', () => {
        const ticks = [1, 2, 3, 4, 6].map((digit, epoch) => ({ digit, epoch, quote: 100 + digit / 100, received_at: 0 }));
        const context = {
            account: { balance: 100, currency: 'USD', is_virtual: true, loginid: 'VRT1' },
            settings: { compound_profit: false, currency: 'USD', duration: 1, duration_unit: 't' as const, initial_stake: 0.5, martingale: false, martingale_multiplier: 2, symbol: '1HZ100V', strategy_settings: {} },
            ticks,
        };
        for (let index = 0; index < 10000; index++) {
            COMBINED_DIGIT_MOMENTUM_STRATEGY.evaluate_signal(context);
            getCombinedDigitMomentumAnalysis(ticks, {});
        }
        const started = performance.now();
        let signal = null;
        for (let index = 0; index < 200000; index++) signal = evaluateCombinedDigitMomentumSignal(ticks, context.settings.strategy_settings);
        const signalElapsed = performance.now() - started;
        const displayStarted = performance.now();
        let displaySignal = null;
        for (let index = 0; index < 200000; index++) displaySignal = getCombinedDigitMomentumAnalysis(ticks, {}).signal;
        const displayElapsed = performance.now() - displayStarted;
        console.info(`[Combined Digit Momentum benchmark] 200,000 evaluations: full analysis ${displayElapsed.toFixed(2)} ms; live signal ${signalElapsed.toFixed(2)} ms`);
        expect(signal).toMatchObject({ barrier: 2, contract_type: 'DIGITOVER' });
        expect(signal).toEqual(displaySignal);
    });
});
