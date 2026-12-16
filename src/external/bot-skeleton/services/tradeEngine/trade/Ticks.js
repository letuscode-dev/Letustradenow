/* eslint-disable no-promise-executor-return */
import debounce from 'lodash.debounce';
import { getLocalizedErrorMessage } from '@/constants/backend-error-messages';
import { localize } from '@deriv-com/translations';
import { getLast } from '../../../utils/binary-utils';
import { observer as globalObserver } from '../../../utils/observer';
import { api_base } from '../../api/api-base';
import { quietGapPipReady } from '../utils/pip-size';
import { getDirection, getLastDigit } from '../utils/helpers';
import { expectPositiveInteger } from '../utils/sanitize';
import { isCurrentMatchingSignal } from '../utils/matching-over-under-signal';
import { resolveMirrorMarkets } from '../utils/volatility-markets';
import * as constants from './state/constants';

let tickListenerKey;

// Cached tick objects are reused as the rolling history advances. Remember the
// digit for each quote and precision so repeated analyses do not reformat it.
const digitCache = new WeakMap();
const unformattedDigitCache = new WeakMap();
const cachedTickDigit = (tick, pipSize) => {
    const isObject = typeof tick === 'object' && tick !== null;
    const quote = Number(isObject ? tick.quote : tick);
    if (!Number.isFinite(quote)) return NaN;
    if (isObject) {
        const cached = digitCache.get(tick);
        if (cached && cached.quote === quote && cached.pipSize === pipSize) return cached.digit;
    }
    const digit = getLastDigit(quote.toFixed(pipSize));
    if (isObject) digitCache.set(tick, { quote, pipSize, digit });
    return digit;
};

// Some market scanners have not received precision metadata yet and use the
// raw numeric representation. Cache that separate representation as well.
const cachedUnformattedTickDigit = tick => {
    const isObject = typeof tick === 'object' && tick !== null;
    const quote = Number(isObject ? tick.quote : tick);
    if (!Number.isFinite(quote)) return NaN;
    if (isObject) {
        const cached = unformattedDigitCache.get(tick);
        if (cached && cached.quote === quote) return cached.digit;
    }
    const digit = getLastDigit(String(quote));
    if (isObject) unformattedDigitCache.set(tick, { quote, digit });
    return digit;
};

const validTickPrecision = value => value != null && typeof value !== 'boolean' && (typeof value !== 'string' || value.trim()) &&
    Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 20;
const tickQuote = tick => {
    const value = tick?.quote;
    if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) return null;
    const quote = Number(value);
    return Number.isFinite(quote) && quote >= 0 ? quote : null;
};

export default Engine =>
    class Ticks extends Engine {
        async watchTicks(symbol) {
            if (symbol && this.symbol !== symbol) {
                this.symbol = symbol;
                const { ticksService } = this.$scope;

                await ticksService.stopMonitor({
                    symbol,
                    key: tickListenerKey,
                });
                const callback = ticks => {
                    if (this.matchingOverUnderScan) return;
                    if (this.is_proposal_subscription_required) {
                        this.checkProposalReady();
                    }
                    const lastTick = getLast(ticks);
                    const { epoch } = lastTick;
                    this.store.dispatch({ type: constants.NEW_TICK, payload: epoch });
                };

                const key = await ticksService.monitor({ symbol, callback });
                tickListenerKey = key;
            }
        }

        checkTicksPromiseExists() {
            return this.$scope.ticksService.ticks_history_promise;
        }

        getTicks(toString = false) {
            if (!this.symbol) {
                return Promise.resolve([]);
            }

            return this.$scope.ticksService.request({ symbol: this.symbol }).then(ticks => {
                return ticks.map(tick => {
                    if (toString) {
                        return tick.quote.toFixed(this.getPipSize());
                    }
                    return tick.quote;
                });
            });
        }

        getLastTick(raw, toString = false) {
            const formatTick = tick => {
                let last_tick = raw ? tick : tick.quote;
                if (!raw && toString) {
                    last_tick = last_tick.toFixed(this.getPipSize());
                }
                return last_tick;
            };
            const latest_tick = this.$scope.ticksService.getLatestTick(this.symbol);

            if (latest_tick) {
                return Promise.resolve(formatTick(latest_tick));
            }

            return this.$scope.ticksService
                .request({ symbol: this.symbol })
                .then(ticks => formatTick(getLast(ticks)))
                .catch(e => {
                    if (e.code === 'MarketIsClosed') {
                        const localizedError = {
                            ...e,
                            message: getLocalizedErrorMessage(e.code, e.details),
                        };
                        globalObserver.emit('Error', localizedError);
                        return e.code;
                    }
                    throw e;
                });
        }

        getCachedLastDigit() {
            const latest = this.$scope.ticksService.getLatestTick(this.symbol);
            if (!latest || latest.quote == null || typeof latest.quote === 'boolean' ||
                (typeof latest.quote === 'string' && !latest.quote.trim())) return -1;
            const livePip = api_base.pip_sizes?.[this.symbol], cachedPip = this.$scope.ticksService.pipSizes?.[this.symbol];
            const pip = validTickPrecision(livePip) ? Number(livePip) : validTickPrecision(cachedPip) ? Number(cachedPip) : null;
            if (pip === null) return -1;
            const quote = Number(latest.quote);
            if (!Number.isFinite(quote) || (!quietGapPipReady(pip) && !Number.isInteger(quote))) return -1;
            const digit = cachedTickDigit(latest, pip);
            return Number.isInteger(digit) && digit >= 0 && digit <= 9 ? digit : -1;
        }

        resolveOddEvenSelection(configuredMode) {
            const types = this.options?.contractTypes;
            if (!Array.isArray(types)) return -1;
            const even = types.includes('DIGITEVEN'), odd = types.includes('DIGITODD');
            if (even && !odd) return 0;
            if (odd && !even) return 1;
            if (!even || !odd || configuredMode == null || typeof configuredMode === 'boolean' ||
                (typeof configuredMode === 'string' && !configuredMode.trim())) return -1;
            const mode = Number(configuredMode);
            return mode === 0 || mode === 1 ? mode : -1;
        }

        matchesOddEvenStreak(parity, requestedCount) {
            if (parity !== 0 && parity !== 1) return false;
            if (requestedCount == null || typeof requestedCount === 'boolean' ||
                (typeof requestedCount === 'string' && !requestedCount.trim())) return false;
            const count = Number(requestedCount);
            if (!Number.isInteger(count) || count < 1 || count > 1000) return false;
            const type = parity === 0 ? 'DIGITEVEN' : 'DIGITODD';
            if (!Array.isArray(this.options?.contractTypes) || !this.options.contractTypes.includes(type)) return false;
            const service = this.$scope.ticksService;
            const ticks = service.getCachedTicks(this.symbol);
            if (!Array.isArray(ticks) || ticks.length < count) return false;
            const first = ticks.length - count, current = ticks[ticks.length - 1];
            if (current?.epoch == null || current.epoch === '' || !Number.isInteger(Number(current.epoch)) || Number(current.epoch) < 0) return false;
            const currentEpoch = Number(current.epoch);
            const connection = api_base.api?.connection;
            let source = this.oddEvenStreakSource;
            if (connection && typeof connection.readyState === 'number' && connection.readyState !== 1) {
                this.oddEvenStreakSource = { symbol: this.symbol, connection, wasClosed: true, minimumEpoch: null };
                return false;
            }
            if (!source) {
                source = this.oddEvenStreakSource = { symbol: this.symbol, connection, minimumEpoch: null };
            } else if (source.symbol !== this.symbol || source.connection !== connection || source.wasClosed) {
                source = this.oddEvenStreakSource = { symbol: this.symbol, connection, minimumEpoch: currentEpoch };
            }
            const discardedEpoch = service.getLastDiscardedTickEpoch?.(this.symbol);
            const livePip = api_base.pip_sizes?.[this.symbol], cachedPip = service.pipSizes?.[this.symbol];
            const pip = validTickPrecision(livePip) ? Number(livePip) : validTickPrecision(cachedPip) ? Number(cachedPip) : null;
            if (pip === null) return false;
            let laterEpoch = Infinity;
            for (let i = ticks.length - 1; i >= first; i -= 1) {
                const tick = ticks[i];
                if (tick?.epoch == null || tick.epoch === '' || !Number.isInteger(Number(tick.epoch))) return false;
                const epoch = Number(tick.epoch);
                if (epoch < 0 || epoch >= laterEpoch || (discardedEpoch != null && epoch <= Number(discardedEpoch)) ||
                    (source.minimumEpoch !== null && epoch < source.minimumEpoch)) return false;
                const quote = tickQuote(tick);
                if (quote === null || (pip === 0 && !Number.isInteger(quote))) return false;
                const digit = cachedTickDigit(tick, pip);
                if (!Number.isInteger(digit) || digit < 0 || digit > 9 || digit % 2 !== parity) return false;
                laterEpoch = epoch;
            }
            return true;
        }

        matchesOddEvenTransition(parity) {
            if (parity !== 0 && parity !== 1) return false;
            const contractType = parity === 0 ? 'DIGITEVEN' : 'DIGITODD';
            if (!Array.isArray(this.options?.contractTypes) || !this.options.contractTypes.includes(contractType)) return false;
            return this.getOddEvenPair() === (1 - parity) * 2 + parity;
        }

        getMatchingOddEvenPair() {
            const types = this.options?.contractTypes;
            if (!Array.isArray(types) || !types.includes('DIGITEVEN') || !types.includes('DIGITODD')) return -1;
            const pair = this.getOddEvenPair(true);
            return pair === 0 ? 0 : pair === 3 ? 1 : -1;
        }

        getMatchingOverUnderPair() {
            const types = this.options?.contractTypes;
            if (!Array.isArray(types) || !types.includes('DIGITOVER') || !types.includes('DIGITUNDER')) return -1;
            const scan = this.matchingOverUnderScan;
            if (scan) {
                const signal = scan.pending;
                scan.pending = null;
                scan.armed = null;
                if (!signal || scan.stopped || api_base.api !== scan.api || api_base.api?.connection !== scan.connection ||
                    api_base.account_info?.loginid !== scan.account || this.$scope.stopped) return -1;
                if (!isCurrentMatchingSignal(this.$scope.ticksService, signal)) return -1;
                scan.armed = signal;
                return signal.parity;
            }
            const pair = this.getOddEvenPair(true);
            return pair === 0 ? 0 : pair === 3 ? 1 : -1;
        }

        async startMatchingOverUnderScan(markets) {
            const api = api_base.api, connection = api?.connection, account = api_base.account_info?.loginid;
            if (!api || !connection || connection.readyState !== 1 || !account) {
                const error = new Error('Connect to an account before starting the volatility scan.');
                error.code = 'ContractCreationFailure'; throw error;
            }
            const types = this.options?.contractTypes;
            if (!Array.isArray(types) || !types.includes('DIGITOVER') || !types.includes('DIGITUNDER')) {
                const error = new Error('Select both Digit Over and Digit Under before starting the volatility scan.');
                error.code = 'ContractCreationFailure'; throw error;
            }
            const scan = { api, connection, account, pending: null, armed: null, stopped: false,
                ready: false, sources: new Map(), seen: new Map(), keys: [], sequence: 0 };
            this.matchingOverUnderScan = scan;
            const fail = message => {
                if (scan.stopped || this.$scope.stopped) return;
                scan.stopped = true; scan.pending = null; scan.armed = null;
                this.$scope.observer.emit('Error', { code: 'ContractCreationFailure', message });
            };
            scan.onClose = () => fail('Volatility scan disconnected. Check the account and open contracts before restarting.');
            connection.addEventListener?.('close', scan.onClose);
            try {
                const selected = String(markets ?? 'ALL').trim().toUpperCase();
                const symbols = selected === 'CURRENT' ? [this.options.symbol] : await resolveMirrorMarkets(selected, api, ['DIGITOVER', 'DIGITUNDER']);
                if (!symbols.length || symbols.some(symbol => !symbol)) throw new Error('Select at least one market.');
                scan.symbols = symbols;
                const monitor = async symbol => {
                    const callback = (ticks, metadata) => {
                        if (!metadata?.live || !scan.ready || scan.stopped || this.$scope.stopped) return;
                        if (api_base.api !== api || api_base.api?.connection !== connection || connection.readyState !== 1 ||
                            api_base.account_info?.loginid !== account) {
                            fail('The account or connection changed during the volatility scan. Check the account before restarting.');
                            return;
                        }
                        const last = getLast(ticks);
                        if (!last) return;
                        const previousLive = scan.seen.get(symbol);
                        scan.seen.set(symbol, Number(last.epoch));
                        if (previousLive == null) return;
                        const previous = ticks[ticks.length - 2];
                        if (!previous || Number(previous.epoch) !== previousLive) return;
                        const state = this.store.getState();
                        if (state.scope !== constants.BEFORE_PURCHASE || !state.proposalsReady ||
                            this.is_purchase_attempt_in_progress || scan.pending || scan.armed) return;
                        const pair = this.getOddEvenPair(true, symbol, scan.sources);
                        if (pair !== 0 && pair !== 3) return;
                        scan.pending = { symbol, previousEpoch: Number(previous.epoch), previousQuote: Number(previous.quote),
                            epoch: Number(last.epoch), quote: Number(last.quote), parity: pair === 0 ? 0 : 1 };
                        this.store.dispatch({ type: constants.NEW_TICK, payload: `matching-scan-${++scan.sequence}` });
                    };
                    const key = await this.$scope.ticksService.monitor({ symbol, callback, count: 2 });
                    if (scan.stopped || this.$scope.stopped) {
                        this.$scope.ticksService.detachTickListener?.(symbol, key);
                        return;
                    }
                    scan.keys.push({ symbol, key });
                };
                for (let i = 0; i < symbols.length; i += 5) {
                    await Promise.all(symbols.slice(i, i + 5).map(monitor));
                    if (scan.stopped || this.$scope.stopped || api_base.api !== api || connection.readyState !== 1 ||
                        api_base.account_info?.loginid !== account) throw new Error('The volatility scan was interrupted during setup.');
                }
                scan.ready = true;
            } catch (error) {
                scan.stopped = true;
                connection.removeEventListener?.('close', scan.onClose);
                scan.keys.forEach(({ symbol, key }) => this.$scope.ticksService.detachTickListener?.(symbol, key));
                const failure = new Error(error?.message || 'Could not start the volatility scan.');
                failure.code = 'ContractCreationFailure'; throw failure;
            }
        }

        stopMatchingOverUnderScan() {
            const scan = this.matchingOverUnderScan;
            if (!scan) return;
            scan.stopped = true; scan.pending = null; scan.armed = null;
            scan.connection?.removeEventListener?.('close', scan.onClose);
            scan.keys.forEach(({ symbol, key }) => this.$scope.ticksService.detachTickListener?.(symbol, key));
            this.matchingOverUnderScan = null;
        }

        // Encode the previous and current digit parities as two bits. A single
        // synchronous cache read serves both the transition and matching bots.
        getOddEvenPair(requireIdentical = false, symbol = this.symbol, sources = null) {
            const ticks = this.$scope.ticksService.getCachedTicks(symbol);
            if (!Array.isArray(ticks) || ticks.length < 2) return -1;
            const previous = ticks[ticks.length - 2], current = ticks[ticks.length - 1];
            if (previous?.epoch == null || current?.epoch == null || previous.epoch === '' || current.epoch === '' ||
                !Number.isInteger(Number(previous.epoch)) || !Number.isInteger(Number(current.epoch)) ||
                Number(previous.epoch) < 0 || Number(previous.epoch) >= Number(current.epoch)) return -1;
            // A discarded live update makes the cached pair non-consecutive. Wait
            // until both cached ticks occur after that update before trading.
            const discardedEpoch = this.$scope.ticksService.getLastDiscardedTickEpoch?.(symbol);
            if (discardedEpoch != null && Number(previous.epoch) <= Number(discardedEpoch)) return -1;
            const connection = api_base.api?.connection, source = sources ? sources.get(symbol) : this.oddEvenTickSource;
            const setSource = value => { if (sources) sources.set(symbol, value); else this.oddEvenTickSource = value; };
            if (connection && typeof connection.readyState === 'number' && connection.readyState !== 1) {
                setSource({ symbol, connection, blockedEpoch: null, wasClosed: true });
                return -1;
            }
            if (source && (source.symbol !== symbol || source.connection !== connection)) {
                setSource({ symbol, connection, blockedEpoch: Number(current.epoch) });
                return -1;
            }
            if (!source) setSource({ symbol, connection, blockedEpoch: null });
            else if (source.wasClosed) {
                source.wasClosed = false;
                source.blockedEpoch = Number(current.epoch);
                return -1;
            }
            else if (source.blockedEpoch !== null) {
                if (Number(previous.epoch) < source.blockedEpoch) return -1;
                source.blockedEpoch = null;
            }
            const livePip = api_base.pip_sizes?.[symbol], cachedPip = this.$scope.ticksService.pipSizes?.[symbol];
            const pip = validTickPrecision(livePip) ? Number(livePip) : validTickPrecision(cachedPip) ? Number(cachedPip) : null;
            if (pip === null) return -1;
            const previousQuote = tickQuote(previous), currentQuote = tickQuote(current);
            if (previousQuote === null || currentQuote === null ||
                (pip === 0 && (!Number.isInteger(previousQuote) || !Number.isInteger(currentQuote)))) return -1;
            const previousDigit = cachedTickDigit(previous, pip), currentDigit = cachedTickDigit(current, pip);
            if (!Number.isInteger(previousDigit) || previousDigit < 0 || previousDigit > 9 ||
                !Number.isInteger(currentDigit) || currentDigit < 0 || currentDigit > 9) return -1;
            if (requireIdentical && previousDigit !== currentDigit) return -1;
            return (previousDigit % 2) * 2 + currentDigit % 2;
        }

        getLastDigit() {
            return this.getLastTick(false, true).then(tick => {
                // Pip 0 rounds 4521.34 to 4521 and the last digit is no longer the
                // traded digit. An integer quote is already exact, so it can pass.
                if (!quietGapPipReady(this.getPipSize())) {
                    const latest = this.$scope.ticksService.getLatestTick(this.symbol);
                    const quote = latest && typeof latest === 'object' ? Number(latest.quote) : Number(latest);
                    if (Number.isFinite(quote) && !Number.isInteger(quote)) {
                        return -1;
                    }
                }
                return getLastDigit(tick);
            });
        }

        requestLastDigitList() {
            if (!this.symbol) {
                return Promise.resolve([]);
            }

            return new Promise(resolve => this.getTicks().then(ticks => resolve(this.getLastDigitsFromList(ticks))));
        }

        getLastDigitList() {
            const cached_ticks = this.$scope.ticksService.getCachedTicks(this.symbol);

            if (cached_ticks?.length) {
                return Promise.resolve(this.getLastDigitsFromList(cached_ticks));
            }

            return this.requestLastDigitList();
        }

        getLiveLastDigitList(minimum_tick_count = 1) {
            const cached_ticks = this.$scope.ticksService.getCachedTicks(this.symbol);
            const requested_tick_count = Math.floor(Number(minimum_tick_count));
            const required_tick_count = Number.isFinite(requested_tick_count) ? Math.max(1, requested_tick_count) : 1;

            if (cached_ticks?.length >= required_tick_count) {
                return Promise.resolve(this.getLastDigitsFromList(cached_ticks));
            }

            return Promise.resolve([]);
        }

        getCachedLastDigitList(minimum_tick_count = 1) {
            const cached_ticks = this.$scope.ticksService.getCachedTicks(this.symbol);
            const requested_tick_count = Math.floor(Number(minimum_tick_count));
            const required_tick_count = Number.isFinite(requested_tick_count) ? Math.max(1, requested_tick_count) : 1;

            if (cached_ticks?.length >= required_tick_count) {
                return this.getLastDigitsFromList(cached_ticks);
            }

            return [];
        }

        /**
         * Last digits of only the newest ticks. Does not walk the rest of the cache.
         * Returns [] until that many ticks exist, and until a fractional quote has a pip size.
         *
         * @param {number} count
         * @returns {number[]}
         */
        getTailLastDigits(count = 1) {
            const requested = Math.floor(Number(count));
            const n = Number.isFinite(requested) ? Math.min(1000, Math.max(1, requested)) : 1;
            const cached_ticks = this.$scope.ticksService.getCachedTicks(this.symbol);

            if (!cached_ticks || cached_ticks.length < n) {
                return [];
            }

            const tail = cached_ticks.slice(-n);
            if (!quietGapPipReady(this.getPipSize())) {
                const quotes_are_exact = tail.every(tick => {
                    const quote = typeof tick === 'object' && tick !== null ? Number(tick.quote) : Number(tick);
                    return Number.isFinite(quote) && Number.isInteger(quote);
                });
                if (!quotes_are_exact) {
                    return [];
                }
            }

            return this.getLastDigitsFromList(tail);
        }

        /**
         * Ensure at least `minimum_tick_count` ticks are available.
         * Uses the live cache when it is already long enough (no API call).
         * Only requests a one-shot history fill when the buffer is short.
         * Does not re-subscribe on every call — the bot's watchTicks owns the stream.
         *
         * @param {number} minimum_tick_count
         * @returns {Promise<number[]>} last-digit list (oldest → newest)
         */
        async ensureTickHistory(minimum_tick_count = 100) {
            if (!this.symbol) {
                return [];
            }

            const required = Math.max(1, Math.min(1000, Math.floor(Number(minimum_tick_count)) || 100));
            let cached_ticks = this.$scope.ticksService.getCachedTicks(this.symbol);

            if (cached_ticks?.length >= required) {
                return this.getLastDigitsFromList(cached_ticks);
            }

            if (typeof this.$scope.ticksService.requestHistoryFill === 'function') {
                cached_ticks = await this.$scope.ticksService.requestHistoryFill(this.symbol, required);
            } else {
                const ticks = await this.$scope.ticksService.requestTicks({
                    symbol: this.symbol,
                    style: 'ticks',
                });
                if (Array.isArray(ticks) && ticks.length) {
                    cached_ticks = ticks;
                }
            }

            const refreshed = this.$scope.ticksService.getCachedTicks(this.symbol) || cached_ticks;
            return refreshed?.length ? this.getLastDigitsFromList(refreshed) : [];
        }

        /**
         * All currently cached last digits for the active symbol (may be shorter
         * than a requested window). Unlike getCachedLastDigitList, never returns
         * [] solely because the buffer is still growing.
         *
         * When `limit` is set, only the newest `limit` ticks are mapped — avoids
         * remapping a full 1000-tick cache on every block evaluation.
         *
         * @param {number} [limit]
         * @returns {number[]}
         */
        getAvailableLastDigitList(limit) {
            const cached_ticks = this.$scope.ticksService.getCachedTicks(this.symbol);
            if (!cached_ticks?.length) {
                return [];
            }
            const n = Math.floor(Number(limit));
            const ticks =
                Number.isFinite(n) && n > 0 ? cached_ticks.slice(-Math.min(n, cached_ticks.length)) : cached_ticks;
            return this.getLastDigitsFromList(ticks);
        }

        /**
         * Cheap tip identity for digit-percentage snapshotting (epoch of newest tick).
         * @returns {string}
         */
        getLatestTickTipKey() {
            const latest = this.$scope.ticksService.getLatestTick(this.symbol);
            if (latest && latest.epoch != null) {
                return String(latest.epoch);
            }
            const cached_ticks = this.$scope.ticksService.getCachedTicks(this.symbol);
            return cached_ticks?.length ? `len:${cached_ticks.length}` : 'empty';
        }

        /**
         * Digits paired with tick epochs — needed for sliding-window caches
         * where array length stops growing after history fills.
         */
        getCachedDigitTicks() {
            const cached_ticks = this.$scope.ticksService.getCachedTicks(this.symbol);
            if (!cached_ticks?.length) {
                return [];
            }

            const pip_size = this.getPipSize();
            return cached_ticks.map(tick => {
                const epoch = typeof tick === 'object' && tick !== null ? Number(tick.epoch) : NaN;

                return {
                    epoch,
                    digit: cachedTickDigit(tick, pip_size),
                };
            });
        }
        getLastDigitsFromList(ticks) {
            const pip_size = this.getPipSize();
            return ticks.map(tick => cachedTickDigit(tick, pip_size));
        }

        /**
         * Last digits for an arbitrary symbol (does not change the active stream).
         * Uses that symbol's pip size when known; otherwise the quote's last char.
         *
         * @param {Array<{quote?:number,epoch?:number}|number>} ticks
         * @param {string} symbol
         * @returns {number[]}
         */
        getLastDigitsFromListForSymbol(ticks, symbol) {
            if (!Array.isArray(ticks) || !ticks.length) {
                return [];
            }
            const pip_raw = this.$scope?.ticksService?.pipSizes?.[symbol];
            const pip_size = Number.isFinite(Number(pip_raw)) ? Number(pip_raw) : null;

            return pip_size !== null
                ? ticks.map(tick => cachedTickDigit(tick, pip_size))
                : ticks.map(cachedUnformattedTickDigit);
        }

        /**
         * Digits for an arbitrary symbol — cache-first.
         * Live streams (warmed by the scanner) keep non-active markets updating.
         * History API is only used when the cache is empty (heavily throttled).
         *
         * @param {string} symbol
         * @param {number} [count=5]
         * @returns {Promise<number[]>}
         */
        async getDigitsForSymbol(symbol, count = 5) {
            if (!symbol) {
                return [];
            }
            const required = Math.max(1, Math.min(1000, Math.floor(Number(count)) || 5));
            const ticks_service = this.$scope.ticksService;

            let ticks = ticks_service.getCachedTicks(symbol);

            if ((!ticks?.length || ticks.length < required) && typeof ticks_service.requestFreshTicks === 'function') {
                // Empty/short only — never refresh just because the tip is unchanged.
                ticks = await ticks_service.requestFreshTicks(symbol, required, 5000);
            }

            const refreshed = ticks_service.getCachedTicks(symbol) || ticks || [];
            return this.getLastDigitsFromListForSymbol(Array.isArray(refreshed) && refreshed.length > required ? refreshed.slice(-required) : refreshed, symbol);
        }

        /**
         * Sync cache read for multi-symbol scans (no API calls).
         * @param {string} symbol
         * @param {number} [count=5]
         * @returns {number[]}
         */
        getCachedDigitsForSymbol(symbol, count = 5) {
            if (!symbol) {
                return [];
            }
            const required = Math.max(1, Math.min(1000, Math.floor(Number(count)) || 5));
            const ticks = this.$scope.ticksService.getCachedTicks(symbol) || [];
            return this.getLastDigitsFromListForSymbol(Array.isArray(ticks) && ticks.length > required ? ticks.slice(-required) : ticks, symbol);
        }

        /**
         * Ensure ≥ `count` digits for an arbitrary symbol (history fill when short).
         * Serial-friendly — callers should avoid Promise.all storms.
         *
         * @param {string} symbol
         * @param {number} [count=1000]
         * @returns {Promise<number[]>}
         */
        async ensureDigitsForSymbol(symbol, count = 1000) {
            if (!symbol) {
                return [];
            }
            const required = Math.max(1, Math.min(1000, Math.floor(Number(count)) || 1000));
            const ticks_service = this.$scope.ticksService;
            let ticks = ticks_service.getCachedTicks(symbol) || [];

            if (ticks.length < required && typeof ticks_service.requestHistoryFill === 'function') {
                try {
                    ticks = (await ticks_service.requestHistoryFill(symbol, required)) || ticks;
                } catch (e) {
                    ticks = ticks_service.getCachedTicks(symbol) || ticks;
                }
            }

            const refreshed = ticks_service.getCachedTicks(symbol) || ticks || [];
            return this.getLastDigitsFromListForSymbol(Array.isArray(refreshed) && refreshed.length > required ? refreshed.slice(-required) : refreshed, symbol);
        }

        /**
         * Switch the active trading symbol (options + live tick watch).
         * Updates the Trade Definition market dropdown when Blockly is present.
         *
         * @param {string} symbol
         * @returns {Promise<string>}
         */
        async switchTradeSymbol(symbol) {
            const next = String(symbol || '').trim();
            if (!next) {
                return this.symbol || '';
            }
            if (this.options) {
                this.options = { ...this.options, symbol: next };
            }
            if (this.data) {
                this.data.proposals = [];
            }
            try {
                await this.watchTicks(next);
            } catch (e) {
                // Proposal uses options.symbol. A failed tick watch must not undo the switch.
                this.symbol = next;
            }

            try {
                const Blockly = typeof window !== 'undefined' ? window.Blockly : null;
                const workspace = Blockly?.derivWorkspace;
                if (workspace) {
                    const market_block = workspace
                        .getAllBlocks(true)
                        .find(block => block.type === 'trade_definition_market');
                    if (market_block?.getField('SYMBOL_LIST')) {
                        market_block.setFieldValue(next, 'SYMBOL_LIST');
                    }
                }
            } catch (e) {
                // UI update is best-effort — trading uses options.symbol.
            }

            return next;
        }

        checkDirection(dir) {
            const cached_ticks = this.$scope.ticksService.getCachedTicks(this.symbol);

            if (cached_ticks?.length >= 2) {
                return Promise.resolve(getDirection(cached_ticks) === dir);
            }

            return this.$scope.ticksService.request({ symbol: this.symbol }).then(ticks => getDirection(ticks) === dir);
        }

        getOhlc(args) {
            const { granularity = this.options.candleInterval || 60, field } = args || {};

            return new Promise(resolve =>
                this.$scope.ticksService
                    .request({ symbol: this.symbol, granularity })
                    .then(ohlc => resolve(field ? ohlc.map(o => o[field]) : ohlc))
            );
        }

        getOhlcFromEnd(args) {
            const { index: i = 1 } = args || {};

            const index = expectPositiveInteger(Number(i), localize('Index must be a positive integer'));

            return new Promise(resolve => this.getOhlc(args).then(ohlc => resolve(ohlc.slice(-index)[0])));
        }

        getPipSize() {
            const symbol = this.symbol;
            const live = Number(api_base.pip_sizes?.[symbol]);
            if (Number.isInteger(live) && live >= 0) return live;
            const cached = Number(this.$scope?.ticksService?.pipSizes?.[symbol]);
            if (Number.isInteger(cached) && cached >= 0) return cached;
            return 0;
        }

        async requestAccumulatorStats() {
            const subscription_id = this.subscription_id_for_accumulators;
            const is_proposal_requested = this.is_proposal_requested_for_accumulators;
            const proposal_request = {
                ...window.Blockly.accumulators_request,
                amount: this?.tradeOptions?.amount,
                basis: this?.tradeOptions?.basis,
                contract_type: 'ACCU',
                currency: this?.tradeOptions?.currency,
                growth_rate: this?.tradeOptions?.growth_rate,
                proposal: 1,
                subscribe: 1,
                underlying_symbol: this?.tradeOptions?.symbol,
            };
            if (!subscription_id && !is_proposal_requested) {
                this.is_proposal_requested_for_accumulators = true;
                if (proposal_request) {
                    await api_base?.api?.send(proposal_request);
                }
            }
        }

        async handleOnMessageForAccumulators() {
            let ticks_stayed_in_list = [];
            return new Promise(resolve => {
                const subscription = api_base.api.onMessage().subscribe(({ data }) => {
                    if (data.msg_type === 'proposal') {
                        try {
                            this.subscription_id_for_accumulators = data.subscription.id;
                            // this was done because we can multile arrays in the respone and the list comes in reverse order
                            const stat_list = (data.proposal.contract_details.ticks_stayed_in || []).flat().reverse();
                            ticks_stayed_in_list = [...stat_list, ...ticks_stayed_in_list];
                            if (ticks_stayed_in_list.length > 0) resolve(ticks_stayed_in_list);
                        } catch (error) {
                            globalObserver.emit('Unexpected message type or no proposal found:', error);
                        }
                    }
                });
                api_base.pushSubscription(subscription);
            });
        }

        async fetchStatsForAccumulators() {
            try {
                // request stats for accumulators
                const debouncedAccumulatorsRequest = debounce(() => this.requestAccumulatorStats(), 300);
                debouncedAccumulatorsRequest();
                // wait for proposal response
                const ticks_stayed_in_list = await this.handleOnMessageForAccumulators();
                return ticks_stayed_in_list;
            } catch (error) {
                globalObserver.emit('Error in subscription promise:', error);
                throw error;
            } finally {
                // forget all proposal subscriptions so we can fetch new stats data on new call
                await api_base?.api?.send({ forget_all: 'proposal' });
                this.is_proposal_requested_for_accumulators = false;
                this.subscription_id_for_accumulators = null;
            }
        }

        async getCurrentStat() {
            try {
                const ticks_stayed_in = await this.fetchStatsForAccumulators();
                return ticks_stayed_in?.[0];
            } catch (error) {
                globalObserver.emit('Error fetching current stat:', error);
            }
        }

        async getStatList() {
            try {
                const ticks_stayed_in = await this.fetchStatsForAccumulators();
                // we need to send only lastest 100 ticks
                return ticks_stayed_in?.slice(0, 100);
            } catch (error) {
                globalObserver.emit('Error fetching current stat:', error);
            }
        }

        async getDelayTickValue(tick_value) {
            return new Promise((resolve, reject) => {
                try {
                    const ticks = [];
                    const symbol = this.symbol;

                    const resolveAndExit = () => {
                        this.$scope.ticksService.stopMonitor({
                            symbol,
                            key: '',
                        });
                        resolve(ticks);
                        ticks.length = 0;
                    };

                    const watchTicks = tick_list => {
                        ticks.push(tick_list);
                        const current_tick = ticks.length;
                        if (current_tick === tick_value) {
                            resolveAndExit();
                        }
                    };

                    const delayExecution = tick_list => watchTicks(tick_list);

                    if (Number(tick_value) <= 0) resolveAndExit();
                    this.$scope.ticksService.monitor({ symbol, callback: delayExecution });
                } catch (error) {
                    reject(new Error(`Failed to start tick monitoring: ${error.message}`));
                }
            });
        }
    };
