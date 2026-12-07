export const PURCHASE_SUBSTITUTE_BLOCK_TYPES = [
    'purchase',
    'override_contract_type_purchase',
    'apollo_purchase',
    'apollo_purchase2',
    'rise_fall_hedge_purchase',
    'swift_odd_over_under_run',
    'random_differs_parity_run',
    'even_odd_recovery_run',
    'digit_recurrence_countdown_run',
    'anchor_pair_hybrid_run',
    'boundary_bounce_run',
    'third_tick_anchor_differs_run',
    'three_reference_over_run',
    'last_two_high_under_eight_run',
    'over_probability_recovery_run',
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

