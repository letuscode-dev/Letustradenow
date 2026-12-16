export const PURCHASE_SUBSTITUTE_BLOCK_TYPES = [
    'purchase',
    'odd_even_single_purchase',
    'matching_over_under_purchase',
    'override_contract_type_purchase',
    'apollo_purchase',
    'apollo_purchase2',
    'rise_fall_hedge_purchase',
    'third_tick_anchor_differs_run',
    'anchor_transition_matrix_run',
    'anchor_transition_matrix_least_run',
    'anchor_transition_matrix_over2_run',
    'sudden_surge_differs_run',
    'digit_frequency_rise_over_run',
    'odd_digit_over_run',
    'tick_exhaustion_reset_run',
    'adaptive_reset_probability_run',
    'dominant_digit_momentum_run',
    'dual_digit_momentum_run',
    'unchanged_percentage_differs_run',
    'adaptive_conditional_digit_avoidance_run',
    'adaptive_streak_hedge_run',
    'six_contract_loop_run',
    'frequency_group_differs_run',
    'three_reference_over_run',
    'virtual_loss_over_run',
    'last_two_high_under_eight_run',
    'last_tick_digit_differ_purchase',
    'first_decimal_digit_differ_purchase',
];

export const isPurchaseSubstituteBlock = block => PURCHASE_SUBSTITUTE_BLOCK_TYPES.includes(block?.type);

export const isInPurchaseConditions = block => {
    if (block?.type === 'before_purchase' || block?.isDescendantOf?.('before_purchase')) {
        return true;
    }

    let parent_block = block?.getParent?.();
    while (parent_block) {
        if (parent_block.type === 'before_purchase') {
            return true;
        }
        parent_block = parent_block.getParent?.();
    }

    return false;
};

