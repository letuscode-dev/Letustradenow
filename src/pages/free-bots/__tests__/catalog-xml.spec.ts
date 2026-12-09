import { FREE_BOTS } from '../catalog';

it('publishes the anchor transition matrix with a one-tick Differs workspace', () => {
    expect(FREE_BOTS).toHaveLength(1);
    const doc = new DOMParser().parseFromString(FREE_BOTS[0].xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    expect(doc.querySelector('value[name="DURATION"] field')?.textContent).toBe('1');
    expect(doc.querySelector('block[type="anchor_transition_matrix_run"]')).not.toBeNull();
    const windowVariable = doc.querySelector('variable[id="anchor_matrix_window"]');
    const windowSetting = doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_window"]');
    expect(windowVariable?.textContent).toBe('Tick window');
    expect(windowSetting?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1000');
    expect(doc.querySelector('block[type="anchor_transition_matrix_run"] value[name="WINDOW"] field')?.getAttribute('id')).toBe('anchor_matrix_window');
});
