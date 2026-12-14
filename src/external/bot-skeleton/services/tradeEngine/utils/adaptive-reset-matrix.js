/**
 * Reset outcome rules: https://doc-deriv.readme.io/docs/reset-callput
 * Entry and timed expiry: https://dsmarttrader.deriv.com/explanation
 * Historical timing is approximate: processing is assumed immediately after the signal tick.
 */
const durationSeconds = { s: 1, m: 60, h: 3600 };
export const RESET_PATTERNS = ['up', 'down', 'alternating'];

export const classifyResetPattern = (prices, length) => {
    if (!Array.isArray(prices) || prices.length < length + 1) return null;
    const tail = prices.slice(-(length + 1));
    let allUp = true, allDown = true, alternating = true, last = 0;
    for (let i = 1; i < tail.length; i++) {
        const direction = Math.sign(tail[i] - tail[i - 1]);
        if (!direction) return null;
        if (direction !== 1) allUp = false;
        if (direction !== -1) allDown = false;
        if (last && direction === last) alternating = false;
        last = direction;
    }
    return allUp ? 'up' : allDown ? 'down' : alternating ? 'alternating' : null;
};

export const simulateResetOutcome = (entry, midpoint, expiry) => {
    if (![entry, midpoint, expiry].every(Number.isFinite)) throw new Error('Reset simulation requires complete prices.');
    return { RESETCALL: expiry > Math.min(entry, midpoint), RESETPUT: expiry < Math.max(entry, midpoint) };
};

/** Stats are stored only after expiry; each observation leaves with its original signal tick. */
export const createAdaptiveResetMatrix = ({ windowSize, patternLength, duration, durationUnit }) => {
    const capacity = Number(windowSize), length = Number(patternLength), period = Number(duration);
    if (!Number.isSafeInteger(capacity) || capacity < 2 || capacity > 100000 ||
        !Number.isSafeInteger(length) || length < 1 || length >= capacity ||
        !Number.isSafeInteger(period) || period < 1 || !['t', 's', 'm', 'h'].includes(durationUnit)) throw new Error('Invalid adaptive Reset matrix settings.');
    const counts = Object.fromEntries(RESET_PATTERNS.map(pattern => [pattern, { total: 0, RESETCALL: 0, RESETPUT: 0 }]));
    const prices = [], pending = [], completed = [];
    let sequence = 0, pendingHead = 0, completedHead = 0, previous = null;
    const advance = tick => {
        const price = Number(tick?.quote), epoch = Number(tick?.epoch);
        if (!Number.isFinite(price) || !Number.isInteger(epoch) || (previous && epoch <= previous.epoch)) throw new Error('Invalid or out-of-order price history.');
        sequence += 1;
        const oldest = Math.max(1, sequence - capacity + 1);
        while (completedHead < completed.length && completed[completedHead].start - length < oldest) {
            const item = completed[completedHead++], row = counts[item.pattern];
            row.total -= 1; row.RESETCALL -= Number(item.result.RESETCALL); row.RESETPUT -= Number(item.result.RESETPUT);
        }
        while (pendingHead < pending.length && pending[pendingHead].start - length < oldest) pendingHead += 1;
        for (let i = pendingHead; i < pending.length; i++) {
            const item = pending[i];
            if (!item.entry) item.entry = { price, sequence, epoch };
            if (durationUnit === 't') {
                if (sequence === item.start + 1 + Math.floor(period / 2)) item.midpoint = price;
                if (sequence < item.start + 1 + period) continue;
            } else {
                const midpoint = item.epoch + period * durationSeconds[durationUnit] / 2;
                const end = item.epoch + period * durationSeconds[durationUnit];
                if (item.midpoint === null && !item.invalid && epoch >= midpoint) {
                    const spot = epoch === midpoint ? { quote: price, epoch } : previous;
                    if (spot && spot.epoch >= item.entry.epoch && spot.epoch <= midpoint) item.midpoint = spot.quote;
                    else item.invalid = true;
                }
                if (epoch < end) continue;
            }
            const end = item.epoch + period * (durationSeconds[durationUnit] || 0);
            const exit = durationUnit === 't' || epoch === end ? price : previous?.quote;
            if (!item.invalid && item.midpoint !== null && Number.isFinite(exit)) {
                const result = simulateResetOutcome(item.entry.price, item.midpoint, exit);
                const row = counts[item.pattern]; row.total += 1;
                row.RESETCALL += Number(result.RESETCALL); row.RESETPUT += Number(result.RESETPUT);
                completed.push({ start: item.start, pattern: item.pattern, result });
            }
            item.finished = true;
        }
        while (pendingHead < pending.length && pending[pendingHead].finished) pendingHead += 1;
        prices.push(price);
        if (prices.length > length + 1) prices.shift();
        const pattern = classifyResetPattern(prices, length);
        if (pattern) pending.push({ start: sequence, epoch, pattern, entry: null, midpoint: null, finished: false });
        if (pendingHead > 1024) { pending.splice(0, pendingHead); pendingHead = 0; }
        if (completedHead > 1024) { completed.splice(0, completedHead); completedHead = 0; }
        previous = { quote: price, epoch };
        return { pattern, sequence };
    };
    const snapshot = pattern => {
        const row = counts[pattern];
        return row ? { observations: row.total, RESETCALL: row.total ? row.RESETCALL / row.total : null,
            RESETPUT: row.total ? row.RESETPUT / row.total : null, callWins: row.RESETCALL, callLosses: row.total - row.RESETCALL,
            putWins: row.RESETPUT, putLosses: row.total - row.RESETPUT } : null;
    };
    return { advance, snapshot, counts, get sequence() { return sequence; } };
};

export const selectAdaptiveResetQuote = ({ stats, quotes, minimumProbability, minimumObservations, margin }) => {
    const evaluated = {};
    for (const type of ['RESETCALL', 'RESETPUT']) {
        const price = Number(quotes[type]?.ask_price), payout = Number(quotes[type]?.payout), probability = stats?.[type];
        if (!quotes[type]?.id || !Number.isFinite(price) || price <= 0 || !Number.isFinite(payout) || payout <= 0) {
            return { selected: null, reason: 'Both current proposals are required' };
        }
        const breakEven = price / payout, expected = Number.isFinite(probability) ? probability * payout - price : null;
        evaluated[type] = { price, payout, probability, breakEven, expected,
            eligible: Number.isFinite(probability) && probability * 100 + 1e-10 >= minimumProbability && (probability - breakEven) * 100 + 1e-10 >= margin && expected > 0 };
    }
    if (!stats || stats.observations < minimumObservations) return { selected: null, evaluated, reason: 'Insufficient completed observations' };
    const call = evaluated.RESETCALL, put = evaluated.RESETPUT;
    const tieTolerance = Number.EPSILON * Math.max(Math.abs(call.expected), Math.abs(put.expected), Number.MIN_VALUE) * 8;
    if (Math.abs(call.expected - put.expected) <= tieTolerance) return { selected: null, evaluated, reason: 'Equal expected returns' };
    const selected = call.eligible && (!put.eligible || call.expected > put.expected) ? 'RESETCALL' : put.eligible ? 'RESETPUT' : null;
    return { selected, evaluated, reason: selected ? 'Positive expected return and thresholds met' : 'No proposal meets the entry thresholds' };
};
