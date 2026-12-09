import { FREE_BOTS } from '../catalog';

it('publishes the anchor transition matrix with a one-tick Differs workspace', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'anchor-transition-matrix');
    expect(bot).toBeDefined();
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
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

it('publishes a separate least-successor bot with the configurable window and a one-tick Differs contract', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'anchor-transition-matrix-least');
    expect(bot?.title).toBe('Anchor Transition Matrix — Least Frequent Successor');
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    expect(doc.querySelector('value[name="DURATION"] field')?.textContent).toBe('1');
    const setting = doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_least_window"]');
    expect(setting?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1000');
    expect(doc.querySelector('block[type="anchor_transition_matrix_least_run"] value[name="WINDOW"] field')?.getAttribute('id')).toBe('anchor_matrix_least_window');
});
