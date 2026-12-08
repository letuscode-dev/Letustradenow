import { THIRD_TICK_ANCHOR_DIFFERS_XML } from './bots/third-tick-anchor-differs';
import { THREE_REFERENCE_OVER_XML } from './bots/three-reference-over';
import { TWO_HIGH_DIGITS_UNDER_EIGHT_XML } from './bots/two-high-digits-under-eight';
import { VIRTUAL_LOSS_OVER_XML } from './bots/virtual-loss-over';
import type { FreeBot } from './types';

/** Bots available to load into Bot Builder. */
export const FREE_BOTS: FreeBot[] = [
    {
        id: 'third-tick-anchor-differs',
        title: 'Third Tick Anchor Differs',
        description: 'Tracks every digit as an anchor, records its third following tick, then trades Differs for 3 ticks on its next appearance.',
        tags: ['Demo & Real', 'Digit Differs', '3 Ticks'],
        xml: THIRD_TICK_ANCHOR_DIFFERS_XML,
    },
    {
        id: 'two-high-digits-under-eight',
        title: 'High Digits Under',
        description: 'Scans active Volatility markets and trades one-tick Under after a configurable number of consecutive digits over 7. Set the Under barrier and stake in Bot Builder.',
        tags: ['Demo & Real', 'All Volatilities', 'Digit Under', '1 Tick'],
        xml: TWO_HIGH_DIGITS_UNDER_EIGHT_XML,
    },
    {
        id: 'three-reference-over',
        title: 'Three Reference Over',
        description: 'Trades Over 2 when both recorded third digits are above 2. Configure entry and recovery durations, recovery barrier, estimated payout and session limits.',
        tags: ['Demo & Real', 'Digit Over', 'Configurable', 'Recovery'],
        xml: THREE_REFERENCE_OVER_XML,
    },
    {
        id: 'virtual-loss-over',
        title: 'Virtual Loss Over',
        description: 'Scans active 1-second Volatility markets, simulates independent Over 1 and Over 2 contracts, and trades after configured virtual loss streaks.',
        tags: ['Demo & Real', 'All 1s Volatilities', 'Virtual Testing', 'Configurable'],
        xml: VIRTUAL_LOSS_OVER_XML,
    },
];
