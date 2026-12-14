import { isDemoAccount } from '@/utils/account-helpers';
import { mirrorContractForDisplay } from './mirror-contract-display';
import { createMirrorDerivStream } from './mirror-deriv-stream';
import { createMirrorRuntime } from './mirror-runtime';
import { attachMirrorStreams } from './mirror-subscription-pacing';
import { logConfirmedPurchase } from './purchase-journal';

const hasSettlement = contract => {
    const present = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
    return Boolean(contract && (contract.status === 'won' || contract.status === 'lost') &&
        present(contract.profit) && present(contract.sell_price) && Number(contract.sell_price) >= 0);
};

// The account-wide subscription belongs to the connection, not one bot run.
// Keeping it until the socket closes prevents a stopped run from canceling a
// later run's shared stream and avoids a new status request for every trade.
const sharedContractStreams = new WeakMap();

const ensureContractStream = (api, account, subscribe) => {
    // An API wrapper may survive a reconnect while its WebSocket is replaced.
    // A subscription belongs to the socket, not to the wrapper object.
    const connection = api.connection || api;
    let accounts = sharedContractStreams.get(connection);
    if (!accounts) { accounts = new Map(); sharedContractStreams.set(connection, accounts); }
    if (accounts.has(account)) return accounts.get(account);
    const pending = Promise.resolve().then(subscribe).then(response => {
        if (!response?.subscription?.id) throw new Error('Contract status subscription was not confirmed');
    }).catch(error => {
        const code = error?.error?.code ?? error?.code;
        if (code === 'AlreadySubscribed') {
            // An existing app-owned stream may later be forgotten by the app;
            // probe again on a subsequent run instead of caching its ownership.
            if (accounts.get(account) === pending) accounts.delete(account);
            return;
        }
        if (accounts.get(account) === pending) accounts.delete(account);
        throw error;
    });
    accounts.set(account, pending);
    return pending;
};

/** Connect the isolated mirror runtime to an authenticated Deriv session. */
export const createMirrorBotSession = ({ getApi, account, getAccount, getDemoStatus, currency, settings, journal, round, onStop, onCleanup = () => {}, onContract = () => {}, getExistingSubscription, getInitialTicks, getMarketName = symbol => symbol, strategy = null }) => {
    let ended = false;
    let cleaned = false;
    let attached = false;
    let attachedApi = null;
    let attachedConnection = null;
    let attachVersion = 0;
    const monitorAll = Boolean(strategy?.monitorAllContracts);
    const settlementMonitors = new Map();
    const contractSubscriptions = new Map();
    const confirmedBuys = new Map();
    let resolveStopped;
    const finished = new Promise(resolve => { resolveStopped = resolve; });
    let streams = [];

    const checkCleanup = () => {
        confirmedBuys.forEach((_buy, id) => {
            if (runtime.tracker.settled.has(id)) confirmedBuys.delete(id);
        });
        contractSubscriptions.forEach((entry, id) => {
            if (!runtime.tracker.settled.has(id)) return;
            contractSubscriptions.delete(id);
            if (getApi() === entry.api && entry.api.connection?.readyState === 1) {
                Promise.resolve(entry.api.send({ forget: entry.subscriptionId })).catch(() => {});
            }
        });
        if (!ended || cleaned || runtime.pendingBuys() || runtime.tracker.active.size) return;
        cleaned = true;
        streams.forEach(stream => stream.detach());
        onCleanup();
    };
    const request = body => {
        const api = getApi();
        if (!api || getAccount() !== account) return Promise.reject(new Error('The active account or connection changed'));
        if (strategy?.demoOnly && (!isDemoAccount(account) || (getDemoStatus && !getDemoStatus()))) {
            return Promise.reject(new Error('This bot can only trade on a demo account.'));
        }
        return api.send(body).then(response => {
            if (response?.error) {
                const error = new Error(response.error.message || 'Deriv request failed');
                error.code = response.error.code;
                throw error;
            }
            return response;
        });
    };

    // The account-wide stream handles normal settlements. This request is only
    // a fallback if a contract update is delayed or lost.
    const monitorContract = contractId => {
        const id = String(contractId);
        if (settlementMonitors.has(id)) return settlementMonitors.get(id).promise;
        const pollMs = Number.isFinite(strategy?.settlementPollMs) && strategy.settlementPollMs > 0
            ? strategy.settlementPollMs : 5000;
        let resolveMonitor;
        let rejectMonitor;
        const monitor = { timer: null, done: false };
        monitor.promise = new Promise((resolve, reject) => { resolveMonitor = resolve; rejectMonitor = reject; });
        const finish = (error, response) => {
            if (monitor.done) return;
            monitor.done = true;
            clearTimeout(monitor.timer);
            settlementMonitors.delete(id);
            if (error) rejectMonitor(error);
            else resolveMonitor(response);
        };
        monitor.finish = finish;
        const check = () => {
            const api = getApi();
            request({ proposal_open_contract: 1, contract_id: contractId }).then(response => {
                if (monitor.done) return;
                const contract = response?.proposal_open_contract;
                const signal = runtime.tracker.active.get(id)?.signal;
                if (hasSettlement(contract) && (!strategy?.isSettlementReady || strategy.isSettlementReady(contract, signal))) finish(null, response);
                else monitor.timer = setTimeout(check, pollMs);
            }).catch(error => {
                if (!attached || getApi() !== api || api?.connection?.readyState > 1) {
                    const interrupted = new Error('Connection interrupted while checking a confirmed contract');
                    interrupted.code = 'MIRROR_CONNECTION_INTERRUPTED';
                    finish(interrupted);
                } else finish(error);
            });
        };
        monitor.timer = setTimeout(check, pollMs);
        settlementMonitors.set(id, monitor);
        return monitor.promise;
    };
    const quoteAndBuyPair = async ({ signal, legs }) => {
        if (!Array.isArray(legs) || legs.length !== 2 || legs.some(leg => !leg || !Number.isFinite(Number(leg.stake)) || Number(leg.stake) <= 0 ||
            !['DIGITUNDER', 'DIGITOVER'].includes(leg.contractType) || !Number.isInteger(leg.barrier))) {
            const error = new Error('Invalid paired hedge request');
            error.code = 'MIRROR_SIGNAL_SKIPPED';
            throw error;
        }
        const skip = reason => {
            const error = new Error(reason);
            error.code = 'MIRROR_SIGNAL_SKIPPED';
            throw error;
        };
        let responses;
        try {
            responses = await Promise.all(legs.map(leg => request({ proposal: 1, amount: leg.stake, basis: 'stake', contract_type: leg.contractType,
                barrier: String(leg.barrier), currency, duration: 1, duration_unit: 't', underlying_symbol: signal.symbol })));
        } catch (error) {
            skip(error?.message || 'Unable to obtain both current hedge proposals');
        }
        const quotes = {};
        for (let index = 0; index < legs.length; index += 1) {
            const proposal = responses[index]?.proposal;
            const price = Number(proposal?.ask_price), payout = Number(proposal?.payout);
            if (!proposal?.id || !Number.isFinite(price) || price <= 0 || !Number.isFinite(payout) || payout <= 0) {
                skip('Invalid current hedge proposal');
            }
            quotes[legs[index].side] = { id: proposal.id, price, payout, dateStart: proposal.date_start ?? proposal.start_time ?? null };
        }
        if (!runtime?.isEnabled?.() || runtime?.isExecutionPaused?.() || (typeof signal.isFresh === 'function' && !signal.isFresh())) {
            skip('Signal expired while obtaining paired proposals');
        }
        const validation = typeof signal.validateQuotes === 'function' ? signal.validateQuotes(quotes) : { approved: true };
        if (validation === false || validation?.approved === false) skip(validation?.reason || 'Current proposal payouts do not support a positive expected value');
        // Both buys are dispatched only after both quotes have passed validation.
        // Results are retained independently so an unmatched execution can be
        // monitored and safety-stopped rather than silently retried.
        const purchases = await Promise.allSettled(legs.map(leg => request({ buy: quotes[leg.side].id, price: quotes[leg.side].price })));
        return { quotes, purchases };
    };
    let runtime;
    runtime = (strategy?.createRuntime || createMirrorRuntime)({ settings, journal, round, strategy, onChange: checkCleanup,
        onPurchase: (buy, signal) => {
            confirmedBuys.set(String(buy.contract_id), buy);
            try {
                const contractType = signal.contractType || 'DIGITDIFF';
                logConfirmedPurchase(buy, { contractType, market: getMarketName(signal.symbol || '1HZ75V'),
                    barrier: ['DIGITDIFF', 'DIGITOVER', 'DIGITUNDER'].includes(contractType) ? signal.barrier : undefined,
                    duration: signal.duration || 1, durationUnit: signal.durationUnit || 't' });
            } catch (_) { /* Contract display and monitoring must continue. */ }
            onContract(mirrorContractForDisplay({ account, currency, buy, signal }));
        },
        onContractUpdate: (contract, signal) => {
            if (monitorAll && hasSettlement(contract) && (!strategy?.isSettlementReady || strategy.isSettlementReady(contract, signal))) {
                settlementMonitors.get(String(contract.contract_id))?.finish(null, { proposal_open_contract: contract });
            }
            const buy = confirmedBuys.get(String(contract.contract_id));
            if (buy) onContract(mirrorContractForDisplay({ account, currency, buy, signal, contract }));
        },
        buy: ({ barrier, stake, symbol = '1HZ75V', contractType = 'DIGITDIFF', duration = 1, durationUnit = 't', signal }) => {
            if (strategy?.preparePurchase) {
                return (async () => {
                    let proposal;
                    try { proposal = await strategy.preparePurchase({ signal, stake, symbol, duration, durationUnit, currency, request }); }
                    catch (error) {
                        const skipped = new Error(error?.message || 'Unable to obtain current proposals');
                        skipped.code = 'MIRROR_SIGNAL_SKIPPED';
                        throw skipped;
                    }
                    if (!runtime.isEnabled() || runtime.isExecutionPaused() || !strategy.isSignalFresh(signal)) {
                        strategy.onStaleSignal?.();
                        const skipped = new Error('Signal expired while obtaining proposals');
                        skipped.code = 'MIRROR_SIGNAL_SKIPPED';
                        throw skipped;
                    }
                    signal.contractType = proposal.contractType;
                    return request({ buy: proposal.id, price: proposal.price });
                })();
            }
            return request({ buy: '1', price: stake, parameters: {
                amount: stake, basis: 'stake', contract_type: contractType, currency,
                duration, duration_unit: durationUnit, underlying_symbol: symbol,
                ...(['DIGITDIFF', 'DIGITOVER', 'DIGITUNDER'].includes(contractType) ? { barrier: String(barrier) } : {}),
            } });
        },
        buyPair: quoteAndBuyPair,
        refreshContract: async contractId => {
            if (monitorAll) return monitorContract(contractId);
            const api = getApi();
            let response;
            try {
                response = await request({ proposal_open_contract: 1, contract_id: contractId, subscribe: 1 });
            } catch (error) {
                if (!attached || getApi() !== api || api?.connection?.readyState > 1) {
                    const interrupted = new Error('Connection interrupted while checking a confirmed contract');
                    interrupted.code = 'MIRROR_CONNECTION_INTERRUPTED';
                    throw interrupted;
                }
                throw error;
            }
            if (response?.subscription?.id) contractSubscriptions.set(String(contractId), { api, subscriptionId: response.subscription.id });
            checkCleanup();
            return response;
        },
        onStop: reason => {
            ended = true;
            resolveStopped();
            onStop(reason);
            checkCleanup();
        },
    });
    if (monitorAll) runtime.pauseExecution();
    const symbols = strategy?.multiMarket ? settings.symbols : ['1HZ75V'];
    const onDisconnect = () => {
        if (!attached) return;
        attachVersion += 1;
        attached = false;
        runtime.pauseExecution();
        runtime.clearPendingTick?.();
        if (strategy?.resetOnUnverifiableDisconnect) {
            symbols.filter(symbol => strategy.tickInterval?.(symbol) === null).forEach(symbol => {
                runtime.resetWindow(symbol);
                journal({ type: 'countdown_reset', symbol,
                    reason: 'The market has no fixed tick interval; missed ticks cannot be reconstructed after a disconnect.' });
            });
        }
        contractSubscriptions.clear();
        settlementMonitors.forEach(monitor => {
            const interrupted = new Error('Connection interrupted while checking a confirmed contract');
            interrupted.code = 'MIRROR_CONNECTION_INTERRUPTED';
            monitor.finish(interrupted);
        });
        if (runtime.pendingBuys()) runtime.stop('Connection lost while a purchase was unconfirmed');
        else if (strategy?.autoReconnect === false) runtime.stop('Connection interrupted; automatic reconnection disabled');
    };
    streams = symbols.map((symbol, index) => {
        const marketRuntime = strategy?.multiMarket ? {
            ...runtime,
            tick: (digit, epoch, live, receivedAt, pipSize, quote) => runtime.tick(digit, epoch, live, symbol, receivedAt, pipSize, quote),
            resetWindow: () => runtime.resetWindow(symbol),
            clearPendingTick: (_unused, receivedAt) => runtime.clearPendingTick(symbol, receivedAt),
        } : runtime;
        return createMirrorDerivStream({ runtime: marketRuntime, getApi,
            journal: strategy?.multiMarket ? event => journal({ ...event, symbol }) : journal,
            getExistingSubscription: () => getExistingSubscription?.(symbol),
            getInitialTicks: () => getInitialTicks?.(symbol) || [], symbol,
            initialHistoryTicks: strategy?.initialHistoryTicks || 0,
            latestHistory: Boolean(strategy?.latestHistory),
            historyPageSize: strategy?.historyPageSize || 0,
            historyRetryAttempts: strategy?.historyRetryAttempts || 1,
            abortOnHistoryFailure: Boolean(strategy?.abortOnHistoryFailure),
            requireConsecutiveInitialHistory: Boolean(strategy?.requireConsecutiveInitialHistory),
            initialCachedTicks: strategy?.initialCachedTicks ?? 2, tickInterval: strategy?.tickInterval?.(symbol),
            discardTicksOnDisconnect: Boolean(strategy?.resetOnUnverifiableDisconnect && strategy?.tickInterval?.(symbol) === null),
            capturePrecision: Boolean(strategy?.capturePrecision),
            requireFirstTick: Boolean(strategy?.waitForAllMarkets), monitorContracts: index === 0, onDisconnect });
    });

    const attach = async () => {
        if (cleaned) return;
        if (getAccount() !== account) {
            // Reauthorization can invalidate the account-wide subscription
            // without replacing the socket. Recheck it if this account returns.
            const api = getApi();
            const connection = api?.connection || api;
            if (connection) sharedContractStreams.get(connection)?.delete(account);
            runtime.stop('The active account changed');
            // The same socket may be re-authorized for another account. Treat
            // the prior attachment as interrupted so confirmed trades can be
            // reconciled if their original account is later restored.
            if (!cleaned) streams.forEach(stream => stream.interrupt?.());
            onDisconnect();
            return;
        }
        const api = getApi();
        const connection = api?.connection || api;
        if (attached && attachedApi === api && attachedConnection === connection) return;
        if (attached) {
            const purchaseWasPending = runtime.pendingBuys() > 0;
            streams.forEach(stream => stream.interrupt?.());
            onDisconnect();
            if (cleaned || purchaseWasPending) return;
        }
        attached = true;
        attachedApi = api;
        attachedConnection = connection;
        const version = ++attachVersion;
        try {
            // Reconcile already-confirmed contracts before accepting new ticks.
            const reconnectingContracts = [...runtime.tracker.active.values()];
            await Promise.all(reconnectingContracts.map(async contract => {
                const response = await request({ proposal_open_contract: 1, contract_id: contract.contract_id });
                runtime.settle(response?.proposal_open_contract);
            }));
            if (cleaned || version !== attachVersion) return;
            // Establish settlement monitoring before processing the initial
            // history and live ticks, so a fresh signal can be sent immediately.
            if (monitorAll && (strategy?.initialHistoryTicks || strategy?.multiMarket)) {
                const api = getApi();
                await ensureContractStream(api, account, () => request({ proposal_open_contract: 1, subscribe: 1 }));
                if (cleaned || version !== attachVersion) return;
                // Strategies with independent markets can trade as each stream
                // becomes ready. Dependent recovery feeds must all be ready first.
                if (!strategy?.waitForAllMarkets) runtime.resumeExecution();
            }
            if (strategy?.multiMarket && streams.length > 5) {
                await attachMirrorStreams({ streams, symbols, isCurrent: () => !cleaned && version === attachVersion, journal });
            } else {
                await Promise.all(streams.map(stream => stream.attach()));
            }
            if (cleaned || version !== attachVersion) return;
            await Promise.all(streams.map(stream => stream.whenReady?.()));
            if (cleaned || version !== attachVersion) return;
            if (monitorAll) {
                const api = getApi();
                await ensureContractStream(api, account, () => request({ proposal_open_contract: 1, subscribe: 1 }));
                if (cleaned || version !== attachVersion) return;
                reconnectingContracts.filter(contract => runtime.tracker.active.has(String(contract.contract_id))).forEach(contract => {
                    monitorContract(contract.contract_id).then(response => runtime.settle(response?.proposal_open_contract)).catch(error => {
                        if (error?.code !== 'MIRROR_CONNECTION_INTERRUPTED' && runtime.tracker.active.has(String(contract.contract_id))) {
                            runtime.stop('Could not confirm contract settlement; check account before restarting');
                        }
                    });
                });
                runtime.resumeExecution();
                return;
            }
            // Restore each tracked contract subscription when the API connection changes.
            await Promise.all(reconnectingContracts.filter(contract =>
                runtime.tracker.active.has(String(contract.contract_id))
            ).map(async contract => {
                const response = await request({ proposal_open_contract: 1, contract_id: contract.contract_id, subscribe: 1 });
                if (response?.subscription?.id) contractSubscriptions.set(String(contract.contract_id), { api: getApi(), subscriptionId: response.subscription.id });
                runtime.settle(response?.proposal_open_contract);
                checkCleanup();
            }));
            if (!cleaned && version === attachVersion) runtime.resumeExecution();
        } catch (error) {
            if (cleaned || version !== attachVersion) return;
            attached = false;
            runtime.stop(`Unable to restore the Deriv stream: ${error.message}`);
        }
    };
    const stop = reason => runtime.stop(reason || 'Stopped by user');
    return { attach, stop, finished, runtime, isCleaned: () => cleaned };
};
