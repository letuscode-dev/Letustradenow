import { THREE_REFERENCE_OVER_XML } from '../bots/three-reference-over';
import { FREE_BOTS } from '../catalog';

it('provides a configurable-market Over workspace with configurable entry and recovery durations', () => {
    const doc = new DOMParser().parseFromString(THREE_REFERENCE_OVER_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('overunder');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITOVER');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('t');
    expect(doc.querySelector('block[type="trade_definition_tradeoptions"] value[name="DURATION"] field')?.getAttribute('id')).toBe('three_reference_over_entry_duration');
    expect(doc.querySelector('block[type="three_reference_over_run"] value[name="STAKE"] field')?.getAttribute('id')).toBe('three_reference_over_stake');
    for (const [id, expected] of [['three_reference_over_stake', '1'], ['three_reference_over_recovery_barrier', '3'],
        ['three_reference_over_payout', '63'], ['three_reference_over_take_profit', '0'], ['three_reference_over_stop_loss', '0'],
        ['three_reference_over_entry_duration', '3'], ['three_reference_over_recovery_duration', '3']]) {
        const field = doc.querySelector(`block[type="variables_set"] > field[id="${id}"]`);
        expect(field?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(expected);
    }
    for (const [input, id] of [['RECOVERY_BARRIER', 'three_reference_over_recovery_barrier'], ['PAYOUT', 'three_reference_over_payout'],
        ['TAKE_PROFIT', 'three_reference_over_take_profit'], ['STOP_LOSS', 'three_reference_over_stop_loss'],
        ['ENTRY_DURATION', 'three_reference_over_entry_duration'], ['RECOVERY_DURATION', 'three_reference_over_recovery_duration']]) {
        expect(doc.querySelector(`block[type="three_reference_over_run"] value[name="${input}"] field`)?.getAttribute('id')).toBe(id);
    }
    expect(FREE_BOTS.find(bot => bot.id === 'three-reference-over')?.xml).toBe(THREE_REFERENCE_OVER_XML);
});
