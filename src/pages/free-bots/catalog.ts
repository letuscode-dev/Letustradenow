import { SWIFT_ODD_OVER_UNDER_XML } from './bots/swift-odd-over-under';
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
];
