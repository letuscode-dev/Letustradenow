import type { ProposalQuote, StrategyRecovery, StrategyRecoverySnapshot } from '../engine/types';
import { getStakeDecimalPlaces } from '../stake/stake-precision';

const QUOTE_SCALE = 10n ** 12n;
const quoteUnits = (value: number) => {
    if (!Number.isFinite(value) || value <= 0 || value >= 1e15) throw new Error('A reliable positive proposal price and payout are required.');
    const units = BigInt(value.toFixed(12).replace('.', ''));
    if (units <= 0n) throw new Error('A reliable positive proposal price and payout are required.');
    return units;
};

/** Losses and proposal ratios use fixed decimal integers; only the final stake is rounded to currency increments. */
export class PayoutRecovery implements StrategyRecovery {
    private outstanding = 0n;
    private step = 0;
    private rate: number | null = null;
    private calculated: number | null = null;
    private readonly factor: number;

    constructor(currency: string, readonly enabled: boolean) {
        this.factor = 10 ** getStakeDecimalPlaces(currency);
    }

    private toUnits(value: number) {
        if (!Number.isFinite(value) || Math.abs(value) >= 1e15) throw new Error('Recovery amount exceeds supported precision.');
        return BigInt(value.toFixed(12).replace('.', ''));
    }

    get snapshot(): StrategyRecoverySnapshot {
        return { outstanding_loss: Number(this.outstanding) / Number(QUOTE_SCALE), step: this.step, quoted_rate: this.rate, calculated_stake: this.calculated };
    }

    onSettlement(profit: number) {
        if (!this.enabled) return;
        if (!Number.isFinite(profit)) throw new Error('Settlement profit is unavailable.');
        const units = this.toUnits(profit);
        this.outstanding = this.outstanding > units ? this.outstanding - units : 0n;
        if (this.outstanding === 0n) this.step = 0;
        this.rate = null;
        this.calculated = null;
    }

    calculate(quote: ProposalQuote) {
        const price = quoteUnits(quote.ask_price);
        const payout = quoteUnits(quote.payout);
        const net = payout - price;
        if (net <= 0n) throw new Error('The proposal has no positive net payout.');
        const denominator = net * QUOTE_SCALE;
        const numerator = this.outstanding * BigInt(this.factor) * price;
        const units = (numerator + denominator - 1n) / denominator;
        if (units <= 0n || units > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('The calculated recovery stake is invalid.');
        this.rate = Number(net) / Number(price);
        this.calculated = Number(units) / this.factor;
        return this.calculated;
    }

    coversLoss(quote: ProposalQuote) {
        const price = quoteUnits(quote.ask_price);
        const payout = quoteUnits(quote.payout);
        const net = payout - price;
        if (net <= 0n) throw new Error('The proposal has no positive net payout.');
        this.rate = Number(net) / Number(price);
        return net >= this.outstanding;
    }

    onRecoveryPurchased() { this.step += 1; }
}
