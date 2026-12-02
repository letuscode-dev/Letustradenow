export const PURCHASE_SUBSTITUTE_BLOCK_TYPES = [
    'purchase',
    'override_contract_type_purchase',
    'apollo_purchase',
    'apollo_purchase2',
    'rise_fall_hedge_purchase',
    'over_under_switch_purchase',
    'mirror_bot_run',
    'random_digit_recurrence_run',
    'even_odd_multiple_run',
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

