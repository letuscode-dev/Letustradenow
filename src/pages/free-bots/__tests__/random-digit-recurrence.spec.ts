import { RANDOM_DIGIT_RECURRENCE_XML } from '../bots/random-digit-recurrence';

it('loads without mode or virtual payout settings and exposes configurable ticks', () => {
    const doc = new DOMParser().parseFromString(RANDOM_DIGIT_RECURRENCE_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('variable[id="rdrs_live"]')).toBeNull();
    expect(doc.querySelector('variable[id="rdrs_payout"]')).toBeNull();
    expect(doc.querySelector('block[type="random_digit_recurrence_run"] value[name="LIVE"]')).toBeNull();
    const initValue = (id: string) => doc.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`)?.parentElement?.querySelector(':scope > value > block > field[name="NUM"]')?.textContent;
    expect(initValue('rdrs_duration')).toBe('3');
    expect(doc.querySelector('variable[id="rdrs_observe"]')).toBeNull();
    expect(initValue('rdrs_losses')).toBe('2');
    expect(initValue('rdrs_recovery_payout')).toBe('40');
    expect(doc.querySelector('block[type="random_digit_recurrence_run"] value[name="RECOVERY_PAYOUT"] field[id="rdrs_recovery_payout"]')).not.toBeNull();
    expect(doc.querySelector('block[type="trade_definition_tradeoptions"] value[name="DURATION"] field[id="rdrs_duration"]')).not.toBeNull();
});
