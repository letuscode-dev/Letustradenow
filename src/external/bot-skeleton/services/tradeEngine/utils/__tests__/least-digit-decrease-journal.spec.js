import { createLeastDigitJournalFilter, formatLeastDigitDecreaseJournal } from '../least-digit-decrease-journal';

it('clearly distinguishes a buy request from a confirmed purchase and identifies the market', () => {
    const signal = { type: 'signal', status: 'submitted', symbol: 'R_10', barrier: 0, lastDigit: 9,
        currentPercentage: 8, windowSize: 1000, stake: 5 };
    expect(formatLeastDigitDecreaseJournal(signal, 'USD').message).toContain('BUY REQUEST SENT');
    expect(formatLeastDigitDecreaseJournal(signal, 'USD').message).toContain('R_10');
    const purchase = formatLeastDigitDecreaseJournal({ type: 'purchase', signal, contractId: 123, barrier: 0, stake: 5, duration: 1 }, 'USD');
    expect(purchase.message).toContain('CONTRACT BOUGHT');
    expect(purchase.message).toContain('R_10');
});

it('limits repeated skipped signals per market and reason while preserving trade events', () => {
    let time = 0;
    const show = createLeastDigitJournalFilter(30000, () => time);
    const skipped = { type: 'signal', status: 'skipped', symbol: 'A', reason: 'Previous contract is not settled' };
    expect(show(skipped)).toBe(true);
    expect(show(skipped)).toBe(false);
    expect(show({ ...skipped, symbol: 'B' })).toBe(true);
    expect(show({ ...skipped, reason: 'Waiting for a different volatility market' })).toBe(true);
    expect(show({ ...skipped, status: 'submitted' })).toBe(true);
    expect(show({ type: 'purchase' })).toBe(true);
    expect(show({ type: 'settlement' })).toBe(true);
    time = 30000;
    expect(show(skipped)).toBe(true);
});
