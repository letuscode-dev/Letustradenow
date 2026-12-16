import { ODD_EVEN_XML } from './bots/odd-even';
import type { FreeBot } from './types';

/** Bots currently published in the Free Bots tab. */
export const FREE_BOTS: FreeBot[] = [{
    id: 'odd-even-bot',
    title: 'Odd Even Bot',
    description: 'Trades Even after an odd-to-even transition, or Odd after an even-to-odd transition. When both contracts are enabled, use 0 for Even or 1 for Odd.',
    tags: ['Digit Even/Odd', 'Two-digit transition', 'Configurable recovery'],
    xml: ODD_EVEN_XML,
}];
