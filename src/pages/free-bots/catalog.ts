import { ANCHOR_TRANSITION_MATRIX_XML } from './bots/anchor-transition-matrix';
import { ANCHOR_TRANSITION_MATRIX_LEAST_XML } from './bots/anchor-transition-matrix-least';
import type { FreeBot } from './types';

/** Bots currently published in the Free Bots tab. */
export const FREE_BOTS: FreeBot[] = [{
    id: 'anchor-transition-matrix',
    title: 'Anchor Transition Matrix — Most Frequent Successor Reversal',
    description: 'Trades one-tick Digit Differs using the most frequent successor in a rolling tick window. Set Tick window (2–1,000) under Run once at start before running.',
    tags: ['Digit Differs', '1 Tick', 'Configurable tick window'],
    xml: ANCHOR_TRANSITION_MATRIX_XML,
}, {
    id: 'anchor-transition-matrix-least',
    title: 'Anchor Transition Matrix — Least Frequent Successor',
    description: 'Trades one-tick Digit Differs using the least frequent successor, including digits with no occurrences. Set Tick window (2–1,000) under Run once at start before running.',
    tags: ['Digit Differs', '1 Tick', 'Configurable tick window'],
    xml: ANCHOR_TRANSITION_MATRIX_LEAST_XML,
}];
