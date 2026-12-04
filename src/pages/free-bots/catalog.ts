import { RANDOM_DIGIT_RECURRENCE_XML } from './bots/random-digit-recurrence';
import { EVEN_ODD_MULTIPLE_XML } from './bots/even-odd-multiple';
import { LEAST_DIGIT_DECREASE_XML } from './bots/least-digit-decrease';
import { ALTERNATING_OVER_UNDER_XML } from './bots/alternating-over-under';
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
    {
        id: 'least-digit-decrease-v1',
        title: 'Least Digit Decrease Differs',
        description: 'Trades the least-frequent digit when the latest digit is not least frequent, and switches markets after each trade.',
        tags: ['Digit Differs', 'Multi-Market', '1,000 Ticks', 'Recovery', 'Take Profit'],
        xml: LEAST_DIGIT_DECREASE_XML,
    },
    {
        id: 'even-odd-multiple-2026',
        title: 'Even Odd Multiple 2026',
        description: 'Scans the available Volatility markets from the supplied bot and trades the opposite parity on the strongest qualifying market, with configurable risk limits.',
        tags: ['Even/Odd', 'Multi-Market', 'Martingale', 'Take Profit', 'Stop Loss'],
        xml: EVEN_ODD_MULTIPLE_XML,
    },
    {
        id: 'random-digit-recurrence-virtual',
        title: 'Random Digit Recurrence',
        description: 'Tracks all digits on the selected market and trades Differs on their second occurrence, with Under 7 recovery after two even digits on Volatility 75 (1s).',
        tags: ['Digit Differs', 'Under 7 Recovery', 'Configurable Duration'],
        xml: RANDOM_DIGIT_RECURRENCE_XML,
    },
    {
        id: 'alternating-over-under-v1',
        title: 'Alternating Over/Under',
        description: 'Starts with Over and alternates with Under after each settled trade. Configure both predictions, optional Martingale, take profit and stop loss.',
        tags: ['Over/Under', 'Alternating', 'Martingale', 'Take Profit', 'Stop Loss'],
        xml: ALTERNATING_OVER_UNDER_XML,
    },
];
