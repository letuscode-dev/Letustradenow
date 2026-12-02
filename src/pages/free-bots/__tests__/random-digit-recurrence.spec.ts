import { RANDOM_DIGIT_RECURRENCE_XML } from '../bots/random-digit-recurrence';

it('loads without mode or virtual payout settings and uses three ticks', () => {
    const doc = new DOMParser().parseFromString(RANDOM_DIGIT_RECURRENCE_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('variable[id="rdrs_live"]')).toBeNull();
    expect(doc.querySelector('variable[id="rdrs_payout"]')).toBeNull();
    expect(doc.querySelector('block[type="random_digit_recurrence_run"] value[name="LIVE"]')).toBeNull();
    expect(doc.querySelector('block[type="trade_definition_tradeoptions"] value[name="DURATION"] field[name="NUM"]')?.textContent).toBe('3');
});
