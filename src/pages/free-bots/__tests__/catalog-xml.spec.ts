import { FREE_BOTS } from '../catalog';

it('offers the requested bots with valid loadable workspaces', () => {
    expect(FREE_BOTS.map(bot => bot.title)).toEqual(['Swift Odd Over/Under', 'Random Differs Parity Recovery', 'Even/Odd Recovery', 'Digit Recurrence Countdown', 'Anchor Pair Hybrid (Demo)', 'Boundary Bounce', 'Third Tick Anchor Differs', 'High Digits Under', 'Over Probability Recovery', 'Three Reference Over/Under']);
    expect(new Set(FREE_BOTS.map(bot => bot.id)).size).toBe(10);
    for (const bot of FREE_BOTS) {
        const document = new DOMParser().parseFromString(bot.xml, 'text/xml');
        expect(document.querySelector('parsererror')).toBeNull();
        expect(document.querySelector('block[type="trade_definition"]')).not.toBeNull();
        expect(document.querySelector('block[type="before_purchase"]')).not.toBeNull();
    }
});
