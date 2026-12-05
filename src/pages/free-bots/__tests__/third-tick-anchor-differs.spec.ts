import { THIRD_TICK_ANCHOR_DIFFERS_XML } from '../bots/third-tick-anchor-differs';
import { FREE_BOTS } from '../catalog';

it('lists a configurable-market, fixed-stake, three-tick Differs workspace', () => {
    const doc = new DOMParser().parseFromString(THIRD_TICK_ANCHOR_DIFFERS_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('field[name="SYMBOL_LIST"]')?.textContent).toBe('1HZ75V');
    expect(doc.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('matchesdiffers');
    expect(doc.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('DIGITDIFF');
    expect(doc.querySelector('field[name="DURATIONTYPE_LIST"]')?.textContent).toBe('t');
    expect(doc.querySelector('value[name="DURATION"] field')?.textContent).toBe('3');
    expect(doc.querySelector('block[type="third_tick_anchor_differs_run"] value[name="STAKE"] field')?.getAttribute('id')).toBe('third_anchor_stake');
    expect(FREE_BOTS.find(bot => bot.id === 'third-tick-anchor-differs')).toMatchObject({
        title: 'Third Tick Anchor Differs', tags: expect.arrayContaining(['Demo & Real', '3 Ticks']),
    });
});
