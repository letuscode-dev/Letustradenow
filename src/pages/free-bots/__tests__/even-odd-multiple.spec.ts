import { EVEN_ODD_MULTIPLE_XML } from '../bots/even-odd-multiple';

it('loads the source defaults and connects all nine configurable inputs to the runtime', () => {
    const doc = new DOMParser().parseFromString(EVEN_ODD_MULTIPLE_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const init = doc.querySelector('statement[name="INITIALIZATION"]')!;
    const expected: Record<string, string> = { eo_stake: '2', eo_multiplier: '2', eo_tp: '100', eo_sl: '500',
        eo_lookback: '20', eo_threshold: '70', eo_steps: '8', eo_same: '2', eo_scan: '1' };
    for (const [id, value] of Object.entries(expected)) {
        const variable = init.querySelector(`field[name="VAR"][id="${id}"]`)!;
        expect(variable.parentElement?.querySelector(':scope > value > block > field[name="NUM"]')?.textContent).toBe(value);
        expect(doc.querySelector(`block[type="even_odd_multiple_run"] field[name="VAR"][id="${id}"]`)).not.toBeNull();
    }
    expect(doc.querySelector('field[name="RESTARTONERROR"]')?.textContent).toBe('FALSE');
});
