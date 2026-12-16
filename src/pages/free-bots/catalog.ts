import { ODD_EVEN_XML } from './bots/odd-even';
import type { FreeBot } from './types';

/** Bots currently published in the Free Bots tab. */
export const FREE_BOTS: FreeBot[] = [{
    id: 'odd-even-bot',
    title: 'Odd Even Bot',
    description: 'Trades the selected Even or Odd contract after a matching digit. Configure the market, stake, duration, recovery settings and stop conditions in Bot Builder.',
    tags: ['Digit Even/Odd', 'Matching parity', 'Configurable recovery'],
    xml: ODD_EVEN_XML,
}];
