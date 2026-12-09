import { ANCHOR_TRANSITION_MATRIX_XML } from './bots/anchor-transition-matrix';
import type { FreeBot } from './types';

/** Bots currently published in the Free Bots tab. */
export const FREE_BOTS: FreeBot[] = [{
    id: 'anchor-transition-matrix',
    title: 'Anchor Transition Matrix — Most Frequent Successor Reversal',
    description: 'Trades one-tick Digit Differs using the most frequent successor of the latest digit in a rolling history window.',
    tags: ['Digit Differs', '1 Tick', 'Configurable history'],
    xml: ANCHOR_TRANSITION_MATRIX_XML,
}];
