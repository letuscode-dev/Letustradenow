import { BOUNDARY_BOUNCE_XML } from '../bots/boundary-bounce';

it('offers Boundary Bounce with an editable market, fixed stake and one-tick Over/Under contracts', () => {
    const doc = new DOMParser().parseFromString(BOUNDARY_BOUNCE_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="SYMBOL_LIST"]')?.textContent).toBe('1HZ75V');
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('overunder');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('both');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('t');
    expect(doc.querySelector('value[name="DURATION"] field')?.textContent).toBe('1');
    expect(doc.querySelector('block[type="boundary_bounce_run"] value[name="STAKE"] field')?.getAttribute('id')).toBe('bounce_stake');
    expect(doc.querySelector('block[type="variables_set"] > field[id="bounce_stake"]')?.parentElement?.querySelector('value field')?.textContent).toBe('1');
});
