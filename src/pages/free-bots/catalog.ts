import { ANCHOR_TRANSITION_MATRIX_XML } from './bots/anchor-transition-matrix';
import { ANCHOR_TRANSITION_MATRIX_LEAST_XML } from './bots/anchor-transition-matrix-least';
import { ANCHOR_TRANSITION_MATRIX_OVER2_XML } from './bots/anchor-transition-matrix-over2';
import type { FreeBot } from './types';

/** Bots currently published in the Free Bots tab. */
export const FREE_BOTS: FreeBot[] = [{
    id: 'anchor-transition-matrix',
    title: 'Anchor Transition Matrix — Most Frequent Successor Reversal',
    description: 'When a digit is an anchor’s most frequent successor, trades one-tick Digit Differs on that anchor. Set Tick window (2–1,000) under Run once at start before running.',
    tags: ['Digit Differs', '1 Tick', 'Configurable tick window'],
    xml: ANCHOR_TRANSITION_MATRIX_XML,
}, {
    id: 'anchor-transition-matrix-least',
    title: 'Anchor Transition Matrix — Least Frequent Successor',
    description: 'When a digit is an anchor’s least frequent successor, trades one-tick Differs on that anchor. Set Tick window (2–1,000) under Run once at start before running.',
    tags: ['Digit Differs', '1 Tick', 'Configurable tick window'],
    xml: ANCHOR_TRANSITION_MATRIX_LEAST_XML,
}, {
    id: 'anchor-transition-matrix-over2',
    title: 'Anchor Transition Matrix — Most Frequent Successor Over 2',
    description: 'When the current digit’s most frequent successor is 3–9, trades one-tick Digit Over 2. Set Tick window (2–1,000) under Run once at start before running.',
    tags: ['Digit Over 2', '1 Tick', 'Configurable tick window'],
    xml: ANCHOR_TRANSITION_MATRIX_OVER2_XML,
}];
