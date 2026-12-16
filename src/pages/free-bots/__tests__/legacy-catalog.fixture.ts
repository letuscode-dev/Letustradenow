import { ANCHOR_TRANSITION_MATRIX_XML } from '../bots/anchor-transition-matrix';
import { ANCHOR_TRANSITION_MATRIX_LEAST_XML } from '../bots/anchor-transition-matrix-least';
import { ANCHOR_TRANSITION_MATRIX_OVER2_XML } from '../bots/anchor-transition-matrix-over2';
import { FREQUENCY_GROUP_DIFFERS_XML } from '../bots/frequency-group-differs';
import { SUDDEN_SURGE_DIFFERS_XML } from '../bots/sudden-surge-differs';
import { SIX_CONTRACT_LOOP_XML } from '../bots/six-contract-loop';
import { DIGIT_FREQUENCY_RISE_OVER_XML } from '../bots/digit-frequency-rise-over';
import { TICK_EXHAUSTION_RESET_XML } from '../bots/tick-exhaustion-reset';
import { ADAPTIVE_RESET_PROBABILITY_XML } from '../bots/adaptive-reset-probability';
import { DOMINANT_DIGIT_MOMENTUM_XML } from '../bots/dominant-digit-momentum';
import { DUAL_DIGIT_MOMENTUM_XML } from '../bots/dual-digit-momentum';
import { UNCHANGED_PERCENTAGE_DIFFERS_XML } from '../bots/unchanged-percentage-differs';
import { ADAPTIVE_CONDITIONAL_DIGIT_AVOIDANCE_XML } from '../bots/adaptive-conditional-digit-avoidance';
import { ADAPTIVE_STREAK_HEDGE_XML } from '../bots/adaptive-streak-hedge';
import { ODD_DIGIT_OVER_XML } from '../bots/odd-digit-over';
import type { FreeBot } from '../types';

/** Bots currently published in the Free Bots tab. */
export const FREE_BOTS: FreeBot[] = [{
    id: 'odd-digit-over-2',
    title: 'Digit Over 2 Odd Digit Trigger',
    description: 'Buys Digit Over 2 on each eligible odd live digit, with configurable stake, duration and risk limits.',
    tags: ['Digit Over 2', 'Odd digit trigger', 'One active contract'],
    xml: ODD_DIGIT_OVER_XML,
}, {
    id: 'adaptive-streak-reversal-continuation-hedge',
    title: 'Adaptive Streak Reversal and Continuation Hedge Bot',
    description: 'Immediately buys a paired one-tick Under 4 / Over 5 hedge after a lower- or upper-zone streak. Choose Reversal, Continuation, or Automatic; Automatic learns only from completed actual paired hedges.',
    tags: ['Under 4 + Over 5 hedge', 'Actual-trade strategy selection', 'One-tick paired execution'],
    xml: ADAPTIVE_STREAK_HEDGE_XML,
}, {
    id: 'adaptive-conditional-digit-avoidance',
    title: 'Adaptive Conditional Digit Avoidance',
    description: 'Trades Digit Differs against a least frequent successor when its historical conditional probability and a fresh proposal meet the configured thresholds. For durations above one tick the estimate is based on the next tick.',
    tags: ['Digit Differs', 'Conditional transitions', 'Proposal-based threshold'],
    xml: ADAPTIVE_CONDITIONAL_DIGIT_AVOIDANCE_XML,
}, {
    id: 'unchanged-percentage-differs',
    title: 'Unchanged Percentage — Digit Differs',
    description: 'Trades Digit Differs against the incoming digit when its exact occurrence count is unchanged after the rolling window updates. The barrier is selected automatically.',
    tags: ['Digit Differs', 'Rolling digit frequency', 'Configurable risk controls'],
    xml: UNCHANGED_PERCENTAGE_DIFFERS_XML,
}, {
    id: 'dual-digit-momentum',
    title: 'Dual Digit Momentum — Over 2 & Under 7',
    description: 'Choose both sides, Over 2 only or Under 7 only. After two different digits increase on consecutive ticks, the second digit triggers Over 2 for 6–9 or Under 7 for 0–3.',
    tags: ['Digit Over & Under', 'Single rolling window', 'Configurable risk controls'],
    xml: DUAL_DIGIT_MOMENTUM_XML,
}, {
    id: 'dominant-digit-momentum',
    title: 'Dominant Digit Anchor Momentum — Over 2',
    description: 'Trades Over 2 when a positive-momentum trigger digit appears and the short-term Over 2 frequency meets the configured threshold.',
    tags: ['Digit Over 2', 'Rolling frequency momentum', 'Configurable risk controls'],
    xml: DOMINANT_DIGIT_MOMENTUM_XML,
}, {
    id: 'adaptive-reset-probability',
    title: 'Adaptive Reset Probability Matrix',
    description: 'Compares simulated historical Reset outcomes with current proposal payouts. Historical processing time is approximated at the signal tick; entry uses the next tick.',
    tags: ['Reset Call/Put', 'Simulated probabilities', 'Current proposals'],
    xml: ADAPTIVE_RESET_PROBABILITY_XML,
}, {
    id: 'tick-exhaustion-reset',
    title: 'Tick Exhaustion Reset',
    description: 'Buys Reset Call after consecutive falling prices or Reset Put after consecutive rising prices. Configure market, movements, duration, stake, martingale and profit/loss limits; both contracts must be available.',
    tags: ['Reset Call/Put', 'Price movements', 'Configurable risk controls'],
    xml: TICK_EXHAUSTION_RESET_XML,
}, {
    id: 'digit-frequency-rise-over',
    title: 'Digit Frequency Rise Over 2',
    description: 'Trades Digit Over 2 when the previous digit occurs less frequently than the current digit in the rolling tick window. After a loss, trades Over 3 on the same signal until a win, with recovery stake calculated from the configured net payout percentage.',
    tags: ['Digit Over 2', 'Configurable tick window', 'Payout-based recovery'],
    xml: DIGIT_FREQUENCY_RISE_OVER_XML,
}, {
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
    title: 'Cross-Market Same Digit Differs',
    description: 'Each fresh digit on Market A triggers a Digit Differs trade on Market B against that same digit. Select Market A in the bot block and Market B in Trade parameters.',
    tags: ['Digit Differs', 'Two configurable markets', 'Configurable duration'],
    xml: FREQUENCY_GROUP_DIFFERS_XML,
}, {
    id: 'sudden-surge-differs',
    title: 'Sudden Surge Differs',
    description: 'Trades Digit Differs on a digit absent from the older window that suddenly appears frequently in the newer window. Configure the market, window size, occurrence threshold, duration, stake and risk controls.',
    tags: ['Digit Differs', 'Configurable windows', 'Configurable duration'],
    xml: SUDDEN_SURGE_DIFFERS_XML,
}, {
    id: 'six-contract-loop',
    title: 'Six-Contract Loop — Even/Odd Recovery',
    description: 'Trades six Digit Differs, Under and Over contracts in order. After a loss, waits for a configurable streak of the selected recovery parity and trades that parity; a recovery win restarts the loop.',
    tags: ['Six-contract loop', 'Even/Odd recovery', 'Configurable risk controls'],
    xml: SIX_CONTRACT_LOOP_XML,
}];
