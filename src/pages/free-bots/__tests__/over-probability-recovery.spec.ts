import { OVER_PROBABILITY_RECOVERY_XML } from '../bots/over-probability-recovery';
import { FREE_BOTS } from '../catalog';

it('offers an editable Over workspace with the requested defaults', () => {
    const doc = new DOMParser().parseFromString(OVER_PROBABILITY_RECOVERY_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITOVER');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('t');
    expect(doc.querySelector('block[type="trade_definition_tradeoptions"] value[name="DURATION"] field')?.getAttribute('id')).toBe('opr_duration');
    expect(doc.querySelector('block[type="trade_definition_tradeoptions"] value[name="PREDICTION"] field')?.getAttribute('id')).toBe('opr_entry_barrier');
    for (const [id, expected] of [['opr_stake', '0.35'], ['opr_window', '10'], ['opr_entry', '70'], ['opr_recovery', '70'], ['opr_payout', '40'], ['opr_stop_loss', '0'], ['opr_take_profit', '0'], ['opr_duration', '1'], ['opr_entry_barrier', '2'], ['opr_recovery_barrier', '2']]) {
        expect(doc.querySelector(`block[type="variables_set"] > field[id="${id}"]`)?.parentElement?.querySelector('value field')?.textContent).toBe(expected);
    }
    expect(doc.querySelector('block[type="over_probability_recovery_run"] value[name="PAYOUT"] field')?.getAttribute('id')).toBe('opr_payout');
    expect(doc.querySelector('block[type="over_probability_recovery_run"] value[name="STOP_LOSS"] field')?.getAttribute('id')).toBe('opr_stop_loss');
    expect(doc.querySelector('block[type="over_probability_recovery_run"] value[name="TAKE_PROFIT"] field')?.getAttribute('id')).toBe('opr_take_profit');
    expect(doc.querySelector('block[type="over_probability_recovery_run"] value[name="DURATION"] field')?.getAttribute('id')).toBe('opr_duration');
    expect(doc.querySelector('block[type="over_probability_recovery_run"] value[name="ENTRY_BARRIER"] field')?.getAttribute('id')).toBe('opr_entry_barrier');
    expect(doc.querySelector('block[type="over_probability_recovery_run"] value[name="RECOVERY_BARRIER"] field')?.getAttribute('id')).toBe('opr_recovery_barrier');
    expect(FREE_BOTS.find(bot => bot.id === 'over-probability-recovery')?.xml).toBe(OVER_PROBABILITY_RECOVERY_XML);
});
