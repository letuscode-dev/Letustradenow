import type { EngineSettings, EngineStrategy, EngineTick } from '../engine/types';
import { DIGIT_CROSSOVER_CONTRACTS, evaluateDigitCrossover, isDigitCrossoverSelection } from './digit-crossover';
import { PayoutRecovery } from './payout-recovery';

export const OVER_UNDER_BOT_ID = 'over-under-bot';
type Settings = EngineSettings['strategy_settings'];
type Tick = Pick<EngineTick, 'digit'>;

export const getOverUnderSelection = (settings: Settings) => settings.contract_selection ?? 'over2';

export const getOverUnderAnalysis = (ticks: readonly Tick[], settings: Settings) => {
    const selected = getOverUnderSelection(settings);
    const contract = isDigitCrossoverSelection(selected) ? DIGIT_CROSSOVER_CONTRACTS[selected] : null;
    const previous = ticks[ticks.length - 2]?.digit;
    const current = ticks[ticks.length - 1]?.digit;
    const valid = (digit: number | undefined): digit is number => Number.isInteger(digit) && digit! >= 0 && digit! <= 9;
    const signal = evaluateDigitCrossover(ticks, selected);
    const over = contract?.contract_type === 'DIGITOVER';
    let status = 'Waiting for two valid live digits.';
    if (!contract) status = 'Select a valid contract.';
    else if (valid(previous) && valid(current)) {
        if (signal) status = over ? 'Over entry detected.' : 'Under entry detected.';
        else if (over) status = previous > 3 ? 'Waiting for previous digit ≤ 3.' : 'Waiting for current digit > 3.';
        else status = previous < 6 ? 'Waiting for previous digit ≥ 6.' : 'Waiting for current digit < 6.';
    }
    return {
        barrier: contract?.barrier ?? null,
        contract_type: contract?.contract_type ?? null,
        current_digit: valid(current) ? current : null,
        entry_conditions: over ? 'Previous ≤ 3 and current > 3' : contract ? 'Previous ≥ 6 and current < 6' : 'Select a contract',
        previous_digit: valid(previous) ? previous : null,
        signal,
        status,
    };
};

export const OVER_UNDER_BOT_STRATEGY: EngineStrategy = {
    configuration_fields: [
        { default_value: 'over2', id: 'contract_selection', label: 'Contract type and barrier', type: 'select', values: [
            { label: 'Over 2', value: 'over2' }, { label: 'Over 3', value: 'over3' },
            { label: 'Under 7', value: 'under7' }, { label: 'Under 6', value: 'under6' },
        ] },
        { default_value: true, id: 'payout_recovery', label: 'Payout-Based Recovery', type: 'toggle' },
        { default_value: true, id: 'instant_recovery_mode', label: 'Instant Recovery Mode (after confirmed loss)', type: 'toggle' },
    ],
    create_recovery: settings => new PayoutRecovery(settings.currency, settings.strategy_settings.payout_recovery !== false),
    defer_signal_notifications: true,
    description: 'Enters the selected Over or Under contract when two consecutive digits cross its entry threshold.',
    evaluate_signal: context => evaluateDigitCrossover(context.ticks, getOverUnderSelection(context.settings.strategy_settings)),
    id: OVER_UNDER_BOT_ID,
    instant_recovery_setting: 'instant_recovery_mode',
    name: 'Over/Under Bot',
    require_latest_tick: true,
    required_tick_history: 2,
    tick_history_limit: 2,
    validate_settings: settings => isDigitCrossoverSelection(getOverUnderSelection(settings)) ? null : 'Select Over 2, Over 3, Under 7 or Under 6.',
};
