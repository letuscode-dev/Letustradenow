import { EVEN_ODD_RECOVERY_XML } from '../bots/even-odd-recovery';

it('loads with Even/Odd, the selected market, and the requested recovery defaults', () => {
    const doc = new DOMParser().parseFromString(EVEN_ODD_RECOVERY_XML, 'text/xml');
    expect(doc.querySelector('field[name="SYMBOL_LIST"]')?.textContent).toBe('1HZ75V');
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('evenodd');
    expect(doc.querySelector('block[type="even_odd_recovery_run"]')).not.toBeNull();
    const initializedValue = (id: string) => doc.querySelector(`block[type="variables_set"] > field[id="${id}"]`)
        ?.parentElement?.querySelector('value field[name="NUM"]')?.textContent;
    expect(initializedValue('eor_payout')).toBe('90');
    expect(initializedValue('eor_losses')).toBe('5');
});
