import { getIdenticalDigitProAnalysis, validateIdenticalDigitProSettings } from '../identical-digit-pro';

const settings = {
    one_trade_per_identical_digit_streak: true,
    over_barrier: '2',
    under_barrier: '7',
};

const ticks = (...digits: number[]) => digits.map((digit, index) => ({
    digit,
    epoch: index + 100,
    quote: 100 + index / 100,
}));

describe('Identical Digit Pro signal rules', () => {
    it.each([
        [[1, 0, 0], 'DIGITOVER', 2],
        [[3, 2, 2], 'DIGITOVER', 2],
        [[5, 4, 4], 'DIGITOVER', 2],
        [[7, 6, 6], 'DIGITOVER', 2],
        [[9, 8, 8], 'DIGITOVER', 2],
        [[0, 1, 1], 'DIGITUNDER', 7],
        [[2, 3, 3], 'DIGITUNDER', 7],
        [[4, 5, 5], 'DIGITUNDER', 7],
        [[6, 7, 7], 'DIGITUNDER', 7],
        [[8, 9, 9], 'DIGITUNDER', 7],
    ])('creates the expected signal for valid identical digits %#', (digits, contractType, barrier) => {
        const analysis = getIdenticalDigitProAnalysis(ticks(...digits), settings);

        expect(analysis.identical).toBe(true);
        expect(analysis.signal).toMatchObject({ barrier, contract_type: contractType });
        expect(analysis.streak).toBe(2);
    });

    it('does not signal in 90 differing-digit scenarios', () => {
        const invalidScenarios = Array.from({ length: 90 }, (_, index) => [index % 10, (index + 1) % 10]);

        invalidScenarios.forEach(([previous, current]) => {
            const analysis = getIdenticalDigitProAnalysis(ticks(previous, current), settings);
            expect(analysis.identical).toBe(false);
            expect(analysis.signal).toBeNull();
        });
    });

    it('uses the configured barriers and de-duplicates an identical-digit streak', () => {
        const first = getIdenticalDigitProAnalysis(ticks(4, 4), { ...settings, over_barrier: '5' });
        const continued = getIdenticalDigitProAnalysis(ticks(4, 4, 4), { ...settings, over_barrier: '5' });
        const perTick = getIdenticalDigitProAnalysis(ticks(4, 4, 4), {
            ...settings,
            one_trade_per_identical_digit_streak: false,
            over_barrier: '5',
        });

        expect(first.signal).toMatchObject({ barrier: 5, contract_type: 'DIGITOVER' });
        expect(continued.signal?.id).toBe(first.signal?.id);
        expect(perTick.signal?.id).not.toBe(first.signal?.id);
    });

    it.each([
        [{ ...settings, over_barrier: '-1' }],
        [{ ...settings, over_barrier: '9' }],
        [{ ...settings, over_barrier: '2.5' }],
        [{ ...settings, under_barrier: '0' }],
        [{ ...settings, under_barrier: '10' }],
        [{ ...settings, under_barrier: '3.5' }],
    ])('rejects invalid barrier settings', candidate => {
        expect(validateIdenticalDigitProSettings(candidate)).toEqual(expect.any(String));
    });
});
