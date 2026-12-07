import { ANCHOR_PAIR_HYBRID_XML } from './bots/anchor-pair-hybrid';
import { BOUNDARY_BOUNCE_XML } from './bots/boundary-bounce';
import { DIGIT_RECURRENCE_COUNTDOWN_XML } from './bots/digit-recurrence-countdown';
import { EVEN_ODD_RECOVERY_XML } from './bots/even-odd-recovery';
import { OVER_PROBABILITY_RECOVERY_XML } from './bots/over-probability-recovery';
import { RANDOM_DIFFERS_PARITY_XML } from './bots/random-differs-parity';
import { SWIFT_ODD_OVER_UNDER_XML } from './bots/swift-odd-over-under';
import { THIRD_TICK_ANCHOR_DIFFERS_XML } from './bots/third-tick-anchor-differs';
import { THREE_REFERENCE_OVER_XML } from './bots/three-reference-over';
import { TWO_HIGH_DIGITS_UNDER_EIGHT_XML } from './bots/two-high-digits-under-eight';
import type { FreeBot } from './types';

/** Bots available to load into Bot Builder. */
export const FREE_BOTS: FreeBot[] = [
    {
        id: 'swift-odd-over-under',
        title: 'Swift Odd Over/Under',
        description: 'Trades one-tick Over or Under when the latest digit is odd, with configurable prediction and payout-based recovery.',
        tags: ['Over/Under', 'Odd Digit', '1 Tick', 'Recovery'],
        xml: SWIFT_ODD_OVER_UNDER_XML,
    },
    {
        id: 'random-differs-parity-recovery',
        title: 'Random Differs Parity Recovery',
        description: 'Trades random Digit Differs on your selected market and recovers losses using matching parity on Volatility 10 Index.',
        tags: ['Digit Differs', 'Even/Odd Recovery', '1 Tick'],
        xml: RANDOM_DIFFERS_PARITY_XML,
    },
    {
        id: 'even-odd-recovery',
        title: 'Even/Odd Recovery',
        description: 'Trades Odd after an even digit and Even after an odd digit on your selected market, including during recovery.',
        tags: ['Even/Odd', '1 Tick', 'Recovery'],
        xml: EVEN_ODD_RECOVERY_XML,
    },
    {
        id: 'digit-recurrence-countdown',
        title: 'Digit Recurrence Countdown',
        description: 'Trades one-tick Differs at digit countdowns, then uses configurable Over/Under recovery after a loss.',
        tags: ['Digit Differs', 'Countdown', 'Recovery'],
        xml: DIGIT_RECURRENCE_COUNTDOWN_XML,
    },
    {
        id: 'anchor-pair-hybrid-demo',
        title: 'Anchor Pair Hybrid (Demo)',
        description: 'Scans all active Volatility markets offering Even/Odd and checks every digit as an anchor. The selected market does not limit the scan.',
        tags: ['Demo Only', 'Even/Odd', '1 Tick'],
        xml: ANCHOR_PAIR_HYBRID_XML,
    },
    {
        id: 'boundary-bounce',
        title: 'Boundary Bounce',
        description: 'Trades one-tick Over 2 or Under 7 when three digits match the boundary pattern, with a fixed stake.',
        tags: ['Demo & Real', 'Over/Under', '1 Tick'],
        xml: BOUNDARY_BOUNCE_XML,
    },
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
        id: 'over-probability-recovery',
        title: 'Over Probability Recovery',
        description: 'Trades a configurable Over barrier at the entry threshold; after a loss, waits for the recovery barrier and threshold. Configure stake, duration, payout and limits.',
        tags: ['Demo & Real', 'Digit Over', 'Configurable'],
        xml: OVER_PROBABILITY_RECOVERY_XML,
    },
    {
        id: 'three-reference-over',
        title: 'Three Reference Over',
        description: 'Trades Over 2 when both recorded third digits are above 2. After a loss, waits for both to be above 3 and trades Over 3 with payout-based recovery.',
        tags: ['Demo & Real', 'Digit Over', '3 Ticks', 'Recovery'],
        xml: THREE_REFERENCE_OVER_XML,
    },
];
