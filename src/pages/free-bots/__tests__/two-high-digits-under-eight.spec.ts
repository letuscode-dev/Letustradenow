import { TWO_HIGH_DIGITS_UNDER_EIGHT_XML } from '../bots/two-high-digits-under-eight';
import { FREE_BOTS } from '../catalog';

it('lists a one-tick Under 8 bot that scans all Volatility markets', () => {
    const doc = new DOMParser().parseFromString(TWO_HIGH_DIGITS_UNDER_EIGHT_XML, 'text/xml');

    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('overunder');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITUNDER');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('t');
    expect(doc.querySelector('value[name="DURATION"] field')?.textContent).toBe('1');
    expect(doc.querySelector('value[name="PREDICTION"] field')?.getAttribute('id')).toBe('high_digit_barrier');
    expect(doc.querySelector('block[type="variables_set"] > field[id="high_digit_count"]')?.parentElement?.querySelector('value field')?.textContent).toBe('2');
    expect(doc.querySelector('block[type="variables_set"] > field[id="high_digit_barrier"]')?.parentElement?.querySelector('value field')?.textContent).toBe('8');
    expect(doc.querySelector('block[type="last_two_high_under_eight_run"] value[name="COUNT"] field')?.getAttribute('id')).toBe('high_digit_count');
    expect(doc.querySelector('block[type="last_two_high_under_eight_run"] value[name="BARRIER"] field')?.getAttribute('id')).toBe('high_digit_barrier');
    expect(doc.querySelector('block[type="last_two_high_under_eight_run"] value[name="STAKE"] field')?.getAttribute('id'))
        .toBe('two_high_under_eight_stake');
    expect(FREE_BOTS.find(bot => bot.id === 'two-high-digits-under-eight')).toMatchObject({
        title: 'High Digits Under',
        tags: expect.arrayContaining(['Demo & Real', 'All Volatilities', 'Digit Under', '1 Tick']),
    });
});
