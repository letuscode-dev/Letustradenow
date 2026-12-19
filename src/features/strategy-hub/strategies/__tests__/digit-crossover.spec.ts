import { DIGIT_CROSSOVER_CONTRACTS, type DigitCrossoverSelection, evaluateDigitCrossover } from '../digit-crossover';
import { getOverUnderAnalysis, OVER_UNDER_BOT_STRATEGY } from '../over-under-bot';

describe('two-digit Over/Under crossover', () => {
    it.each(['over2', 'over3', 'under7', 'under6'] as const)('matches all 100 digit pairs for %s', selected => {
        const over = selected.startsWith('over');
        let signals = 0;
        for (let previous = 0; previous <= 9; previous++) {
            for (let current = 0; current <= 9; current++) {
                const expected = over ? previous <= 3 && current >= 4 : previous >= 6 && current <= 5;
                const signal = evaluateDigitCrossover([{ digit: previous }, { digit: current }], selected);
                expect(signal).toEqual(expected ? DIGIT_CROSSOVER_CONTRACTS[selected] : null);
                if (signal) signals++;
            }
        }
        expect(signals).toBe(24);
    });

    it.each(['over2', 'over3', 'under7', 'under6'] as DigitCrossoverSelection[])('uses only the latest pair for %s', selected => {
        const pair = selected.startsWith('over') ? [3, 4] : [6, 5];
        expect(evaluateDigitCrossover([{ digit: 99 }, ...pair.map(digit => ({ digit }))], selected)).toEqual(DIGIT_CROSSOVER_CONTRACTS[selected]);
    });

    it('rejects missing ticks, invalid digits and unrecognized contracts', () => {
        expect(evaluateDigitCrossover([{ digit: 3 }], 'over2')).toBeNull();
        for (const digit of [-1, 10, 1.5, NaN, Infinity]) {
            expect(evaluateDigitCrossover([{ digit }, { digit: 4 }], 'over2')).toBeNull();
            expect(evaluateDigitCrossover([{ digit: 3 }, { digit }], 'over2')).toBeNull();
        }
        expect(evaluateDigitCrossover([{ digit: 3 }, { digit: 4 }], 'over9')).toBeNull();
        expect(evaluateDigitCrossover([{ digit: 3 }, { digit: 4 }], 'constructor')).toBeNull();
    });
    it('validates selected contracts and reports entry conditions', () => {
        expect(OVER_UNDER_BOT_STRATEGY.validate_settings?.({ contract_selection: 'over9' })).toBeTruthy();
        expect(OVER_UNDER_BOT_STRATEGY.validate_settings?.({ contract_selection: 'under6' })).toBeNull();
        expect(getOverUnderAnalysis([{ digit: 6 }, { digit: 5 }], { contract_selection: 'under6' })).toMatchObject({ previous_digit: 6, current_digit: 5, barrier: 6, contract_type: 'DIGITUNDER', status: 'Under entry detected.' });
        expect(getOverUnderAnalysis([{ digit: 4 }, { digit: 7 }], { contract_selection: 'over3' }).status).toBe('Waiting for previous digit ≤ 3.');
        expect(getOverUnderAnalysis([{ digit: 3 }, { digit: 3 }], { contract_selection: 'over3' }).status).toBe('Waiting for current digit > 3.');
    });
});
