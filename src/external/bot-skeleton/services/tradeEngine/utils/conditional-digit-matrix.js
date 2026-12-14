/** A window of N ticks contains exactly N - 1 adjacent transitions. */
export const createConditionalDigitMatrix = size => {
    if (!Number.isInteger(size) || size < 2 || size > 1000) throw new Error('Historical window must contain 2 to 1000 ticks.');
    const digits = [], matrix = Array.from({ length: 10 }, () => Array(10).fill(0)), totals = Array(10).fill(0);
    let head = 0, sequence = 0;
    const push = digit => {
        if (!Number.isInteger(digit) || digit < 0 || digit > 9) throw new Error('Invalid tick digit.');
        const count = digits.length;
        if (count) {
            const previous = digits[(head + count - 1) % size];
            matrix[previous][digit]++; totals[previous]++;
        }
        if (count === size) {
            const oldest = digits[head], next = digits[(head + 1) % size];
            matrix[oldest][next]--; totals[oldest]--;
            digits[head] = digit; head = (head + 1) % size;
        } else digits.push(digit);
        sequence++;
    };
    const least = anchor => {
        const total = totals[anchor];
        if (!total) return { total: 0, minimum: null, successors: [], probability: null };
        const row = matrix[anchor], minimum = Math.min(...row), successors = [];
        for (let digit = 0; digit < 10; digit++) if (row[digit] === minimum) successors.push(digit);
        return { total, minimum, successors, probability: (total - minimum) / total };
    };
    return { push, least, matrix, totals, digits, get head() { return head; }, get sequence() { return sequence; },
        get ready() { return digits.length === size; } };
};
