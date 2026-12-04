/** Random Digit Recurrence: deterministic tick processing, independent of transport/UI. */
export const RDRS_STATES = Object.freeze({
    FIRST: 'WAITING_FIRST_OCCURRENCE', OBSERVE_FIRST: 'OBSERVING_STAGE_1',
    SECOND: 'WAITING_SECOND_OCCURRENCE', OBSERVE_SECOND: 'OBSERVING_STAGE_2',
    THIRD: 'WAITING_THIRD_OCCURRENCE', PURCHASING: 'PURCHASING_CONTRACT', ACTIVE: 'CONTRACT_ACTIVE',
});

const freshTracker = reference => ({ reference, state: RDRS_STATES.FIRST, stage1: [], stage2: [],
    comparison: null, barrier: null, signalEpoch: null, contractId: null,
    cycles: 0, trades: 0, wins: 0, losses: 0, net: 0 });

/** Fisher-Yates, invoked once per session. `random` may be injected for reproducible tests. */
export const shuffleReferenceDigits = (random = Math.random) => {
    const digits = Array.from({ length: 10 }, (_, digit) => digit);
    for (let i = digits.length - 1; i > 0; i--) {
        const value = random();
        if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error('Invalid random source');
        const j = Math.floor(value * (i + 1));
        [digits[i], digits[j]] = [digits[j], digits[i]];
    }
    return digits;
};

/**
 * Every tick is processed once in caller-provided order. Live adapters must
 * reconcile uncertain purchases and use broker settlement data.
 */
export const createRdrsEngine = ({ stake, maxContracts = 1, duration = 3, observationTicks = 3, recovery = false, virtual = false, virtualPayout,
    takeProfit = null, stopLoss = null, maxConsecutiveLosses = null, underRecovery = false, recoveryPayoutPercent = 40, random = Math.random,
    onSignal = () => {}, onEvent = () => {}, round = value => value }) => {
    stake = Number(stake);
    maxContracts = Number(maxContracts);
    duration = Number(duration);
    observationTicks = Number(observationTicks);
    recoveryPayoutPercent = Number(recoveryPayoutPercent);
    if (!Number.isInteger(observationTicks) || observationTicks < 1 || observationTicks > 3)
        throw new Error('Observation ticks must be 1, 2, or 3.');
    const recoveryPayoutRate = recoveryPayoutPercent / 100;
    if (recovery && (!Number.isFinite(recoveryPayoutPercent) || recoveryPayoutRate <= 0))
        throw new Error('Recovery payout percentage must be a positive, usable number.');
    if (underRecovery && (!recovery || virtual)) throw new Error('Under recovery requires live loss recovery.');
    if (recovery && maxContracts !== 1)
        throw new Error('Loss recovery requires maximum simultaneous contracts to be 1.');
    if (!Number.isInteger(duration) || duration < 1) throw new Error('Duration must be a positive whole number of ticks.');
    if (!Number.isFinite(stake) || stake <= 0 || !Number.isInteger(maxContracts) || maxContracts < 1 || maxContracts > 10)
        throw new Error('Stake must be positive and maximum simultaneous contracts must be between 1 and 10.');
    // Check the first recovery before placing any contract. A tiny percentage can
    // overflow, while a very large one can round the calculated stake to zero.
    const recoveryStake = loss => round(loss / recoveryPayoutRate);
    if (recovery) {
        const firstRecoveryStake = recoveryStake(stake);
        if (!Number.isFinite(firstRecoveryStake) || firstRecoveryStake <= 0)
            throw new Error('Recovery payout percentage produces an unusable recovery stake for this account.');
    }
    for (const value of [takeProfit, stopLoss]) if (value != null && (!Number.isFinite(Number(value)) || Number(value) <= 0))
        throw new Error('Enabled profit and loss limits must be positive.');
    if (maxConsecutiveLosses != null && (!Number.isInteger(Number(maxConsecutiveLosses)) || Number(maxConsecutiveLosses) < 1))
        throw new Error('Maximum consecutive losses must be a positive integer.');
    if (virtual && (!Number.isFinite(Number(virtualPayout)) || Number(virtualPayout) <= stake))
        throw new Error('Virtual mode requires an actual or explicitly estimated payout greater than stake.');
    const references = shuffleReferenceDigits(random);
    const trackers = references.map(freshTracker);
    const byDigit = new Map(trackers.map(tracker => [tracker.reference, tracker]));
    const history = [];
    const totals = { signals: 0, missed: 0, rejected: 0, trades: 0, wins: 0, losses: 0, stake: 0,
        payout: 0, net: 0, consecutiveWins: 0, consecutiveLosses: 0, maxWins: 0, maxLosses: 0, peak: 0, maxDrawdown: 0 };
    let running = true, paused = false, tickIndex = 0, nextSignal = 0;
    let nextStake = stake, accumulatedLoss = 0, recoveryDigits = [];
    const event = (type, details = {}) => onEvent({ type, ...details });
    const pendingCount = () => trackers.filter(t => t.state === RDRS_STATES.PURCHASING || t.state === RDRS_STATES.ACTIVE).length;
    const reset = tracker => {
        tracker.state = RDRS_STATES.FIRST; tracker.stage1 = []; tracker.stage2 = [];
        tracker.comparison = null; tracker.barrier = null; tracker.signalEpoch = null;
        tracker.contractId = null; tracker.signalId = null; tracker.remaining = null; tracker.tradeStake = null; tracker.contractType = null;
    };
    const confirm = (reference, signalId, contractId, buyPrice) => {
        const tracker = byDigit.get(reference);
        if (!tracker || tracker.state !== RDRS_STATES.PURCHASING || tracker.signalId !== signalId || contractId == null || contractId === '') return false;
        const actualStake = buyPrice == null ? tracker.tradeStake : Number(buyPrice);
        if (!Number.isFinite(actualStake) || actualStake <= 0) return false;
        if (trackers.some(t => t !== tracker && t.contractId != null && String(t.contractId) === String(contractId))) return false;
        tracker.state = RDRS_STATES.ACTIVE; tracker.contractId = contractId; tracker.tradeStake = actualStake;
        tracker.trades++; totals.trades++; totals.stake = round(totals.stake + tracker.tradeStake);
        event('purchase', { reference, signalId, contractId, contractType: tracker.contractType || 'DIGITDIFF', symbol: tracker.contractType === 'DIGITUNDER' ? '1HZ75V' : undefined, barrier: tracker.barrier, stake: tracker.tradeStake, duration, virtual });
        return true;
    };
    const reject = (reference, signalId, reason) => {
        const tracker = byDigit.get(reference);
        if (!tracker || tracker.state !== RDRS_STATES.PURCHASING || tracker.signalId !== signalId) return false;
        totals.rejected++; event('rejected', { reference, signalId, reason }); reset(tracker); return true;
    };
    const settle = (contractId, result) => {
        const tracker = trackers.find(t => t.state === RDRS_STATES.ACTIVE && String(t.contractId) === String(contractId));
        const payout = Number(result?.payout), profit = Number(result?.profit);
        if (!tracker || !['won', 'lost'].includes(result?.status) || result.payout == null || result.payout === '' || result.profit == null || result.profit === '' ||
            !Number.isFinite(payout) || payout < 0 || !Number.isFinite(profit) ||
            (result.status === 'won' && profit < 0) || (result.status === 'lost' && profit >= 0)) return false;
        const won = result.status === 'won';
        const record = { reference: tracker.reference, stage1: [...tracker.stage1], stage2: [...tracker.stage2],
            comparison: tracker.comparison, contractType: tracker.contractType || 'DIGITDIFF', symbol: tracker.contractType === 'DIGITUNDER' ? '1HZ75V' : undefined, barrier: tracker.barrier, signalEpoch: tracker.signalEpoch,
            contractId, stake: tracker.tradeStake, duration, payout, profit, status: result.status, expiryDigit: result.expiryDigit ?? null, virtual };
        history.push(record); tracker.cycles++; tracker.net = round(tracker.net + profit);
        if (won) { tracker.wins++; totals.wins++; totals.consecutiveWins++; totals.consecutiveLosses = 0; }
        else { tracker.losses++; totals.losses++; totals.consecutiveLosses++; totals.consecutiveWins = 0; }
        totals.payout = round(totals.payout + payout); totals.net = round(totals.net + profit);
        if (recovery) {
            if (underRecovery) {
                const wasRecovering = accumulatedLoss > 0;
                accumulatedLoss = Math.max(0, round(accumulatedLoss - profit));
                nextStake = accumulatedLoss > 0 ? recoveryStake(accumulatedLoss) : stake;
                recoveryDigits = [];
                if (wasRecovering || accumulatedLoss > 0)
                    for (const other of trackers) if (other !== tracker && other.state !== RDRS_STATES.ACTIVE && other.state !== RDRS_STATES.PURCHASING) reset(other);
            } else if (won) { accumulatedLoss = 0; nextStake = stake; }
            else { accumulatedLoss = round(accumulatedLoss - profit); nextStake = recoveryStake(accumulatedLoss); }
        }
        totals.maxWins = Math.max(totals.maxWins, totals.consecutiveWins);
        totals.maxLosses = Math.max(totals.maxLosses, totals.consecutiveLosses);
        totals.peak = Math.max(totals.peak, totals.net);
        totals.maxDrawdown = Math.max(totals.maxDrawdown, round(totals.peak - totals.net));
        reset(tracker);
        event('settlement', { ...record, nextStake, accumulatedLoss, recoveryPayoutPercent: recovery ? recoveryPayoutPercent : undefined });
        if (takeProfit != null && totals.net >= Number(takeProfit)) stop('Take profit reached');
        else if (stopLoss != null && totals.net <= -Number(stopLoss)) stop('Stop loss reached');
        else if (maxConsecutiveLosses != null && totals.consecutiveLosses >= Number(maxConsecutiveLosses)) stop('Maximum consecutive losses reached');
        else if (!Number.isFinite(nextStake) || nextStake <= 0) stop('Invalid calculated recovery stake');
        return true;
    };
    const stop = reason => { if (running) { running = false; event('stop', { reason: reason || 'Stopped by user' }); } };
    const tick = (digit, epoch = null) => {
        if (!Number.isInteger(digit) || digit < 0 || digit > 9) throw new Error('Invalid tick digit');
        tickIndex++;
        // Virtual results use the configured expiry tick, not an intermediate digit.
        const completed = new Set();
        if (virtual) for (const tracker of trackers) {
            if (tracker.state !== RDRS_STATES.ACTIVE) continue;
            tracker.remaining--;
            if (tracker.remaining === 0) {
                completed.add(tracker.reference);
                const won = digit !== tracker.barrier;
                const virtualStake = tracker.tradeStake;
                const payout = round(Number(virtualPayout) * virtualStake / stake);
                settle(tracker.contractId, { status: won ? 'won' : 'lost', payout: won ? payout : 0,
                    profit: won ? round(payout - virtualStake) : -virtualStake, expiryDigit: digit });
            }
        }
        if (!running || (underRecovery && accumulatedLoss > 0)) return;
        for (const tracker of trackers) {
            if (!running || completed.has(tracker.reference)) continue;
            switch (tracker.state) {
                case RDRS_STATES.FIRST:
                    if (digit === tracker.reference) { tracker.stage1 = []; tracker.state = RDRS_STATES.OBSERVE_FIRST; event('first_occurrence', { reference: tracker.reference, epoch }); }
                    break;
                case RDRS_STATES.OBSERVE_FIRST:
                    tracker.stage1.push(digit);
                    if (tracker.stage1.length === observationTicks) { tracker.state = RDRS_STATES.SECOND; event('stage1', { reference: tracker.reference, digits: [...tracker.stage1] }); }
                    break;
                case RDRS_STATES.SECOND:
                    if (digit === tracker.reference) { tracker.stage2 = []; tracker.state = RDRS_STATES.OBSERVE_SECOND; event('second_occurrence', { reference: tracker.reference, epoch }); }
                    break;
                case RDRS_STATES.OBSERVE_SECOND:
                    tracker.stage2.push(digit);
                    if (tracker.stage2.length === 1) { tracker.comparison = digit === tracker.stage1[0] ? 'MATCH' : 'DIFFERENT'; event('comparison', { reference: tracker.reference, result: tracker.comparison, stage1: tracker.stage1[0], stage2: digit }); }
                    if (tracker.stage2.length === observationTicks) { tracker.barrier = digit; tracker.state = RDRS_STATES.THIRD; event('stage2', { reference: tracker.reference, digits: [...tracker.stage2], barrier: digit }); }
                    break;
                case RDRS_STATES.THIRD:
                    if (digit !== tracker.reference) break;
                    totals.signals++;
                    if (paused || pendingCount() >= maxContracts) {
                        totals.missed++; event('missed', { reference: tracker.reference, epoch, reason: paused ? 'Paused' : 'Contract limit reached' });
                        reset(tracker); break;
                    }
                    tracker.state = RDRS_STATES.PURCHASING; tracker.signalEpoch = epoch; tracker.signalId = ++nextSignal;
                    tracker.tradeStake = nextStake; tracker.contractType = 'DIGITDIFF';
                    const signal = { reference: tracker.reference, signalId: tracker.signalId, epoch, tickIndex,
                        barrier: tracker.barrier, stake: tracker.tradeStake, duration, stage1: [...tracker.stage1], stage2: [...tracker.stage2], comparison: tracker.comparison };
                    if (virtual) {
                        event('signal', signal);
                        const id = `virtual-${tracker.signalId}`;
                        confirm(tracker.reference, tracker.signalId, id); tracker.remaining = duration;
                    } else {
                        try { onSignal(signal); } catch (_error) {
                            // The adapter must reconcile the reserved purchase before retrying.
                            stop('Purchase outcome uncertain');
                        }
                        event('signal', signal);
                    }
                    break;
                default: break;
            }
        }
    };
    // Called only for ordered, fresh Volatility 75 (1s) ticks. Start a new pair
    // after each settlement or interrupted feed, so stale observations cannot buy.
    const recoveryTick = (digit, epoch = null) => {
        if (!Number.isInteger(digit) || digit < 0 || digit > 9) throw new Error('Invalid tick digit');
        if (!underRecovery || !running || paused || accumulatedLoss <= 0 || pendingCount()) return;
        recoveryDigits.push(digit);
        if (recoveryDigits.length > 2) recoveryDigits.shift();
        if (recoveryDigits.length < 2 || recoveryDigits.some(value => value >= 5)) return;
        const tracker = trackers[0];
        reset(tracker);
        tracker.state = RDRS_STATES.PURCHASING; tracker.signalEpoch = epoch; tracker.signalId = ++nextSignal;
        tracker.tradeStake = nextStake; tracker.barrier = 7; tracker.contractType = 'DIGITUNDER';
        const signal = { reference: tracker.reference, signalId: tracker.signalId, epoch, tickIndex,
            contractType: 'DIGITUNDER', symbol: '1HZ75V', barrier: 7, stake: nextStake, duration, digits: [...recoveryDigits] };
        recoveryDigits = []; totals.signals++;
        try { onSignal(signal); } catch (_error) { stop('Purchase outcome uncertain'); }
        event('signal', signal);
    };
    const resetIncomplete = () => {
        recoveryDigits = [];
        for (const tracker of trackers) if (tracker.state !== RDRS_STATES.ACTIVE && tracker.state !== RDRS_STATES.PURCHASING) reset(tracker);
        event('observation_reset', { reason: 'Tick continuity interrupted' });
    };
    return { references, trackers, totals, history, tick, recoveryTick, confirm, reject, settle, resetIncomplete, stop,
        pause: () => { paused = true; }, resume: () => { if (running) paused = false; },
        isRunning: () => running, isPaused: () => paused, pendingCount,
        getNextStake: () => nextStake, getAccumulatedLoss: () => accumulatedLoss };
};
