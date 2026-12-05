import { ANCHOR_PAIR_HYBRID_XML } from '../bots/anchor-pair-hybrid';

it('offers a loadable demo bot using all anchors with one-tick Even/Odd contracts', () => {
    const doc = new DOMParser().parseFromString(ANCHOR_PAIR_HYBRID_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="SYMBOL_LIST"]')?.textContent).toBe('1HZ75V');
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('evenodd');
    expect(doc.querySelector('block[type="anchor_pair_hybrid_run"] value[name="STAKE"] field')?.getAttribute('id')).toBe('aph_stake');
    expect(doc.querySelector('block[type="anchor_pair_hybrid_run"] value[name="ANCHOR"]')).toBeNull();
});
