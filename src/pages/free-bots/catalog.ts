import { ANCHOR_TRANSITION_MATRIX_XML } from './bots/anchor-transition-matrix';
import { ANCHOR_TRANSITION_MATRIX_LEAST_XML } from './bots/anchor-transition-matrix-least';
import { ANCHOR_TRANSITION_MATRIX_OVER2_XML } from './bots/anchor-transition-matrix-over2';
import { FREQUENCY_GROUP_DIFFERS_XML } from './bots/frequency-group-differs';
import type { FreeBot } from './types';

/** Bots currently published in the Free Bots tab. */
export const FREE_BOTS: FreeBot[] = [{
    id: 'anchor-transition-matrix',
    title: 'Anchor Transition Matrix — Most Frequent Successor Reversal',
    description: 'When a digit is an anchor’s most frequent successor, trades Digit Differs on that anchor. Configure market, stake, duration, tick window, take profit, stop loss and martingale before running.',
    tags: ['Digit Differs', 'Configurable duration', 'Configurable tick window'],
    xml: ANCHOR_TRANSITION_MATRIX_XML,
}, {
    id: 'anchor-transition-matrix-least',
    title: 'Anchor Transition Matrix — Least Frequent Successor',
    description: 'When a digit is an anchor’s least frequent successor, trades Digit Differs on that anchor. Configure market, stake, duration, tick window, take profit, stop loss and martingale before running.',
    tags: ['Digit Differs', 'Configurable duration', 'Configurable tick window'],
    xml: ANCHOR_TRANSITION_MATRIX_LEAST_XML,
}, {
    id: 'anchor-transition-matrix-over2',
    title: 'Anchor Transition Matrix — Most Frequent Successor Over 2',
    description: 'Trades Digit Over when the percentage of observed successors above the configured prediction meets the minimum probability. Configure market, stake, prediction, duration, tick window, minimum probability, take profit, stop loss and martingale before running.',
    tags: ['Digit Over', 'Configurable duration', 'Configurable tick window'],
    xml: ANCHOR_TRANSITION_MATRIX_OVER2_XML,
}, {
    id: 'frequency-group-differs',
    title: 'Digit Frequency — Paired Index Differs',
    description: 'Uses Market A’s five least frequent digits as signals and trades Differs on the paired digit from Market B’s five most frequent digits. Select Market A in the bot block and Market B in Trade parameters; ties are ordered by digit.',
    tags: ['Digit Differs', 'Configurable duration', 'Configurable tick window'],
    xml: FREQUENCY_GROUP_DIFFERS_XML,
}];
