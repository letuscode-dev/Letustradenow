import { createMirrorStream } from './mirror-stream';

/** Extract the displayed last digit without losing trailing zeroes. */
export const mirrorTickDigit = (quote, pipSize) => {
    const n = Number(quote);
    const pip = Number(pipSize);
    if (quote === null || quote === undefined || typeof quote === 'boolean' || (typeof quote === 'string' && !quote.trim()) ||
        pipSize === null || pipSize === undefined || pipSize === '' || !Number.isFinite(n) || n < 0 ||
        !Number.isInteger(pip) || pip < 0 || pip > 20) return null;
    const text = n.toFixed(pip);
    return Number(text[text.length - 1]);
};

/** Attach to a Deriv connection; the caller reattaches after reconnection. */
export const createMirrorDerivStream = ({ runtime, getApi, journal, onDisconnect, getExistingSubscription = () => null, getInitialTicks = () => [], initialHistoryTicks = 0, latestHistory = false, historyPageSize = 0, historyRetryAttempts = 1, abortOnHistoryFailure = false, requireConsecutiveInitialHistory = false, symbol = '1HZ75V', initialCachedTicks = 2, monitorContracts = true, requireFirstTick = false, discardTicksOnDisconnect = false, capturePrecision = false, tickInterval: intervalOverride }) => {
    const tickInterval = intervalOverride === undefined ? (symbol.startsWith('R_') ? 2 : 1) : intervalOverride;
    let subscription = null;
    let tickSubscriptionId = null;
    let connection = null;
    let ownerApi = null;
    let ownsTickSubscription = false;
    let earlyTicks = [];
    let earlyTickTimes = new WeakMap();
    let pipSize = null;
    let reuseFirstTick = false;
    let disconnected = false;
    let responseEcho = null;
    let initialSeedAttempted = false;
    let generation = 0;
    let bootstrapPromise = null;
    let cancelBootstrap = null;
    let bootstrapQueue = [];
    let firstTickReady = Promise.resolve();
    let resolveFirstTick = null;

    const fetchHistory = async (start, end, precision = pipSize) => {
        const count = (end - start) / tickInterval + 1;
        if (!Number.isInteger(count) || count < 1 || count > 1000) throw new Error('Tick gap is too large to recover safely');
        const api = getApi();
        const response = await api.send({ ticks_history: symbol, start, end: String(end), count, style: 'ticks' });
        if (response?.error) throw new Error(response.error.message || 'Tick history request failed');
        const values = response?.history?.prices;
        const times = response?.history?.times;
        if (!Array.isArray(values) || !Array.isArray(times) || values.length !== times.length) throw new Error('Invalid tick history');
        if (response.pip_size != null && Number(response.pip_size) !== Number(precision)) throw new Error('Tick history precision does not match the live stream');
        return values.map((quote, index) => ({ epoch: times[index] == null || times[index] === '' ? null : Number(times[index]),
            quote, digit: mirrorTickDigit(quote, precision) }));
    };
    const stream = createMirrorStream({ runtime, journal, tickInterval, rejectSameEpoch: latestHistory, history: (start, end) => fetchHistory(start, end) });

    const startBootstrap = (tick, precision) => {
        const version = generation;
        bootstrapQueue.push(tick);
        let timer, active = true;
        const attempts = Number.isInteger(historyRetryAttempts) && historyRetryAttempts > 0 ? Math.min(historyRetryAttempts, 3) : 1;
        const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Initial tick history timed out')), historyPageSize ? 30000 : 5000); });
        const cancelled = new Promise(resolve => { cancelBootstrap = () => resolve(null); });
        const fetchInitial = async () => {
            if (!latestHistory) return fetchHistory(tick.epoch - initialHistoryTicks * tickInterval, tick.epoch - tickInterval, precision);
            if (historyPageSize) {
                const pages = [];
                let end = tick.epoch - 1, remaining = initialHistoryTicks;
                const historyApi = getApi();
                while (remaining > 0) {
                    if (!active || version !== generation || getApi() !== historyApi) throw new Error('Historical bootstrap interrupted');
                    const response = await historyApi.send({ ticks_history: symbol, end: String(end), count: Math.min(historyPageSize, remaining), style: 'ticks' });
                    if (!active || version !== generation || getApi() !== historyApi) throw new Error('Historical bootstrap interrupted');
                    if (response?.error) throw new Error(response.error.message || 'Tick history request failed');
                    const prices = response?.history?.prices, times = response?.history?.times;
                    if (!Array.isArray(prices) || !Array.isArray(times) || !prices.length || prices.length !== times.length || prices.length > remaining ||
                        (response.pip_size != null && Number(response.pip_size) !== Number(precision))) throw new Error('Invalid paginated tick history');
                    const page = prices.map((quote, index) => ({ epoch: times[index] == null || times[index] === '' ? null : Number(times[index]), quote, digit: mirrorTickDigit(quote, precision) }));
                    if (!page.every((item, index) => Number.isInteger(item.epoch) && item.epoch <= end && (index === 0 || item.epoch > page[index - 1].epoch))) throw new Error('Ambiguous paginated tick history');
                    pages.unshift(page);
                    remaining -= page.length;
                    end = page[0].epoch - 1;
                }
                return pages.flat();
            }
            const response = await getApi().send({ ticks_history: symbol, end: String(tick.epoch - 1), count: initialHistoryTicks, style: 'ticks' });
            if (response?.error) throw new Error(response.error.message || 'Tick history request failed');
            const prices = response?.history?.prices, times = response?.history?.times;
            if (!Array.isArray(prices) || !Array.isArray(times) || prices.length !== times.length ||
                (response.pip_size != null && Number(response.pip_size) !== Number(precision))) throw new Error('Invalid tick history');
            return prices.map((quote, index) => ({ epoch: times[index] == null || times[index] === '' ? null : Number(times[index]), quote, digit: mirrorTickDigit(quote, precision) }));
        };
        const validate = ticks => Array.isArray(ticks) && ticks.length === initialHistoryTicks &&
            (latestHistory ? ticks[ticks.length - 1]?.epoch < tick.epoch :
                ticks[0]?.epoch === tick.epoch - initialHistoryTicks * tickInterval && ticks[ticks.length - 1]?.epoch === tick.epoch - tickInterval) &&
            ticks.every((item, index) => Number.isInteger(item.epoch) && Number.isInteger(item.digit) && item.digit >= 0 && item.digit <= 9 &&
                (index === 0 || ((!latestHistory || (requireConsecutiveInitialHistory && tickInterval !== null))
                    ? item.epoch === ticks[index - 1].epoch + tickInterval : item.epoch > ticks[index - 1].epoch)));
        bootstrapPromise = Promise.race([
            Promise.resolve().then(async () => {
                for (let attempt = 1; attempt <= attempts; attempt++) {
                    if (!active || version !== generation) throw new Error('Historical bootstrap interrupted');
                    try {
                        const ticks = await fetchInitial();
                        if (!validate(ticks)) throw new Error('Initial tick history is incomplete or out of order');
                        return ticks;
                    } catch (error) {
                        if (!active || version !== generation || attempt === attempts) throw error;
                        journal({ type: 'initial_history_retry', attempt, reason: error?.message || String(error) });
                    }
                }
                throw new Error('Initial tick history is unavailable');
            }),
            timeout, cancelled,
        ]).then(ticks => {
            if (version !== generation || ticks === null) return;
            if (!stream.seed(ticks, initialHistoryTicks, !latestHistory || (requireConsecutiveInitialHistory && tickInterval !== null))) {
                throw new Error('Initial tick history is incomplete or out of order');
            }
            journal({ type: 'initial_history_ready', count: initialHistoryTicks });
        }).catch(error => {
            if (version === generation) {
                if (abortOnHistoryFailure) stream.fail(`Initial history unavailable: ${error?.message || String(error)}`);
                else journal({ type: 'initial_tick_history_unavailable', reason: `${error?.message || String(error)}; collecting live ticks instead` });
            }
        }).finally(() => {
            active = false;
            clearTimeout(timer);
            if (version !== generation) return;
            bootstrapPromise = null;
            cancelBootstrap = null;
            const buffered = bootstrapQueue;
            bootstrapQueue = [];
            stream.ingestBatch(buffered);
        });
    };

    const close = () => {
        generation += 1;
        disconnected = true;
        stream.disconnect();
        if (discardTicksOnDisconnect) {
            subscription?.unsubscribe();
            subscription = null;
        }
        resolveFirstTick?.();
        resolveFirstTick = null;
        if (bootstrapPromise) {
            cancelBootstrap?.();
            cancelBootstrap = null;
            bootstrapPromise = null;
            const buffered = bootstrapQueue;
            bootstrapQueue = [];
            stream.ingestBatch(buffered);
        }
        onDisconnect();
    };

    const sameTick = (left, right) =>
        Boolean(left?.tick && right?.tick &&
            (left.subscription?.id ?? left.tick.id) === (right.subscription?.id ?? right.tick.id) &&
            left.tick.epoch === right.tick.epoch && left.tick.quote === right.tick.quote);

    const receive = (data, snapshot = false, fromResponse = false, batch = null) => {
        if (monitorContracts && data?.msg_type === 'proposal_open_contract') runtime.settle(data.proposal_open_contract);
        if (data?.msg_type !== 'tick') return;
        const id = data.subscription?.id ?? data.tick?.id;
        const tickSymbol = data.tick?.symbol;
        if (tickSymbol && tickSymbol !== symbol && id !== tickSubscriptionId) return;
        if (!tickSubscriptionId) {
            if (reuseFirstTick && id && tickSymbol === symbol) tickSubscriptionId = id;
            else if (!reuseFirstTick) {
                earlyTickTimes.set(data, Date.now());
                earlyTicks.push(data);
                return;
            }
            else return;
        }
        if (id !== tickSubscriptionId) return;
        if (!data.tick || (tickSymbol && tickSymbol !== symbol)) {
            stream.fail('Invalid tick from the mirror subscription');
            return;
        }
        if (responseEcho && !fromResponse) {
            const replayed = sameTick(data, responseEcho);
            if (replayed) {
                responseEcho = null;
                journal({ type: 'replayed_subscription_response', epoch: data.tick.epoch });
                return;
            }
        }
        const pip = data.tick.pip_size;
        if (pip !== null && pip !== undefined) {
            const precision = Number(pip);
            if (typeof pip === 'boolean' || (typeof pip === 'string' && !pip.trim()) ||
                !Number.isInteger(precision) || precision < 0 || precision > 20 ||
                (pipSize !== null && pipSize !== precision)) {
                stream.fail('Invalid or changed tick precision; continuity cannot be verified');
                return;
            }
            pipSize = precision;
        }
        const epoch = data.tick.epoch === null || data.tick.epoch === undefined || data.tick.epoch === ''
            ? null : Number(data.tick.epoch);
        const tick = { epoch, quote: data.tick.quote, snapshot, digit: mirrorTickDigit(data.tick.quote, pipSize),
            ...(capturePrecision ? { pipSize } : {}),
            receivedAt: initialHistoryTicks > 0 || runtime.staleBufferedAnalysisOnly ? (earlyTickTimes.get(data) ?? Date.now()) : null };
        if (Number.isInteger(epoch) && tick.digit !== null) {
            resolveFirstTick?.();
            resolveFirstTick = null;
        }
        if (!initialSeedAttempted) {
            initialSeedAttempted = true;
            if (initialHistoryTicks > 0 && Number.isInteger(epoch) && tick.digit !== null) {
                startBootstrap(tick, pipSize);
                return;
            }
            if (initialCachedTicks > 0) {
                try {
                    const cached = getInitialTicks();
                    const list = Array.isArray(cached) ? cached : [];
                    let end = list.length;
                    while (end > 0 && list[end - 1]?.epoch != null && Number(list[end - 1].epoch) >= epoch) end -= 1;
                    const previous = list.slice(Math.max(0, end - initialCachedTicks), end).map(item => ({
                        epoch: item?.epoch == null || item.epoch === '' ? null : Number(item.epoch),
                        quote: item?.quote, digit: mirrorTickDigit(item?.quote, pipSize),
                    }));
                    if (previous.length === initialCachedTicks && previous[previous.length - 1].epoch === epoch - tickInterval) stream.seed(previous, initialCachedTicks);
                } catch (error) {
                    journal({ type: 'initial_tick_history_unavailable', reason: error?.message || String(error) });
                }
            }
        }
        if (bootstrapPromise) bootstrapQueue.push(tick);
        else if (batch) batch.push(tick);
        else stream.ingest(tick);
    };

    const attach = async () => {
        resolveFirstTick?.();
        resolveFirstTick = null;
        firstTickReady = requireFirstTick ? new Promise(resolve => { resolveFirstTick = resolve; }) : Promise.resolve();
        generation += 1;
        const current = generation;
        subscription?.unsubscribe();
        connection?.removeEventListener('close', close);
        tickSubscriptionId = null;
        reuseFirstTick = false;
        responseEcho = null;
        earlyTicks = [];
        const api = getApi();
        ownerApi = api;
        ownsTickSubscription = false;
        const attachedConnection = api.connection;
        connection = attachedConnection;
        connection.addEventListener('close', close);
        subscription = api.onMessage().subscribe(({ data }) => receive(data));
        let response;
        try {
            response = await api.send({ ticks: symbol, subscribe: 1 });
        } catch (error) {
            if (current !== generation) return;
            if (error?.error?.code !== 'AlreadySubscribed' && error?.code !== 'AlreadySubscribed') throw error;
            response = { error: { code: 'AlreadySubscribed' } };
        }
        if (current !== generation) {
            if (response?.subscription?.id && getApi() === api && api.connection === attachedConnection && attachedConnection?.readyState === 1) {
                Promise.resolve(api.send({ forget: response.subscription.id })).catch(() => {});
            }
            return;
        }
        if (response?.error?.code === 'AlreadySubscribed') {
            const matchingTick = earlyTicks.find(item => item.tick?.symbol === symbol);
            tickSubscriptionId = getExistingSubscription() || matchingTick?.subscription?.id || matchingTick?.tick?.id || null;
            reuseFirstTick = !tickSubscriptionId;
        } else {
            if (response?.error || !response?.subscription?.id) {
                const error = new Error(response?.error?.message || 'Tick subscription failed');
                error.code = response?.error?.code;
                throw error;
            }
            tickSubscriptionId = response.subscription.id;
            ownsTickSubscription = true;
        }
        const buffered = earlyTicks;
        earlyTicks = [];
        const responseMissing = response?.tick && !buffered.some(item => sameTick(item, response));
        if (responseMissing) {
            buffered.unshift(response);
            responseEcho = response;
        }
        let snapshotMarked = false;
        const bufferedTicks = [];
        buffered.forEach(item => {
            const snapshot = disconnected && !snapshotMarked && response?.tick &&
                (item.subscription?.id ?? item.tick?.id) === tickSubscriptionId &&
                item.tick?.epoch === response.tick.epoch && item.tick?.quote === response.tick.quote;
            if (snapshot) snapshotMarked = true;
            receive(item, Boolean(snapshot), responseMissing && item === response, bufferedTicks);
        });
        if (bufferedTicks.length) stream.ingestBatch(bufferedTicks);
        earlyTickTimes = new WeakMap();
        disconnected = false;
        stream.resume();
    };

    const detach = () => {
        generation += 1;
        resolveFirstTick?.();
        resolveFirstTick = null;
        cancelBootstrap?.();
        cancelBootstrap = null;
        bootstrapPromise = null;
        bootstrapQueue = [];
        stream.cancelWaiters();
        if (ownsTickSubscription && tickSubscriptionId && getApi() === ownerApi && ownerApi?.connection === connection && connection?.readyState === 1) {
            Promise.resolve(ownerApi.send({ forget: tickSubscriptionId })).catch(() => {});
        }
        subscription?.unsubscribe();
        connection?.removeEventListener('close', close);
        subscription = null;
        connection = null;
        ownerApi = null;
    };
    const whenReady = async () => {
        await firstTickReady;
        if (bootstrapPromise) await bootstrapPromise;
        return stream.whenReady();
    };
    return { attach, detach, whenReady, interrupt: close };
};
