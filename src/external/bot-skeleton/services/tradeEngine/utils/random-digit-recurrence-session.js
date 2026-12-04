import { createRdrsEngine, RDRS_STATES } from './random-digit-recurrence';
import { createMirrorDerivStream } from './mirror-deriv-stream';
import { mirrorContractForDisplay } from './mirror-contract-display';

const terminal = contract => contract && ['won', 'lost'].includes(contract.status) &&
    contract.profit != null && contract.profit !== '' && Number.isFinite(Number(contract.profit)) &&
    contract.sell_price != null && contract.sell_price !== '' && Number.isFinite(Number(contract.sell_price));

/** A session never retries an uncertain buy. It tracks confirmed contracts after stop. */
export const createRdrsSession = ({ getApi, getAccount, account, currency, symbol, settings, journal,
    onContract = () => {}, onStop = () => {}, onCleanup = () => {}, getExistingSubscription = () => null, round = value => value }) => {
    let stopped = false, cleaned = false, attached = false, attachVersion = 0, resolveFinished;
    let attachedApi = null, attachedConnection = null;
    let initialMarketTick = null, initialRecoveryTick = null;
    const finished = new Promise(resolve => { resolveFinished = resolve; });
    const pending = new Map(), early = new Map(), buys = new Map(), timers = new Map();
    const getCurrentApi = (requireAttached = false) => {
        const api = getApi();
        if (!api || getAccount() !== account || (requireAttached &&
            (!attached || api !== attachedApi || api.connection !== attachedConnection || api.connection?.readyState !== 1))) {
            const error = new Error('Account or connection changed'); error.code = 'RDRS_CONTEXT_CHANGED'; throw error;
        }
        return api;
    };
    const request = async (body, requireAttached = false) => {
        const response = await getCurrentApi(requireAttached).send(body);
        if (response?.error) { const error = new Error(response.error.message || 'Deriv request failed'); error.code = response.error.code; error.definitive = true; throw error; }
        return response;
    };
    const cleanup = () => {
        if (!stopped || cleaned || pending.size || engine.pendingCount()) return;
        cleaned = true; attachVersion++; stream.detach(); if (recoveryStream) recoveryStream.detach();
        timers.forEach(timer => clearTimeout(timer)); timers.clear(); onCleanup();
    };
    const stop = reason => {
        if (stopped) return;
        stopped = true; engine.stop(reason); resolveFinished(); onStop(reason); cleanup();
    };
    const stopForContextChange = () => {
        attached = false; attachedApi = null; attachedConnection = null;
        engine.pause(); engine.resetIncomplete();
        timers.forEach(timer => clearTimeout(timer)); timers.clear();
        stop('Account or connection changed; check open contracts and restart on the intended account');
    };
    const currentContextIsValid = () => {
        try { getCurrentApi(true); return true; } catch (_error) { stopForContextChange(); return false; }
    };
    const processContract = contract => {
        const id = contract?.contract_id;
        if (id == null) return;
        const item = buys.get(String(id));
        if (!item) {
            if (pending.size && terminal(contract)) {
                if (early.size >= 100) early.delete(early.keys().next().value);
                early.set(String(id), contract);
            }
            return;
        }
        try { onContract(mirrorContractForDisplay({ account, currency, buy: item.buy, signal: item.signal, contract })); }
        catch (error) { journal({ type: 'display_error', reason: error.message }); }
        if (!terminal(contract)) return;
        if (!engine.settle(id, { status: contract.status, payout: Number(contract.sell_price), profit: Number(contract.profit),
            expiryDigit: contract.exit_tick_display_value != null ? Number(String(contract.exit_tick_display_value).slice(-1)) : null })) {
            stop('Invalid contract settlement; check the account before restarting'); return;
        }
        buys.delete(String(id));
        const timer = timers.get(String(id)); if (timer) clearTimeout(timer); timers.delete(String(id));
        cleanup();
    };
    const monitor = id => {
        const key = String(id);
        if (!buys.has(key) || timers.has(key)) return;
        const check = async () => {
            timers.delete(key);
            if (!buys.has(key)) return;
            if (!attached) return;
            try {
                const response = await request({ proposal_open_contract: 1, contract_id: id }, true);
                processContract(response?.proposal_open_contract);
                if (buys.has(key)) timers.set(key, setTimeout(check, 5000));
            } catch (error) {
                if (error.code === 'RDRS_CONTEXT_CHANGED') { stopForContextChange(); return; }
                if (attached && error.definitive) stop('Unable to confirm contract settlement; check the account before restarting');
                if (buys.has(key) && attached) timers.set(key, setTimeout(check, 5000));
            }
        };
        timers.set(key, setTimeout(check, 5000));
    };
    const submit = signal => {
        const signalKey = String(signal.signalId);
        pending.set(signalKey, signal);
        let buyApi;
        try { buyApi = getCurrentApi(true); } catch (error) {
            // No request was sent, so this reservation can safely be released.
            pending.delete(signalKey);
            engine.reject(signal.reference, signal.signalId, 'Account or connection changed before purchase');
            stopForContextChange();
            cleanup(); return;
        }
        // Reserve the slot in the strategy before sending; never retry this request.
        let buyRequest;
        try {
            buyRequest = buyApi.send({ buy: '1', price: signal.stake, parameters: {
                amount: signal.stake, basis: 'stake', contract_type: signal.contractType || 'DIGITDIFF', currency,
                duration: signal.duration, duration_unit: 't', underlying_symbol: signal.symbol || symbol, barrier: String(signal.barrier),
            } });
        } catch (_error) {
            stop('Purchase outcome uncertain; check the account before restarting'); return;
        }
        Promise.resolve(buyRequest).then(response => {
            if (response?.error) {
                pending.delete(signalKey); engine.reject(signal.reference, signal.signalId, response.error.message || 'Purchase rejected');
                stop(`Purchase rejected${response.error.code ? ` (${response.error.code})` : ''}: ${response.error.message || 'Check the account and contract settings before restarting'}`);
                cleanup(); return;
            }
            const buy = response?.buy;
            if (buy?.contract_id == null || !Number.isFinite(Number(buy.buy_price)) || Number(buy.buy_price) <= 0 ||
                !engine.confirm(signal.reference, signal.signalId, buy.contract_id, buy.buy_price)) {
                stop('Purchase confirmation incomplete; check the account before restarting'); return;
            }
            pending.delete(signalKey);
            const displaySignal = { ...signal, symbol: signal.symbol || symbol };
            buys.set(String(buy.contract_id), { buy, signal: displaySignal });
            try { onContract(mirrorContractForDisplay({ account, currency, buy, signal: displaySignal, contract: { tick_count: signal.duration } })); }
            catch (error) { journal({ type: 'display_error', reason: error.message }); }
            const cached = early.get(String(buy.contract_id)); early.delete(String(buy.contract_id));
            if (cached) processContract(cached);
            if (buys.has(String(buy.contract_id))) monitor(buy.contract_id);
            cleanup();
        }).catch(error => {
            const code = error?.error?.code ?? error?.code;
            // Rejected promises can represent transport failures even when they carry a code.
            // Release the reservation only for an explicit, known broker rejection.
            const brokerRejection = /^(InvalidContract|InvalidAmount|InvalidStake|InputValidationFailed|ContractBuyValidationError|InsufficientBalance|RateLimit|InvalidToken)$/i.test(String(code || ''));
            if (error?.definitive || (error?.error?.code && brokerRejection)) {
                pending.delete(signalKey); engine.reject(signal.reference, signal.signalId, error?.error?.message || error?.message || 'Purchase rejected');
                stop(`Purchase rejected${code ? ` (${code})` : ''}: ${error?.error?.message || error?.message || 'Check the account and contract settings before restarting'}`);
                cleanup();
            } else stop('Purchase outcome uncertain; check the account before restarting');
        });
    };
    const engine = createRdrsEngine({ ...settings, underRecovery: Boolean(settings.recovery), virtual: false, round, onSignal: submit,
        onEvent: event => { journal(event); if (event.type === 'stop') stop(event.reason); } });
    const applyMarketTick = (digit, epoch) => {
        if (!engine.isRunning() || !currentContextIsValid()) return;
        engine.tick(digit, epoch);
        if (symbol === '1HZ75V') engine.recoveryTick(digit, epoch);
    };
    const runtime = {
        staleBufferedAnalysisOnly: true,
        tick: (digit, epoch, live) => {
            if (!live) { initialMarketTick = null; engine.resetIncomplete(); return; }
            if (!attached) initialMarketTick = { digit, epoch, receivedAt: Date.now() };
            else applyMarketTick(digit, epoch);
        },
        resetWindow: () => { initialMarketTick = null; engine.resetIncomplete(); },
        stop: reason => stop(reason), settle: processContract,
    };
    // Volatility indices have known intervals; other instruments can tick multiple
    // times per second or pause naturally, so their continuity cannot use that assumption.
    const interval = /^1HZ\d+V$/.test(symbol) ? 1 : /^R_\d+$/.test(symbol) ? 2 : null;
    const disconnected = () => {
        attachVersion++; attached = false; attachedApi = null; attachedConnection = null;
        initialMarketTick = null; initialRecoveryTick = null; engine.pause(); engine.resetIncomplete();
        timers.forEach(timer => clearTimeout(timer)); timers.clear();
        if (pending.size) stop('Connection lost during purchase; check the account before restarting');
        else journal({ type: 'connection_interrupted', reason: 'Waiting for account reconnection' });
    };
    const stream = createMirrorDerivStream({ runtime, getApi, symbol, getExistingSubscription: () => getExistingSubscription(symbol), tickInterval: interval,
        journal, monitorContracts: true, onDisconnect: disconnected });
    const recoveryRuntime = {
        staleBufferedAnalysisOnly: true,
        tick: (digit, epoch, live) => {
            if (!live) { initialRecoveryTick = null; engine.resetIncomplete(); return; }
            if (!attached) initialRecoveryTick = { digit, epoch, receivedAt: Date.now() };
            else if (engine.isRunning() && currentContextIsValid()) engine.recoveryTick(digit, epoch);
        },
        resetWindow: () => { initialRecoveryTick = null; engine.resetIncomplete(); }, stop, settle: processContract,
    };
    const recoveryStream = settings.recovery && symbol !== '1HZ75V' ? createMirrorDerivStream({
        runtime: recoveryRuntime, getApi, symbol: '1HZ75V', tickInterval: 1,
        getExistingSubscription: () => getExistingSubscription('1HZ75V'), journal, onDisconnect: disconnected,
    }) : null;
    const attach = async () => {
        if (cleaned || attached) return;
        const version = ++attachVersion;
        initialMarketTick = null; initialRecoveryTick = null;
        try {
            const api = getCurrentApi();
            const connection = api.connection;
            const availability = await request({ contracts_for: symbol });
            const contracts = availability?.contracts_for?.available;
            const supports = (available, type) => Array.isArray(available) && available.some(item => {
                if (item.contract_type !== type) return false;
                const min = /^(\d+)t$/.exec(item.min_contract_duration || '');
                const max = /^(\d+)t$/.exec(item.max_contract_duration || '');
                const duration = Number(settings.duration ?? 3);
                return min && max && Number(min[1]) <= duration && Number(max[1]) >= duration;
            });
            if (!supports(contracts, 'DIGITDIFF')) throw new Error('The selected market does not advertise Digit Differs for the configured tick duration');
            if (settings.recovery) {
                const recoveryContracts = symbol === '1HZ75V' ? contracts : (await request({ contracts_for: '1HZ75V' }))?.contracts_for?.available;
                if (!supports(recoveryContracts, 'DIGITUNDER')) throw new Error('Volatility 75 (1s) does not advertise Digit Under for the configured tick duration');
            }
            try {
                const monitoring = await request({ proposal_open_contract: 1, subscribe: 1 });
                if (!monitoring?.subscription?.id) throw new Error('Contract monitoring was not confirmed');
            } catch (error) { if ((error?.error?.code ?? error?.code) !== 'AlreadySubscribed') throw error; }
            for (const id of [...buys.keys()]) {
                const result = await request({ proposal_open_contract: 1, contract_id: Number(id) });
                processContract(result?.proposal_open_contract);
            }
            if (cleaned || version !== attachVersion) return;
            if (getCurrentApi() !== api || api.connection !== connection) throw new Error('Account or connection changed during startup');
            await stream.attach();
            if (cleaned || version !== attachVersion) return;
            if (recoveryStream) await recoveryStream.attach();
            if (cleaned || version !== attachVersion) return;
            if (getCurrentApi() !== api || api.connection !== connection) throw new Error('Account or connection changed during startup');
            attachedApi = api; attachedConnection = connection; attached = true;
            for (const id of buys.keys()) monitor(Number(id));
            if (!stopped) {
                engine.resume();
                // The subscription's most recent live tick may arrive before the
                // attach promise resolves. Use it once only while still fresh.
                const marketTick = initialMarketTick, recoveryTick = initialRecoveryTick;
                initialMarketTick = null; initialRecoveryTick = null;
                if (marketTick && Date.now() - marketTick.receivedAt < (interval ?? 1) * 1000)
                    applyMarketTick(marketTick.digit, marketTick.epoch);
                if (recoveryTick && Date.now() - recoveryTick.receivedAt < 1000 && engine.isRunning() && currentContextIsValid())
                    engine.recoveryTick(recoveryTick.digit, recoveryTick.epoch);
            }
        } catch (error) {
            if (version !== attachVersion || cleaned) return;
            stop(error.message || 'Unable to start Deriv session');
        }
    };
    return { engine, attach, stop, finished };
};
