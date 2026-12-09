import { FREE_BOTS } from '../catalog';

it('publishes the anchor transition matrix with a one-tick Differs workspace', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'anchor-transition-matrix');
    expect(bot).toBeDefined();
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    expect(doc.querySelector('value[name="DURATION"] field')?.getAttribute('id')).toBe('anchor_matrix_duration');
    expect(doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_duration"]')?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1');
    expect(doc.querySelector('block[type="anchor_transition_matrix_run"]')).not.toBeNull();
    const windowVariable = doc.querySelector('variable[id="anchor_matrix_window"]');
    const windowSetting = doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_window"]');
    expect(windowVariable?.textContent).toBe('Tick window');
    expect(windowSetting?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1000');
    expect(doc.querySelector('block[type="anchor_transition_matrix_run"] value[name="WINDOW"] field')?.getAttribute('id')).toBe('anchor_matrix_window');
});

it('publishes the separate Over 2 strategy with one tick and a configurable 1,000-tick window', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'anchor-transition-matrix-over2');
    expect(bot?.title).toBe('Anchor Transition Matrix — Most Frequent Successor Over 2');
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('overunder');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITOVER');
    expect(doc.querySelector('value[name="DURATION"] field')?.getAttribute('id')).toBe('anchor_matrix_over2_duration');
    expect(doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_over2_duration"]')?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1');
    expect(doc.querySelector('value[name="PREDICTION"] field')?.textContent).toBe('2');
    const setting = doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_over2_window"]');
    expect(setting?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1000');
    expect(doc.querySelector('block[type="anchor_transition_matrix_over2_run"] value[name="WINDOW"] field')?.getAttribute('id')).toBe('anchor_matrix_over2_window');
});

it('publishes a separate least-successor bot with the configurable window and a one-tick Differs contract', () => {
    const bot = FREE_BOTS.find(entry => entry.id === 'anchor-transition-matrix-least');
    expect(bot?.title).toBe('Anchor Transition Matrix — Least Frequent Successor');
    const doc = new DOMParser().parseFromString(bot!.xml, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    expect(doc.querySelector('value[name="DURATION"] field')?.getAttribute('id')).toBe('anchor_matrix_least_duration');
    expect(doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_least_duration"]')?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1');
    const setting = doc.querySelector('statement[name="INITIALIZATION"] field[id="anchor_matrix_least_window"]');
    expect(setting?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe('1000');
    expect(doc.querySelector('block[type="anchor_transition_matrix_least_run"] value[name="WINDOW"] field')?.getAttribute('id')).toBe('anchor_matrix_least_window');
});
