import { FREE_BOTS } from './legacy-catalog.fixture';

it('publishes the odd digit trigger with two tick duration and bounded recovery defaults', () => {
    const bot = FREE_BOTS.find(item => item.id === 'odd-digit-over-2');
    expect(bot).toBeDefined();
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('value[name="DURATION"] field[name="NUM"]')?.textContent).toBe('2');
    expect(doc.querySelector('value[name="PREDICTION"] field[name="NUM"]')?.textContent).toBe('2');
    expect(doc.querySelector('block[type="odd_digit_over_run"]')).toBeTruthy();
});

it('publishes the Adaptive Streak hedge with both one-tick digit contracts and martingale disabled', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'adaptive-streak-reversal-continuation-hedge')!;
    expect(bot.title).toBe('Adaptive Streak Reversal and Continuation Hedge Bot');
    const doc = new DOMParser().parseFromString(bot.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('overunder');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('both');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('t');
    expect(doc.querySelector('value[name="DURATION"] field[name="NUM"]')?.textContent).toBe('1');
    for (const [id, value] of [['streak_hedge_stake', '1'], ['streak_hedge_allocation', '70'], ['streak_hedge_length', '4'],
        ['streak_hedge_profit', '0'], ['streak_hedge_loss', '0'], ['streak_hedge_loss_limit', '0'], ['streak_hedge_multiplier', '2']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(value);
    }
    expect(doc.querySelector('variable[id="streak_hedge_samples"]')).toBeNull();
    expect(doc.querySelector('block[type="adaptive_streak_hedge_run"] field[name="STRATEGY_MODE"]')?.textContent).toBe('automatic');
    expect(doc.querySelector('block[type="adaptive_streak_hedge_run"] field[name="INITIAL_STRATEGY"]')?.textContent).toBe('continuation');
    expect(doc.querySelector('block[type="adaptive_streak_hedge_run"] value[name="MARTINGALE_ENABLED"] field')?.getAttribute('id')).toBe('streak_hedge_enabled');
    expect(doc.querySelector('statement[name="INITIALIZATION"] block[type="logic_boolean"] field[name="BOOL"]')?.textContent).toBe('FALSE');
});

it('publishes Adaptive Conditional Digit Avoidance with the requested defaults', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'adaptive-conditional-digit-avoidance')!;
    expect(bot.title).toBe('Adaptive Conditional Digit Avoidance');
    const doc = new DOMParser().parseFromString(bot.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    for (const [id, value] of [['avoidance_history', '1000'], ['avoidance_probability', '95'], ['avoidance_observations', '100'],
        ['avoidance_margin', '2'], ['avoidance_duration', '1'], ['avoidance_multiplier', '2'], ['avoidance_profit', '0'], ['avoidance_loss', '0']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(value);
    }
    expect(doc.querySelector('block[type="adaptive_conditional_digit_avoidance_run"] value[name="MARTINGALE_ENABLED"] field')?.getAttribute('id')).toBe('avoidance_enabled');
    expect(doc.querySelector('statement[name="INITIALIZATION"] block[type="logic_boolean"] field[name="BOOL"]')?.textContent).toBe('TRUE');
});

it('publishes Unchanged Percentage Digit Differs with configurable requested defaults', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'unchanged-percentage-differs')!;
    expect(bot.title).toBe('Unchanged Percentage — Digit Differs');
    const doc = new DOMParser().parseFromString(bot.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    for (const [id, value] of [['unchanged_window', '100'], ['unchanged_duration', '1'], ['unchanged_multiplier', '2'], ['unchanged_profit', '0'], ['unchanged_loss', '0']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(value);
    }
    expect(doc.querySelector('block[type="unchanged_percentage_differs_run"] value[name="MARTINGALE_ENABLED"] field')?.getAttribute('id')).toBe('unchanged_enabled');
    expect(doc.querySelector('statement[name="INITIALIZATION"] block[type="logic_boolean"] field[name="BOOL"]')?.textContent).toBe('TRUE');
});

it('publishes Dual Digit Momentum with both directions and configurable defaults', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'dual-digit-momentum')!;
    expect(bot.title).toBe('Dual Digit Momentum — Over 2 & Under 7');
    const doc = new DOMParser().parseFromString(bot.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('overunder');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('both');
    for (const [id, value] of [['dual_momentum_long', '100'],
        ['dual_momentum_duration', '1'], ['dual_momentum_multiplier', '2'], ['dual_momentum_profit', '0'], ['dual_momentum_loss', '0']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(value);
    }
    expect(doc.querySelector('block[type="dual_digit_momentum_run"] value[name="MARTINGALE_ENABLED"] field')?.getAttribute('id')).toBe('dual_momentum_enabled');
    expect(doc.querySelector('statement[name="INITIALIZATION"] block[type="dual_digit_momentum_direction"] field[name="DIRECTION"]')?.textContent).toBe('BOTH');
    expect(doc.querySelector('block[type="dual_digit_momentum_run"] value[name="DIRECTION"] field')?.getAttribute('id')).toBe('dual_momentum_direction');
    expect(doc.querySelector('variable[id="dual_momentum_long"]')?.textContent).toBe('Historical window size');
    expect(doc.querySelector('variable[id="dual_momentum_short"]')).toBeNull();
    expect(doc.querySelector('variable[id="dual_momentum_min"]')).toBeNull();
});

it('publishes Dominant Digit Anchor Momentum with configurable requested defaults', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'dominant-digit-momentum')!;
    expect(bot.title).toBe('Dominant Digit Anchor Momentum — Over 2');
    const doc = new DOMParser().parseFromString(bot.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITOVER');
    expect(doc.querySelector('value[name="PREDICTION"] field')?.textContent).toBe('2');
    for (const [id, value] of [['momentum_long', '100'], ['momentum_short', '20'], ['momentum_count', '2'],
        ['momentum_over', '70'], ['momentum_min', '0'], ['momentum_duration', '1'], ['momentum_multiplier', '2']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(value);
    }
    expect(doc.querySelector('block[type="dominant_digit_momentum_run"] value[name="MARTINGALE_ENABLED"] field')?.getAttribute('id')).toBe('momentum_enabled');
});

it('publishes Adaptive Reset Probability Matrix with requested defaults', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'adaptive-reset-probability')!;
    expect(bot.title).toBe('Adaptive Reset Probability Matrix');
    const doc = new DOMParser().parseFromString(bot.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('reset');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('m');
    for (const [id, value] of [['adaptive_reset_history', '10000'], ['adaptive_reset_pattern', '5'], ['adaptive_reset_probability', '75'],
        ['adaptive_reset_observations', '100'], ['adaptive_reset_margin', '2'], ['adaptive_reset_duration', '2'], ['adaptive_reset_multiplier', '2']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(value);
    }
    expect(doc.querySelector('block[type="adaptive_reset_probability_run"] value[name="MARTINGALE_ENABLED"] field')?.getAttribute('id')).toBe('adaptive_reset_enabled');
});

it('publishes Tick Exhaustion Reset with both reset contracts, two minutes and configurable controls', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'tick-exhaustion-reset')!;
    expect(bot.title).toBe('Tick Exhaustion Reset');
    const doc = new DOMParser().parseFromString(bot.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('reset');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('both');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('m');
    for (const [id, value] of [['tick_exhaustion_window', '5'], ['tick_exhaustion_duration', '2'],
        ['tick_exhaustion_martingale', '2'], ['tick_exhaustion_take_profit', '0'], ['tick_exhaustion_stop_loss', '0']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(value);
    }
    expect(doc.querySelector('statement[name="INITIALIZATION"] block[type="logic_boolean"] field[name="BOOL"]')?.textContent).toBe('TRUE');
    expect(doc.querySelector('block[type="tick_exhaustion_reset_run"] value[name="MARTINGALE_ENABLED"] field')?.getAttribute('id')).toBe('tick_exhaustion_enabled');
});

it('publishes Digit Frequency Rise Over 2 with the requested settings', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'digit-frequency-rise-over')!;
    expect(bot.title).toBe('Digit Frequency Rise Over 2');
    const doc = new DOMParser().parseFromString(bot.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITOVER');
    expect(doc.querySelector('value[name="PREDICTION"] field')?.textContent).toBe('2');
    for (const [id, value] of [['frequency_rise_over_window', '1000'], ['frequency_rise_over_duration', '1'],
        ['frequency_rise_over_payout', '63'], ['frequency_rise_over_take_profit', '0'], ['frequency_rise_over_stop_loss', '0']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(value);
    }
    expect(doc.querySelector('block[type="digit_frequency_rise_over_run"] value[name="WINDOW"] field')?.getAttribute('id')).toBe('frequency_rise_over_window');
    expect(doc.querySelector('block[type="digit_frequency_rise_over_run"] value[name="PAYOUT_PERCENT"] field')?.getAttribute('id')).toBe('frequency_rise_over_payout');
    expect(doc.querySelector('block[type="digit_frequency_rise_over_run"] value[name="MARTINGALE"]')).toBeNull();
});

it.each(['anchor-transition-matrix', 'anchor-transition-matrix-least', 'anchor-transition-matrix-over2', 'frequency-group-differs', 'sudden-surge-differs'])(
    'exposes disabled-by-default risk settings for %s', id => {
        const bot = FREE_BOTS.find(entry => entry.id === id)!;
        const doc = new DOMParser().parseFromString(bot.xml, 'text/xml');
        for (const [label, expected] of [['Take profit (0 disables)', '0'], ['Stop loss (0 disables)', '0'], ['Martingale multiplier (1 disables)', '1']]) {
            const variable = [...doc.querySelectorAll('variable')].find(item => item.textContent === label);
            expect(variable).toBeDefined();
            const identifier = variable!.getAttribute('id');
            const setting = doc.querySelector(`statement[name="INITIALIZATION"] field[id="${identifier}"]`);
            expect(setting?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(expected);
            expect(doc.querySelector(`block[type$="_run"] value field[id="${identifier}"]`)).not.toBeNull();
        }
    }
);

it('publishes Sudden Surge Differs with its configurable defaults', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'sudden-surge-differs');
    expect(bot?.title).toBe('Sudden Surge Differs');
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    for (const [id, value] of [['sudden_surge_window', '10'], ['sudden_surge_min_occurrences', '3'], ['sudden_surge_duration', '1']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(value);
    }
    expect(doc.querySelector('block[type="sudden_surge_differs_run"] value[name="MIN_OCCURRENCES"] field')?.getAttribute('id')).toBe('sudden_surge_min_occurrences');
});

it('publishes Six-Contract Loop with its requested defaults and risk settings', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'six-contract-loop');
    expect(bot?.title).toBe('Six-Contract Loop — Even/Odd Recovery');
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    for (const [id, value] of [['six_loop_confirmation', '2'], ['six_loop_martingale', '2'], ['six_loop_duration', '1'], ['six_loop_take_profit', '0'], ['six_loop_stop_loss', '0']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(value);
    }
    expect(doc.querySelector('block[type="six_contract_loop_run"] value[name="CONFIRMATION"] field')?.getAttribute('id')).toBe('six_loop_confirmation');
    expect(doc.querySelector('statement[name="INITIALIZATION"] block[type="six_contract_loop_recovery_parity"] field[name="PARITY"]')?.textContent).toBe('EVEN');
    expect(doc.querySelector('statement[name="INITIALIZATION"] field[id="six_loop_recovery"]')?.textContent).toBe('Recovery contract (Even/Odd)');
    expect(doc.querySelector('block[type="six_contract_loop_run"] value[name="RECOVERY_CHOICE"] field')?.getAttribute('id')).toBe('six_loop_recovery');
});

it('publishes the cross-market same-digit bot with the requested defaults and configurable duration and stake', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'frequency-group-differs');
    expect(bot?.title).toBe('Cross-Market Same Digit Differs');
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    expect(doc.querySelector('field[name="SYMBOL_LIST"]')?.textContent).toBe('1HZ25V');
    expect(doc.querySelector('block[type="frequency_group_differs_run"] field[name="SIGNAL_MARKET"]')?.textContent).toBe('1HZ75V');
    expect(doc.querySelector('value[name="DURATION"] field')?.getAttribute('id')).toBe('frequency_group_duration');
    expect(doc.querySelector('value[name="AMOUNT"] field')?.getAttribute('id')).toBe('frequency_group_stake');
    expect(doc.querySelector('variable[id="frequency_group_window"]')).toBeNull();
    expect(doc.querySelector('block[type="frequency_group_differs_run"] value[name="WINDOW"]')).toBeNull();
});

it('publishes the anchor transition matrix with a one-tick Differs workspace', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'anchor-transition-matrix');
    expect(bot).toBeDefined();
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    expect(doc.querySelector('value[name="DURATION"] field')?.getAttribute('id')).toBe('anchor_matrix_duration');
    expect(doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_duration"]')?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1');
    expect(doc.querySelector('block[type="anchor_transition_matrix_run"]')).not.toBeNull();
    const windowVariable = doc.querySelector('variable[id="anchor_matrix_window"]');
    const windowSetting = doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_window"]');
    expect(windowVariable?.textContent).toBe('Tick window');
    expect(windowSetting?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1000');
    expect(doc.querySelector('block[type="anchor_transition_matrix_run"] value[name="WINDOW"] field')?.getAttribute('id')).toBe('anchor_matrix_window');
});

it('publishes the separate Over 2 strategy with one tick and a configurable 1,000-tick window', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'anchor-transition-matrix-over2');
    expect(bot?.title).toBe('Anchor Transition Matrix — Most Frequent Successor Over 2');
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('overunder');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITOVER');
    expect(doc.querySelector('value[name="DURATION"] field')?.getAttribute('id')).toBe('anchor_matrix_over2_duration');
    expect(doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_over2_duration"]')?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1');
    expect(doc.querySelector('value[name="PREDICTION"] field')?.textContent).toBe('2');
    const probability = doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_over2_min_probability"]');
    expect(probability?.textContent).toBe('Minimum Probability (%)');
    expect(probability?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('75');
    expect(doc.querySelector('block[type="anchor_transition_matrix_over2_run"] value[name="MIN_PROBABILITY"] field')?.getAttribute('id')).toBe('anchor_matrix_over2_min_probability');
    const setting = doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_over2_window"]');
    expect(setting?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1000');
    expect(doc.querySelector('block[type="anchor_transition_matrix_over2_run"] value[name="WINDOW"] field')?.getAttribute('id')).toBe('anchor_matrix_over2_window');
});

it('publishes a separate least-successor bot with the configurable window and a one-tick Differs contract', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'anchor-transition-matrix-least');
    expect(bot?.title).toBe('Anchor Transition Matrix — Least Frequent Successor');
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    expect(doc.querySelector('value[name="DURATION"] field')?.getAttribute('id')).toBe('anchor_matrix_least_duration');
    expect(doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_least_duration"]')?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1');
    const setting = doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_least_window"]');
    expect(setting?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1000');
    expect(doc.querySelector('block[type="anchor_transition_matrix_least_run"] value[name="WINDOW"] field')?.getAttribute('id')).toBe('anchor_matrix_least_window');
});
