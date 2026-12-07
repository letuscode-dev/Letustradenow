import { TWO_HIGH_DIGITS_UNDER_EIGHT_XML } from '../bots/two-high-digits-under-eight';
import { FREE_BOTS } from '../catalog';

it('lists a one-tick Under 8 bot that scans all Volatility markets', () => {
    const doc = new DOMParser().parseFromString(TWO_HIGH_DIGITS_UNDER_EIGHT_XML, 'text/xml');

    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('overunder');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITUNDER');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('t');
    expect(doc.querySelector('value[name="DURATION"] field')?.textContent).toBe('1');
    expect(doc.querySelector('value[name="PREDICTION"] field')?.textContent).toBe('8');
    expect(doc.querySelector('block[type="last_two_high_under_eight_run"] value[name="STAKE"] field')?.getAttribute('id'))
        .toBe('two_high_under_eight_stake');
    expect(FREE_BOTS.find(bot => bot.id === 'two-high-digits-under-eight')).toMatchObject({
        title: 'Two High Digits Under 8',
        tags: expect.arrayContaining(['Demo & Real', 'All Volatilities', 'Under 8', '1 Tick']),
    });
});
