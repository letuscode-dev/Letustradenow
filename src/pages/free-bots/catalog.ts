import { MATCHING_ODD_EVEN_XML } from './bots/matching-odd-even';
import { ODD_EVEN_XML } from './bots/odd-even';
import type { FreeBot } from './types';

/** Bots currently published in the Free Bots tab. */
export const FREE_BOTS: FreeBot[] = [{
    id: 'odd-even-bot',
    title: 'Odd Even Bot',
    description: 'Trades the selected Even or Odd contract after the configured number of consecutive matching digits. Use 0 for Even or 1 for Odd when both are enabled.',
    tags: ['Digit Even/Odd', 'Configurable streak', 'Configurable recovery'],
    xml: ODD_EVEN_XML,
}, {
    id: 'matching-odd-even-bot',
    title: 'Matching Pair Over 2 Under 7 Bot',
    description: 'Scans selected Volatility markets and buys Over 2 after identical even digits or Under 7 after identical odd digits. One contract at a time.',
    tags: ['Over 2 / Under 7', 'Multi-market scan', 'Configurable recovery'],
    xml: MATCHING_ODD_EVEN_XML,
}];
