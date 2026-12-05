import { RANDOM_DIFFERS_PARITY_XML } from '../bots/random-differs-parity';

it('provides an editable market and payout with the requested defaults', () => {
    const doc = new DOMParser().parseFromString(RANDOM_DIFFERS_PARITY_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="SYMBOL_LIST"]')?.textContent).toBe('1HZ75V');
    for (const [id, expected] of [['rdp_stake', '1'], ['rdp_payout', '90'], ['rdp_losses', '5'], ['rdp_target', '10']]) {
        expect(doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector('value[name="VALUE"] field')?.textContent).toBe(expected);
    }
    expect(doc.querySelector('block[type="random_differs_parity_run"] value[name="PAYOUT"] field')?.getAttribute('id')).toBe('rdp_payout');
    expect(doc.querySelector('value[name="DURATION"] field')?.textContent).toBe('1');
});
