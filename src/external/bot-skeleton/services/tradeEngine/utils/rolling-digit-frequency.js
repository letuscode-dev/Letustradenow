/** A complete window is compared with the immediately preceding complete window. */
export const createRollingDigitFrequency = size => {
    if (!Number.isInteger(size) || size < 1 || size > 1000) throw new Error('Historical window must be an integer from 1 to 1000 ticks.');
    const digits = [], counts = Array(10).fill(0);
    let head = 0, added = null, removed = null, hasComparison = false;
    const pushFast = digit => {
        if (!Number.isInteger(digit) || digit < 0 || digit > 9) throw new Error('Invalid tick digit.');
        hasComparison = digits.length === size;
        removed = hasComparison ? digits[head] : null;
        added = digit;
        if (hasComparison) {
            if (removed !== digit) { counts[removed]--; counts[digit]++; }
            digits[head] = digit;
            head = (head + 1) % size;
        } else { digits.push(digit); counts[digit]++; }
        return removed;
    };
    const push = digit => {
        pushFast(digit);
        return { ready: digits.length === size, hasComparison, added, removed };
    };
    const delta = digit => hasComparison ? Number(digit === added) - Number(digit === removed) : null;
    return { push, pushFast, delta, digits, counts, get head() { return head; }, get ready() { return digits.length === size; },
        get hasComparison() { return hasComparison; } };
};
