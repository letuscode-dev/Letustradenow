import { RANDOM_DIGIT_RECURRENCE_XML } from '../bots/random-digit-recurrence';

it('exposes the live-mode selector and defaults to virtual mode', () => {
    const doc = new DOMParser().parseFromString(RANDOM_DIGIT_RECURRENCE_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const field = doc.querySelector('statement[name="INITIALIZATION"] field[name="VAR"][id="rdrs_live"]');
    expect(field?.parentElement?.querySelector(':scope > value > block > field[name="NUM"]')?.textContent).toBe('0');
    expect(doc.querySelector('block[type="random_digit_recurrence_run"] value[name="LIVE"] field[id="rdrs_live"]')).not.toBeNull();
    expect(doc.querySelector('block[type="trade_definition_tradeoptions"] value[name="DURATION"] field[name="NUM"]')?.textContent).toBe('3');
});
