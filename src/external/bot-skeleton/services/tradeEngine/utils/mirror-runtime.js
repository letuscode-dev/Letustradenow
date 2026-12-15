import { createMirrorContractTracker, recordMirrorSettlement, registerMirrorPurchase } from './mirror-contract-tracker';
import { applyTradingControls, normalizeTradingControls } from './trading-controls';

/** Core runtime: transport supplies ordered live ticks, a direct buy, and settlement messages. */
export const createMirrorRuntime = ({ settings, buy, refreshContract, journal: writeJournal, round = value => value, onStop = () => {}, onChange = () => {}, onPurchase = () => {}, onContractUpdate = () => {}, strategy = null }) => {
    if (!strategy) throw new Error('A trading strategy is required.');
    const risk = strategy.createRisk(settings);
    const controls = normalizeTradingControls(settings);
    const journal = event => {
        if (strategy?.deferProgressStatistics && event.type === 'matrix_progress' && event.statistics == null) {
            const progress = { ...event };
            Object.defineProperty(progress, 'statistics', { enumerable: true, get: () => strategy.statistics(risk, detector) });
            return writeJournal(progress);
        }
        return writeJournal(strategy?.statistics ? { ...event, statistics: event.statistics ?? strategy.statistics(risk, detector) } : event);
    };
    const detector = strategy.createDetector();
    const tracker = createMirrorContractTracker();
    // Journal entries are persisted separately; keep only a bounded recent
    // diagnostic sample in memory during long multi-market sessions.
    const signals = [];
    const maxRecentSignals = 1000;
    const waitingSignals = [];
    const executionOrder = [];
    const settledOutcomes = new Map();
    const earlySettlements = new Map();
    const incompleteSettlements = new Set();
    let nextSettlementIndex = 0;
    let enabled = true;
    let executionPaused = false;
    let pendingBuys = 0;
    let latestBusyTick = null;
    let progressTimer = null, pendingProgress = null;
    const latestBusyTicksByMarket = new Map();
    let busyTickSequence = 0;

    const stop = reason => {
        if (!enabled) return;
        enabled = false;
        if (progressTimer !== null) clearTimeout(progressTimer);
        progressTimer = null;
        pendingProgress = null;
        latestBusyTick = null;
        latestBusyTicksByMarket.clear();
        while (waitingSignals.length) {
            const signal = waitingSignals.shift();
            signal.status = 'restricted';
            signal.reason = `Bot stopped: ${reason}`;
            journal({ type: 'signal', ...signal });
        }
        journal({ type: 'stop', reason });
        onStop(reason);
    };

    const flushSettlements = deferredEvents => {
        const emit = event => deferredEvents ? deferredEvents.push(event) : journal(event);
        while (nextSettlementIndex < executionOrder.length) {
            const signal = executionOrder[nextSettlementIndex];
            if (signal.status === 'skipped') { nextSettlementIndex += 1; continue; }
            if (signal.status === 'unconfirmed') {
                emit({ type: 'settlement_order_incomplete', signal, reason: 'Purchase was rejected or its outcome is unknown; subsequent confirmed results are still recorded.' });
                nextSettlementIndex += 1;
                continue;
            }
            if (!settledOutcomes.has(signal.tickIndex)) break;
            const key = executionOrder[nextSettlementIndex++].tickIndex;
            const outcome = settledOutcomes.get(key);
            settledOutcomes.delete(key);
            try {
                const previousStake = Number(outcome.stake ?? outcome.signal?.stake ?? risk.stake);
                strategy.applySettlement(risk, outcome, round);
                applyTradingControls(risk, outcome, round, controls, previousStake);
                strategy?.onSettlement?.(detector, risk, outcome);
                emit({ type: 'settlement', ...outcome, inARow: risk.inARow, lossCount: risk.lossCount,
                    totalLoss: risk.totalLoss, totalProfit: risk.totalProfit, nextStake: risk.stake });
                if (risk.stopped) {
                    if (deferredEvents) return risk.stopReason;
                    stop(risk.stopReason);
                }
            } catch (error) {
                emit({ type: 'settlement_error', contractId: outcome.contract_id, reason: error.message });
                if (deferredEvents) return 'Unable to process a confirmed settlement';
                stop('Unable to process a confirmed settlement');
                return;
            }
        }
    };

    const settle = (contract, beforeDisplay = () => {}) => {
        const id = contract?.contract_id;
        const purchase = id === null || id === undefined ? null : tracker.active.get(String(id));
        if (!purchase) {
            const hasAmount = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
            if (strategy?.bufferEarlySettlements && pendingBuys && id != null &&
                (contract?.status === 'won' || contract?.status === 'lost') &&
                hasAmount(contract.profit) && hasAmount(contract.sell_price) && Number(contract.sell_price) >= 0) {
                const key = String(id);
                const previous = earlySettlements.get(key);
                const signal = executionOrder[executionOrder.length - 1];
                // A later, less complete update must not erase an exit digit
                // already received before the purchase confirmation.
                if (!previous || previous.status !== contract.status || Number(previous.profit) !== Number(contract.profit) ||
                    Number(previous.sell_price) !== Number(contract.sell_price) || !strategy?.isSettlementReady || !strategy.isSettlementReady(previous, signal) ||
                    strategy.isSettlementReady(contract, signal)) {
                    if (!previous && earlySettlements.size >= 100) earlySettlements.delete(earlySettlements.keys().next().value);
                    earlySettlements.set(key, contract);
                }
            }
            return;
        }
        const updateDisplay = () => {
            try {
                beforeDisplay();
                onContractUpdate(contract, purchase.signal);
            } catch (error) {
                journal({ type: 'display_error', contractId: id, reason: error?.message || String(error) });
            }
        };
        if (!strategy?.prioritizeExecution) updateDisplay();
        // Some strategies need additional contract fields before they can
        // classify a settlement; keep the contract locked until those arrive.
        const ready = !strategy?.isSettlementReady || strategy.isSettlementReady(contract, purchase.signal);
        if (!ready && (contract.status === 'won' || contract.status === 'lost') && !incompleteSettlements.has(String(id))) {
            incompleteSettlements.add(String(id));
            journal({ type: 'settlement_details_pending', contractId: id, reason: 'Waiting for the actual settlement digit.' });
        }
        const outcome = ready ? recordMirrorSettlement(tracker, contract) : null;
        if (!outcome) {
            if (strategy?.prioritizeExecution) updateDisplay();
            return;
        }
        if (strategy?.getSettlementDigit) outcome.settlementDigit = strategy.getSettlementDigit(contract, purchase.signal);
        incompleteSettlements.delete(String(id));
        settledOutcomes.set(outcome.signal.tickIndex, outcome);
        const deferredEvents = strategy?.prioritizeExecution ? [] : null;
        if (executionOrder[nextSettlementIndex]?.tickIndex !== outcome.signal.tickIndex) {
            const event = { type: 'settlement_pending_order', ...outcome,
                reason: 'An earlier purchase has not settled; risk totals will update in purchase order.' };
            if (deferredEvents) deferredEvents.push(event);
            else journal(event);
        }
        const stopReason = flushSettlements(deferredEvents);
        // Settled entries are no longer needed for ordering. Periodic compaction
        // keeps long-running sessions from retaining every past purchase.
        if (nextSettlementIndex >= 256) {
            executionOrder.splice(0, nextSettlementIndex);
            nextSettlementIndex = 0;
        }
        if (!stopReason && enabled && !executionPaused && strategy?.afterSettlement) {
            try {
                const next = strategy.afterSettlement(detector, risk, outcome);
                if (next) waitingSignals.push(makeSignal(next, next.timestamp ?? outcome.signal.timestamp, next.symbol || outcome.signal.symbol));
            } catch (error) {
                journal({ type: 'settlement_error', contractId: id, reason: error?.message || String(error) });
                stop('Unable to prepare recovery after settlement');
            }
        }
        if (deferredEvents) {
            const finishSettlement = () => {
                updateDisplay();
                deferredEvents.forEach(journal);
                if (stopReason) stop(stopReason);
                onChange();
            };
            if (stopReason) finishSettlement();
            else submitNext(finishSettlement);
            return;
        }
        onChange();
        submitNext();
    };

    const submitNext = (afterRequest = () => {}) => {
        if (!enabled || executionPaused || pendingBuys || tracker.active.size ||
            nextSettlementIndex < executionOrder.length) {
            afterRequest();
            return;
        }
        if (!waitingSignals.length && strategy?.reuseLatestBusyTickByMarket && latestBusyTicksByMarket.size) {
            const now = Date.now();
            let latest = null;
            latestBusyTicksByMarket.forEach(candidate => {
                const age = now - candidate.receivedAt;
                const maxAge = strategy.latestTickMaxAgeMs?.(candidate.symbol);
                if (age >= 0 && Number.isFinite(maxAge) && age < maxAge &&
                    (!latest || candidate.sequence > latest.sequence)) latest = candidate;
            });
            // A signal can only be used once. Other markets will be checked
            // again on their next tick while this new contract is pending.
            latestBusyTicksByMarket.clear();
            if (latest) waitingSignals.push(makeSignal(latest.pattern, latest.timestamp, latest.symbol));
        }
        if (!waitingSignals.length && latestBusyTick) {
            const latest = latestBusyTick;
            latestBusyTick = null;
            const age = Date.now() - latest.receivedAt;
            const maxAge = strategy?.latestTickMaxAgeMs?.(latest.symbol);
            if (age >= 0 && Number.isFinite(maxAge) && age < maxAge) {
                waitingSignals.push(makeSignal(latest.pattern, latest.timestamp, latest.symbol));
            }
        }
        if (!waitingSignals.length) {
            afterRequest();
            return;
        }
        const signal = waitingSignals.shift();
        signal.stake = risk.stake;
        signal.status = 'submitted';
        delete signal.reason;
        executionOrder.push(signal);
        pendingBuys += 1;
        let purchasePending = true;
        const finishPurchase = (deferChange = false) => {
            if (!purchasePending) return;
            purchasePending = false;
            pendingBuys -= 1;
            if (!deferChange) {
                onChange();
                submitNext();
            }
        };
        let request;
        try {
            request = buy({ barrier: signal.barrier, stake: signal.stake, ...(strategy?.multiMarket ? { symbol: signal.symbol } : {}), ...(signal.contractType ? { contractType: signal.contractType } : {}), ...(signal.duration ? { duration: signal.duration } : {}), ...(signal.durationUnit ? { durationUnit: signal.durationUnit } : {}), ...(strategy?.preparePurchase ? { signal } : {}) });
        } catch (error) {
            request = Promise.reject(error);
        }
        // Send the next eligible buy before updating the display or writing the journal.
        afterRequest();
        if (!strategy?.suppressSubmittedSignalJournal) journal({ type: 'signal', ...signal });
        Promise.resolve(request).then(response => {
            if (response?.buy?.contract_id !== undefined && response?.buy?.contract_id !== null) {
                signal.contractId = response.buy.contract_id;
            }
            if (!registerMirrorPurchase(tracker, signal, response)) throw new Error('Invalid purchase confirmation');
            signal.status = 'executed';
            if (strategy?.recordPurchase) {
                signal.executed = true;
                strategy.recordPurchase(risk, signal);
            }
            const purchaseEvent = { type: 'purchase', signal, contractId: signal.contractId, stake: response.buy.buy_price,
                quotedPayout: response.buy.payout ?? null,
                barrier: signal.barrier, duration: signal.duration || 1, entryTimestamp: response.buy.start_time ?? response.buy.purchase_time ?? null,
                confirmed: true };
            if (strategy?.reportPurchaseBeforeSettlement && strategy.statistics) purchaseEvent.statistics = strategy.statistics(risk, detector);
            const earlySettlement = earlySettlements.get(String(signal.contractId));
            const displayPurchase = () => {
                try {
                    onPurchase(response.buy, signal);
                } catch (error) {
                    journal({ type: 'display_error', contractId: signal.contractId, reason: error?.message || String(error) });
                }
                if (earlySettlement && strategy?.reportPurchaseBeforeSettlement) journal(purchaseEvent);
            };
            earlySettlements.delete(String(signal.contractId));
            // The buy is confirmed and tracked now. Release the pending-buy
            // lock before display callbacks, which may synchronously deliver a
            // settlement and permit the next order.
            finishPurchase(true);
            if (earlySettlement && strategy?.prioritizeExecution) {
                // A terminal update can precede the buy response. Confirm the buy,
                // apply that result, and send any recovery before display work.
                settle(earlySettlement, displayPurchase);
            } else {
                displayPurchase();
                if (earlySettlement) settle(earlySettlement);
                onChange();
                submitNext();
            }
            if (!(earlySettlement && strategy?.reportPurchaseBeforeSettlement)) journal(purchaseEvent);
            if (tracker.settled.has(String(signal.contractId))) return;
            return Promise.resolve(refreshContract(signal.contractId)).then(result => settle(result?.proposal_open_contract));
        }).catch(error => {
            if (signal.status === 'executed') {
                journal({ type: 'settlement_check_error', contractId: signal.contractId, reason: error?.message || String(error) });
                if (!tracker.settled.has(String(signal.contractId)) && error?.code !== 'MIRROR_CONNECTION_INTERRUPTED') {
                    stop('Could not confirm contract settlement; check account before restarting');
                }
            } else if (error?.code === 'MIRROR_SIGNAL_SKIPPED') {
                earlySettlements.clear();
                signal.status = 'skipped';
                signal.reason = error.message;
                strategy?.recordSkip?.(risk);
                journal({ type: 'signal', ...signal });
                flushSettlements();
            } else {
                earlySettlements.clear();
                signal.status = 'unconfirmed';
                strategy?.recordUnconfirmed?.(risk);
                signal.reason = error?.error?.message || error?.message || String(error);
                journal({ type: 'purchase_error', signal, reason: signal.reason });
                stop('Purchase was rejected or not confirmed; check account before restarting');
                flushSettlements();
            }
        }).finally(finishPurchase);
    };

    const makeSignal = (pattern, timestamp, symbol) => {
        const signal = { ...pattern, timestamp, symbol: pattern.symbol || symbol,
            status: 'detected' };
        // Formatting is for display and journaling. Defer it until the signal
        // is read so an eligible purchase can be sent first.
        Object.defineProperty(signal, 'pattern', {
            enumerable: true,
            configurable: true,
            get() {
                let description;
                try {
                    description = strategy?.formatPattern ? strategy.formatPattern(pattern) : `Digit Differs ${pattern.barrier}`;
                } catch (_) {
                    description = `Digit ${pattern.contractType || 'Differs'} ${pattern.barrier}`;
                }
                Object.defineProperty(signal, 'pattern', { value: description, writable: true, enumerable: true, configurable: true });
                return description;
            },
        });
        if (strategy?.statistics) signal.market = strategy.signalMarket?.(signal.symbol) ?? 'Volatility 75 (1s)';
        signals.push(signal);
        if (signals.length > maxRecentSignals) signals.shift();
        return signal;
    };

    const tick = (digit, timestamp, executable = true, symbol = '1HZ75V', receivedAt, pipSize = null, quote) => {
        if (!enabled) return;
        // Live stream ticks carry their arrival time even when buffered and
        // analysis-only. Recovered history has no live arrival time.
        const observedLive = receivedAt != null;
        if (receivedAt === undefined) receivedAt = Date.now();
        const available = !executionPaused && !pendingBuys && !tracker.active.size && nextSettlementIndex >= executionOrder.length;
        const result = strategy.evaluate(detector, digit, risk, symbol, timestamp, executable, available, receivedAt, pipSize, observedLive, quote);
        const pattern = Array.isArray(result) ? result[0] : result;
        if (strategy?.reuseLatestBusyTickByMarket) {
            // A newer tick invalidates any pending signal for that market,
            // even when the newer tick no longer satisfies the rule.
            latestBusyTicksByMarket.delete(symbol);
            if (!executionPaused && !available && executable && pattern && pattern.entryPassed !== false) {
                latestBusyTicksByMarket.set(symbol, { pattern, timestamp, symbol, receivedAt, sequence: ++busyTickSequence });
            }
            if (!available || !executable) return;
        }
        if (strategy?.reuseLatestBusyTick) {
            latestBusyTick = !executionPaused && !available && executable && pattern
                ? { pattern, timestamp, symbol, receivedAt } : null;
            if (!available || !executable) return;
        }
        if (Array.isArray(result)) result.forEach(currentPattern => processPattern(currentPattern, timestamp, executable, symbol));
        else if (pattern) processPattern(pattern, timestamp, executable, symbol);
        const progress = strategy?.progressEvent?.(detector, risk, { digit, timestamp, executable, available, symbol, observedLive });
        if (progress && strategy?.coalesceProgressEvents) {
            pendingProgress = progress;
            if (progressTimer === null) progressTimer = setTimeout(() => {
                progressTimer = null;
                const latest = pendingProgress;
                pendingProgress = null;
                if (enabled && latest) journal(latest);
            }, Number.isFinite(strategy?.progressIntervalMs) && strategy.progressIntervalMs > 0 ? strategy.progressIntervalMs : 0);
        } else if (progress) journal(progress);
    };

    const processPattern = (pattern, timestamp, executable, symbol) => {
        if (!enabled || !pattern) return;
        strategy?.recordEvaluation?.(risk);
        const signal = makeSignal(pattern, timestamp, symbol);
        if (pattern.entryPassed === false) {
            signal.status = 'skipped';
            strategy?.recordSkip?.(risk);
            journal({ type: 'signal', ...signal });
            return;
        }
        if (!executable) {
            signal.status = 'restricted';
            signal.reason = strategy?.staleBufferedAnalysisOnly ? 'Recovered or buffered historical tick' : 'Recovered historical tick';
            strategy?.recordSkip?.(risk);
            journal({ type: 'signal', ...signal });
            return;
        }
        if (strategy?.skipBusySignals && (executionPaused || pendingBuys || tracker.active.size ||
            nextSettlementIndex < executionOrder.length)) {
            signal.status = 'skipped';
            signal.reason = executionPaused ? (strategy?.multiMarket ? 'Waiting for market subscriptions or connection recovery' : 'Waiting for connection recovery') : 'Previous contract is not settled';
            strategy.recordSkip(risk);
            journal({ type: 'signal', ...signal });
            return;
        }
        signal.status = 'queued';
        waitingSignals.push(signal);
        submitNext();
        if (signal.status === 'queued') {
            signal.reason = executionPaused ? 'Waiting for connection recovery' : 'Waiting for the previous contract to settle';
            journal({ type: 'signal', ...signal });
        }
    };

    const pauseExecution = () => { executionPaused = true; latestBusyTick = null; latestBusyTicksByMarket.clear(); };
    const resumeExecution = () => { executionPaused = false; submitNext(); };

    return { tick, settle, stop, pauseExecution, resumeExecution,
        staleBufferedAnalysisOnly: Boolean(strategy?.staleBufferedAnalysisOnly), captureQuote: Boolean(strategy?.captureQuote),
        resetWindow: symbol => {
            if (symbol) latestBusyTicksByMarket.delete(symbol);
            else latestBusyTicksByMarket.clear();
            strategy.reset(detector, symbol);
        }, clearPendingTick: (symbol, receivedAt) => {
            latestBusyTick = null;
            if (symbol) latestBusyTicksByMarket.delete(symbol);
            else latestBusyTicksByMarket.clear();
            strategy?.invalidateLiveTick?.(detector, symbol, receivedAt);
        }, risk, tracker, signals,
        isEnabled: () => enabled, isExecutionPaused: () => executionPaused, pendingBuys: () => pendingBuys, queuedSignals: () => waitingSignals.length };
};
