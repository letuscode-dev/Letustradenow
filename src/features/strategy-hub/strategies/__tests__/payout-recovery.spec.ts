import { PayoutRecovery } from '../payout-recovery';

const quote = (ask_price: number, payout: number) => ({ ask_price, payout, expires_at: Date.now() + 60000, id: 'quote' });

describe('payout-based recovery', () => {
    it('rounds up recovery stakes using the quoted net rate', () => {
        const recovery = new PayoutRecovery('USD', true);
        recovery.onSettlement(-0.5);
        expect(recovery.calculate(quote(1, 1.39))).toBe(1.29);
        expect(recovery.calculate(quote(1, 1.62))).toBe(0.81);
        recovery.onSettlement(-1.29);
        expect(recovery.calculate(quote(1, 1.62))).toBe(2.89);
    });

    it('retains partial losses, clears only after full recovery, and rejects invalid quotes', () => {
        const recovery = new PayoutRecovery('USD', true);
        recovery.onSettlement(-0.5);
        recovery.onRecoveryPurchased();
        recovery.onSettlement(0.2);
        expect(recovery.snapshot).toMatchObject({ outstanding_loss: 0.3, step: 1 });
        expect(recovery.coversLoss(quote(1, 1.29))).toBe(false);
        expect(recovery.coversLoss(quote(1, 1.3))).toBe(true);
        recovery.onSettlement(0.35);
        expect(recovery.snapshot).toMatchObject({ outstanding_loss: 0, step: 0 });
        expect(() => recovery.calculate(quote(1, 1))).toThrow();
    });

    it('does not accumulate losses when disabled', () => {
        const recovery = new PayoutRecovery('USD', false);
        recovery.onSettlement(-1);
        expect(recovery.snapshot.outstanding_loss).toBe(0);
    });

    it('preserves fractional settlement values and rounds up to the currency increment', () => {
        const usd = new PayoutRecovery('USD', true);
        usd.onSettlement(-0.505);
        expect(usd.snapshot.outstanding_loss).toBe(0.505);
        expect(usd.calculate(quote(1, 1.39))).toBe(1.3);
        const btc = new PayoutRecovery('BTC', true);
        btc.onSettlement(-0.0000005);
        expect(btc.calculate(quote(1, 1.39))).toBe(0.00000129);
    });
});
