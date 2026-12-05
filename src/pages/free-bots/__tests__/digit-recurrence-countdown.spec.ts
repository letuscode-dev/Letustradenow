import { DIGIT_RECURRENCE_COUNTDOWN_XML } from '../bots/digit-recurrence-countdown';

it('provides a selected market, fixed stake, and one-tick Differs runner', () => {
    const doc = new DOMParser().parseFromString(DIGIT_RECURRENCE_COUNTDOWN_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="SYMBOL_LIST"]')?.textContent).toBe('1HZ75V');
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('matchesdiffers');
    expect(doc.querySelector('block[type="digit_recurrence_countdown_run"] value[name="STAKE"] field')?.getAttribute('id')).toBe('drc_stake');
});
