/**
 * Orders a market's tick stream and fills observed epoch gaps before evaluating
 * later ticks. History is analysis-only because those contracts are stale.
 */
export const createMirrorStream = ({ runtime, history, journal, tickInterval = 1, rejectSameEpoch = false }) => {
    let lastEpoch = null;
    let lastQuote = null;
    let recovering = false;
    let failed = false;
    let paused = false;
    let generation = 0;
    const queue = [];
    let queueHead = 0;
    const hasQueuedTicks = () => queueHead < queue.length;
    const compactQueue = () => {
        if (!hasQueuedTicks()) {
            queue.length = 0;
            queueHead = 0;
        } else if (queueHead >= 1024 && queueHead * 2 >= queue.length) {
            queue.splice(0, queueHead);
            queueHead = 0;
        }
    };
    let waiters = [];
    let failureReason = '';

    const rejectWaiters = reason => {
        const pending = waiters;
        waiters = [];
        pending.forEach(({ reject }) => reject(new Error(reason)));
    };

    const resolveWaiters = () => {
        if (!waiters.length || paused || recovering || failed || hasQueuedTicks()) return;
        const pending = waiters;
        waiters = [];
        pending.forEach(({ resolve }) => resolve());
    };

    const fail = reason => {
        if (failed) return;
        failed = true;
        failureReason = reason;
        rejectWaiters(reason);
        runtime.resetWindow();
        journal({ type: 'stream_error', reason });
        runtime.stop(reason);
    };

    const valid = tick => Number.isInteger(tick?.epoch) && Number.isInteger(tick?.digit) && tick.digit >= 0 && tick.digit <= 9;
    const process = (tick, live) => {
        lastEpoch = tick.epoch;
        lastQuote = tick.quote === undefined || tick.quote === null ? null : Number(tick.quote);
        if (runtime.captureQuote) runtime.tick(tick.digit, tick.epoch, live, tick.receivedAt, tick.pipSize, tick.quote);
        else if (tick.pipSize != null) runtime.tick(tick.digit, tick.epoch, live, tick.receivedAt, tick.pipSize);
        else if (tick.receivedAt == null) runtime.tick(tick.digit, tick.epoch, live);
        else runtime.tick(tick.digit, tick.epoch, live, tick.receivedAt);
    };

    const drain = () => {
        if (recovering || failed || paused) return;
        while (hasQueuedTicks()) {
            if (recovering || failed || paused) return;
            const tick = queue[queueHead++];
            if (!valid(tick)) return fail('Invalid tick; continuity cannot be verified');
            if (tick.snapshot && tick.epoch === lastEpoch && lastQuote !== null && Number(tick.quote) === lastQuote) {
                journal({ type: 'replayed_subscription_snapshot', epoch: tick.epoch });
                continue;
            }
            if (lastEpoch !== null && (tick.epoch < lastEpoch || ((tickInterval !== null || rejectSameEpoch) && tick.epoch === lastEpoch))) return fail('Duplicate or out-of-order tick');
            if (tickInterval !== null && lastEpoch !== null && (tick.epoch - lastEpoch) % tickInterval !== 0) return fail('Unexpected tick interval; continuity cannot be verified');
            if (tickInterval !== null && lastEpoch !== null && tick.epoch > lastEpoch + tickInterval) {
                // Preserve the first live tick's arrival time so detectors can
                // reset for the gap without discarding that tick after recovery.
                runtime.clearPendingTick?.(undefined, tick.receivedAt);
                const start = lastEpoch + tickInterval;
                const end = tick.epoch - tickInterval;
                const recoveryGeneration = generation;
                recovering = true;
                queueHead -= 1;
                compactQueue();
                journal({ type: 'tick_gap', start, end });
                const recoveryTimer = setTimeout(() => {
                    if (recoveryGeneration === generation && !failed) fail('Tick history recovery timed out');
                }, 5000);
                Promise.resolve().then(() => history(start, end)).then(ticks => {
                    if (recoveryGeneration !== generation || failed) return;
                    if (!Array.isArray(ticks) || ticks.length !== (end - start) / tickInterval + 1 ||
                        !ticks.every((item, index) => valid(item) && item.epoch === start + index * tickInterval)) {
                        throw new Error('Tick history did not fully restore the missing sequence');
                    }
                    ticks.forEach(item => process(item, false));
                    recovering = false;
                    drain();
                }).catch(error => {
                    if (recoveryGeneration === generation && !failed) fail(error?.message || 'Unable to recover tick history');
                }).finally(() => clearTimeout(recoveryTimer));
                return;
            }
            // During gap recovery later ticks may already be buffered. Analyze
            // each in order, but only the latest can still be an immediate entry.
            const live = !runtime.staleBufferedAnalysisOnly || (!hasQueuedTicks() &&
                !(tick.receivedAt != null && Date.now() - tick.receivedAt >= (tickInterval ?? 1) * 1000));
            process(tick, live);
        }
        compactQueue();
        resolveWaiters();
    };

    return {
        seed: (ticks, expected = 2, consecutive = true) => {
            if (lastEpoch !== null || hasQueuedTicks() || recovering || failed || !Array.isArray(ticks) ||
                !Number.isInteger(expected) || expected < 1 || ticks.length !== expected ||
                !ticks.every((tick, index) => valid(tick) && (index === 0 || (consecutive ? tick.epoch === ticks[index - 1].epoch + tickInterval : tick.epoch > ticks[index - 1].epoch)))) return false;
            ticks.forEach(tick => process(tick, false));
            return true;
        },
        ingest: tick => { if (!failed) { queue.push(tick); drain(); } },
        ingestBatch: ticks => { if (!failed) { queue.push(...ticks); drain(); } },
        disconnect: () => {
            generation += 1;
            paused = true;
            recovering = false;
            rejectWaiters('Connection interrupted while restoring tick history');
            journal({ type: 'stream_disconnected', lastEpoch });
        },
        resume: () => { if (!failed) { paused = false; drain(); } },
        whenReady: () => {
            if (failed) return Promise.reject(new Error(failureReason));
            if (!paused && !recovering && !hasQueuedTicks()) return Promise.resolve();
            return new Promise((resolve, reject) => { waiters.push({ resolve, reject }); });
        },
        cancelWaiters: () => rejectWaiters('Tick stream stopped'),
        fail,
        isRecovering: () => recovering,
    };
};
