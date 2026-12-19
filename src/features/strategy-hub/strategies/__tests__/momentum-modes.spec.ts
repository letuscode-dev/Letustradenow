import { COMBINED_DIGIT_MOMENTUM_STRATEGY, evaluateClusterMomentum, evaluateDirectionalMomentum, evaluateMomentum } from '../combined-digit-momentum';

const ticks = (digits: number[]) => digits.map((digit, epoch) => ({ digit, epoch, quote: 100 + digit / 100 }));
const label = (signal: ReturnType<typeof evaluateMomentum>) => signal ? `${signal.contract_type}:${signal.barrier}` : null;

describe('independent momentum modes', () => {
    it.each([
        [[1, 2, 3, 4, 6], 'DIGITOVER:2'], [[4, 6, 3, 5, 8], 'DIGITOVER:3'],
        [[9, 8, 6, 5, 3], 'DIGITUNDER:7'], [[5, 4, 6, 3, 1], 'DIGITUNDER:6'], [[8, 6, 9, 4, 7], null],
    ])('preserves combined mode for %s', (digits, expected) => expect(label(evaluateMomentum(ticks(digits as number[]), {}))).toBe(expected));

    it.each([
        [[3, 8, 1, 3, 7], 'DIGITOVER:2'], [[8, 6, 9, 4, 7], 'DIGITOVER:3'],
        [[6, 1, 8, 6, 2], 'DIGITUNDER:7'], [[1, 4, 0, 5, 2], 'DIGITUNDER:6'],
        [[4, 5, 6, 4, 5], null], [[0, 9, 1, 8, 5], null],
    ])('resolves cluster concentrations for %s', (digits, expected) => expect(label(evaluateClusterMomentum(ticks(digits as number[]), {}))).toBe(expected));

    it.each([
        [[1, 3, 5], 'DIGITOVER:2'], [[2, 4, 6], 'DIGITOVER:2'], [[3, 6, 8], 'DIGITOVER:3'], [[4, 7, 9], 'DIGITOVER:3'],
        [[9, 7, 5], 'DIGITUNDER:7'], [[8, 6, 4], 'DIGITUNDER:7'], [[7, 4, 1], 'DIGITUNDER:6'], [[6, 3, 0], 'DIGITUNDER:6'],
        [[3, 7, 4], null], [[5, 5, 8], null],
    ])('resolves direction for %s', (digits, expected) => expect(label(evaluateDirectionalMomentum(ticks(digits as number[]), {}))).toBe(expected));

    it('matches an independent reference for every three-digit combination and toggle mask', () => {
        for (let a = 0; a <= 9; a++) for (let b = 0; b <= 9; b++) for (let c = 0; c <= 9; c++) for (let mask = 0; mask < 16; mask++) {
            const settings = { enable_over_2: Boolean(mask & 1), enable_over_3: Boolean(mask & 2), enable_under_7: Boolean(mask & 4), enable_under_6: Boolean(mask & 8) };
            let expected: string | null = null;
            if (a < b && b < c) expected = c >= 7 && settings.enable_over_3 ? 'DIGITOVER:3' : c >= 4 && settings.enable_over_2 ? 'DIGITOVER:2' : null;
            if (a > b && b > c) expected = c <= 2 && settings.enable_under_6 ? 'DIGITUNDER:6' : c <= 5 && settings.enable_under_7 ? 'DIGITUNDER:7' : null;
            if (label(evaluateDirectionalMomentum(ticks([a, b, c]), settings)) !== expected) throw new Error(`Mismatch ${a}${b}${c} mask ${mask}`);
        }
    });

    it('honours custom windows, invalid windows, toggles and directional ties', () => {
        expect(label(evaluateClusterMomentum(ticks([8, 8, 8, 8, 8, 1]), { cluster_window: '6', cluster_minimum: '5' }))).toBe('DIGITOVER:3');
        expect(label(evaluateClusterMomentum(ticks([8, 8, 8, 8, 8, 1]), { cluster_window: '6', cluster_minimum: '7' }))).toBeNull();
        expect(label(evaluateClusterMomentum(ticks([8, 6, 9, 4, 7]), { enable_over_3: false }))).toBe('DIGITOVER:2');
        expect(label(evaluateClusterMomentum(ticks([4, 5, 6, 4, 5]), { enable_under_6: false, enable_under_7: false }))).toBe('DIGITOVER:3');
        expect(label(evaluateDirectionalMomentum(ticks([4, 7, 9]), { enable_over_3: false }))).toBe('DIGITOVER:2');
        expect(COMBINED_DIGIT_MOMENTUM_STRATEGY.validate_settings?.({ momentum_mode: 'cluster', cluster_window: '5', cluster_minimum: '6' })).toBeTruthy();
        for (const [window, minimum] of [[5, 4], [6, 5], [8, 6], [10, 8]]) {
            const digits = [...Array(minimum).fill(9), ...Array(window - minimum).fill(0)];
            expect(label(evaluateClusterMomentum(ticks(digits), { cluster_window: String(window), cluster_minimum: String(minimum) }))).toBe('DIGITOVER:3');
        }
    });

    it('matches independently counted cluster signals for all five-digit windows and toggle masks', () => {
        for (let n = 0; n < 100000; n++) {
            const digits = String(n).padStart(5, '0').split('').map(Number);
            const counts = [digits.filter(x => x > 2).length, digits.filter(x => x > 3).length, digits.filter(x => x < 7).length, digits.filter(x => x < 6).length];
            const sample = ticks(digits);
            for (let mask = 0; mask < 16; mask++) {
                const settings = { enable_over_2: Boolean(mask & 1), enable_over_3: Boolean(mask & 2), enable_under_7: Boolean(mask & 4), enable_under_6: Boolean(mask & 8) };
                const up = settings.enable_over_3 && counts[1] >= 4 ? 3 : settings.enable_over_2 && counts[0] >= 4 ? 2 : null;
                const down = settings.enable_under_6 && counts[3] >= 4 ? 6 : settings.enable_under_7 && counts[2] >= 4 ? 7 : null;
                const expected = up != null && down != null && counts[0] === counts[2] ? null : up != null && (down == null || counts[0] > counts[2]) ? `DIGITOVER:${up}` : down != null ? `DIGITUNDER:${down}` : null;
                if (label(evaluateClusterMomentum(sample, settings)) !== expected) throw new Error(`Cluster mismatch ${digits} mask ${mask}`);
            }
        }
    });
});
