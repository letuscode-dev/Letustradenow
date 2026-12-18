import { type ContractParameters, DIGIT_CONTRACT_TYPES, type EngineSettings, type StrategySignal } from '../engine/types';
import { getStakeDecimalPlaces, hasValidStakePrecision, roundStake } from '../stake/stake-precision';

const requiresBarrier = (contract_type: string) =>
    contract_type === 'DIGITOVER' || contract_type === 'DIGITUNDER' || contract_type === 'DIGITDIFF' || contract_type === 'DIGITMATCH';

export const isProposalFresh = (expires_at: number, now: number) => Number.isFinite(expires_at) && expires_at > now;

export const prepareDigitContract = (settings: EngineSettings, signal: StrategySignal, stake: number): ContractParameters => {
    if (!DIGIT_CONTRACT_TYPES.includes(signal.contract_type)) throw new Error('Unsupported contract type.');
    if (!Number.isFinite(stake) || stake <= 0) throw new Error('Stake must be positive.');
    if (!hasValidStakePrecision(stake, settings.currency)) throw new Error(`Stake must have no more than ${getStakeDecimalPlaces(settings.currency)} decimal places.`);
    if (!Number.isInteger(settings.duration) || settings.duration < 1) throw new Error('Duration must be at least one tick.');
    if (!settings.currency || !settings.symbol) throw new Error('Currency and market are required.');
    if (requiresBarrier(signal.contract_type) && (!Number.isInteger(signal.barrier) || signal.barrier! < 0 || signal.barrier! > 9)) {
        throw new Error('A digit contract barrier must be between 0 and 9.');
    }
    if (signal.contract_type === 'DIGITOVER' && signal.barrier! > 8) {
        throw new Error('A DIGITOVER barrier must be between 0 and 8.');
    }
    if (signal.contract_type === 'DIGITUNDER' && signal.barrier! < 1) {
        throw new Error('A DIGITUNDER barrier must be between 1 and 9.');
    }

    return {
        amount: roundStake(stake, settings.currency),
        ...(requiresBarrier(signal.contract_type) ? { barrier: signal.barrier } : {}),
        basis: 'stake',
        contract_type: signal.contract_type,
        currency: settings.currency,
        duration: settings.duration,
        duration_unit: 't',
        symbol: settings.symbol,
    };
};
