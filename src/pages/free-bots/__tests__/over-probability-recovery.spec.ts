import { OVER_PROBABILITY_RECOVERY_XML } from '../bots/over-probability-recovery';
import { FREE_BOTS } from '../catalog';

it('offers an editable one-tick Over workspace with the requested defaults', () => {
    const doc = new DOMParser().parseFromString(OVER_PROBABILITY_RECOVERY_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITOVER');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('t');
    expect(doc.querySelector('value[name="DURATION"] field')?.textContent).toBe('1');
    for (const [id, expected] of [['opr_stake', '1'], ['opr_window', '15'], ['opr_entry', '60'], ['opr_recovery', '50'], ['opr_payout', '100']]) {
        expect(doc.querySelector(`block[type="variables_set"] > field[id="${id}"]`)?.parentElement?.querySelector('value field')?.textContent).toBe(expected);
    }
    expect(doc.querySelector('block[type="over_probability_recovery_run"] value[name="PAYOUT"] field')?.getAttribute('id')).toBe('opr_payout');
    expect(FREE_BOTS.find(bot => bot.id === 'over-probability-recovery')?.xml).toBe(OVER_PROBABILITY_RECOVERY_XML);
});
