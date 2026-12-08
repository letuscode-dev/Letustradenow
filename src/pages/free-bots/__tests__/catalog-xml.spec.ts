import { FREE_BOTS } from '../catalog';

it('offers the requested bots with valid loadable workspaces', () => {
    expect(FREE_BOTS.map(bot => bot.title)).toEqual(['Third Tick Anchor Differs', 'High Digits Under', 'Three Reference Over', 'Virtual Loss Over']);
    expect(new Set(FREE_BOTS.map(bot => bot.id)).size).toBe(4);
    for (const bot of FREE_BOTS) {
        const document = new DOMParser().parseFromString(bot.xml, 'text/xml');
        expect(document.querySelector('parsererror')).toBeNull();
        expect(document.querySelector('block[type="trade_definition"]')).not.toBeNull();
        expect(document.querySelector('block[type="before_purchase"]')).not.toBeNull();
    }
});
