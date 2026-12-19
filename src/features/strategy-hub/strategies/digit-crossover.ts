import type { EngineTick, StrategySignal } from '../engine/types';

export type DigitCrossoverSelection = 'over2' | 'over3' | 'under7' | 'under6';
type DigitTick = Pick<EngineTick, 'digit'>;

export const DIGIT_CROSSOVER_CONTRACTS: Record<DigitCrossoverSelection, Pick<StrategySignal, 'barrier' | 'contract_type'>> = {
    over2: { barrier: 2, contract_type: 'DIGITOVER' },
    over3: { barrier: 3, contract_type: 'DIGITOVER' },
    under7: { barrier: 7, contract_type: 'DIGITUNDER' },
    under6: { barrier: 6, contract_type: 'DIGITUNDER' },
};

export const isDigitCrossoverSelection = (value: unknown): value is DigitCrossoverSelection =>
    typeof value === 'string' && Object.prototype.hasOwnProperty.call(DIGIT_CROSSOVER_CONTRACTS, value);

const validDigit = (digit: number) => Number.isInteger(digit) && digit >= 0 && digit <= 9;

/** A signal uses only the latest two valid ticks and never changes the selected contract. */
export const evaluateDigitCrossover = (ticks: readonly DigitTick[], selected: unknown): StrategySignal | null => {
    if (ticks.length < 2 || !isDigitCrossoverSelection(selected)) return null;
    const previous = ticks[ticks.length - 2].digit;
    const current = ticks[ticks.length - 1].digit;
    if (!validDigit(previous) || !validDigit(current)) return null;
    const contract = DIGIT_CROSSOVER_CONTRACTS[selected];
    const crossed = contract.contract_type === 'DIGITOVER' ? previous <= 3 && current > 3 : previous >= 6 && current < 6;
    return crossed ? { ...contract } : null;
};
