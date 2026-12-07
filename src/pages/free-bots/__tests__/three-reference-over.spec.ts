import { THREE_REFERENCE_OVER_XML } from '../bots/three-reference-over';
import { FREE_BOTS } from '../catalog';

it('provides a configurable-market, initial-stake, three-tick Over workspace', () => {
    const doc = new DOMParser().parseFromString(THREE_REFERENCE_OVER_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('overunder');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITOVER');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('t');
    expect(doc.querySelector('value[name="DURATION"] field')?.textContent).toBe('3');
    expect(doc.querySelector('block[type="three_reference_over_run"] value[name="STAKE"] field')?.getAttribute('id')).toBe('three_reference_over_stake');
    expect(FREE_BOTS.find(bot => bot.id === 'three-reference-over')?.xml).toBe(THREE_REFERENCE_OVER_XML);
});
