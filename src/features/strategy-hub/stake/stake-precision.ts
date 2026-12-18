import { getDecimalPlaces } from '@/components/shared/utils/currency/currency';

export const getStakeDecimalPlaces = (currency: string) => getDecimalPlaces(currency || 'USD');

/** Normalize calculated stakes before risk checks and before sending them to the API. */
export const roundStake = (amount: number, currency: string) => {
    const factor = 10 ** getStakeDecimalPlaces(currency);
    return Math.round((amount + Number.EPSILON * Math.abs(amount)) * factor) / factor;
};

export const hasValidStakePrecision = (amount: number, currency: string) =>
    Number.isFinite(amount) && Math.abs(amount - roundStake(amount, currency)) <= Number.EPSILON * Math.max(1, Math.abs(amount)) * 4;

/** Largest representable stake that does not exceed the configured maximum. */
export const floorStakeLimit = (limit: number, currency: string) => {
    const rounded = roundStake(limit, currency);
    return rounded > limit ? roundStake(rounded - 10 ** -getStakeDecimalPlaces(currency), currency) : rounded;
};
