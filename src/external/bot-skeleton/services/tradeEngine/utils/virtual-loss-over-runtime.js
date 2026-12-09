import { createMirrorContractTracker, recordMirrorSettlement, registerMirrorPurchase } from './mirror-contract-tracker';

const newTracker = (symbol, barrier, enabled, threshold) => ({ symbol, barrier, enabled, threshold, state: 'VIRTUAL_OBSERVATION',
    consecutiveVirtualLosses: 0, virtualContracts: 0, virtualWins: 0, virtualLosses: 0,
    actualTrades: 0, actualWins: 0, actualLosses: 0, missedSignals: 0, contractId: null, remaining: 0, ignoreThroughEpoch: null });
const hasExitTime = contract => {
    const time = contract?.exit_spot_time ?? contract?.exit_tick_time ?? contract?.tick_stream?.[contract.tick_stream.length - 1]?.epoch;
    return time != null && time !== '' && Number.isInteger(Number(time));
};

/** Each market has its own Over 2 tracker; all markets share the session's contract and risk limits. */
export const createVirtualLossOverRuntime = ({ buy, refreshContract, journal, round = value => value,
    onStop = () => {}, onChange = () => {}, onPurchase = () => {}, onContractUpdate = () => {}, strategy }) => {
    const config = strategy.config;
    const writeJournal = event => { try { journal(event); } catch (_error) { /* Do not interrupt contract tracking. */ } };
    const tracker = createMirrorContractTracker();
    const markets = new Map(config.symbols.map(symbol => [symbol, { lastEpoch: null,
        trackers: [newTracker(symbol, 2, config.enableOver2, config.threshold2)] }]));
    const trackers = [...markets.values()].flatMap(market => market.trackers);
    const risk = { trackers, totalProfit: 0, actualTrades: 0, actualWins: 0, actualLosses: 0, consecutiveActualLosses: 0,
        stopped: false, stopReason: null };
    const initialStake = config.useSharedStake ? config.sharedStake : config.stake2;
    let nextStake = initialStake;
    const signals = [];
    const earlySettlements = new Map();
    let pending = 0;
    let submitted = 0;
    let enabled = true;
    let paused = false;
    let signalId = 0;

    const markStopped = reason => {
        if (!enabled) return false;
        enabled = false;
        risk.stopped = true;
        risk.stopReason = reason;
        return true;
    };
    const announceStop = reason => {
        writeJournal({ type: 'stop', reason, statistics: risk });
        onStop(reason);
    };
    const stop = reason => { if (markStopped(reason)) announceStop(reason); };
    const resetTracker = (item, epoch = null) => {
        item.state = 'RESETTING';
        item.consecutiveVirtualLosses = 0;
        item.remaining = config.virtualDuration;
        item.contractId = null;
        item.ignoreThroughEpoch = Number.isInteger(epoch) ? epoch : null;
        item.state = 'VIRTUAL_OBSERVATION';
    };
    const missed = (item, reason, epoch) => {
        item.missedSignals += 1;
        resetTracker(item, epoch);
        writeJournal({ type: 'missed', symbol: item.symbol, barrier: item.barrier, reason, marketTracker: item, statistics: risk });
    };
    const settlement = (contract, beforeDisplay = () => {}) => {
        const id = contract?.contract_id;
        const purchase = id == null ? null : tracker.active.get(String(id));
        if (!purchase) {
            if (pending && id != null && ['won', 'lost'].includes(contract?.status) &&
                contract.profit != null && contract.profit !== '' && Number.isFinite(Number(contract.profit)) &&
                contract.sell_price != null && contract.sell_price !== '' && Number.isFinite(Number(contract.sell_price)) && Number(contract.sell_price) >= 0) {
                const key = String(id);
                const previous = earlySettlements.get(key);
                if (earlySettlements.size >= 100 && !previous) earlySettlements.delete(earlySettlements.keys().next().value);
                if (!previous || previous.status !== contract.status || Number(previous.profit) !== Number(contract.profit) ||
                    Number(previous.sell_price) !== Number(contract.sell_price) || !hasExitTime(previous) || hasExitTime(contract)) {
                    earlySettlements.set(key, contract);
                }
            }
            return;
        }
        const outcome = recordMirrorSettlement(tracker, contract);
        const display = () => {
            try { beforeDisplay(); onContractUpdate(contract, purchase.signal); } catch (error) {
                writeJournal({ type: 'display_error', reason: error?.message || String(error), contractId: id });
            }
        };
        if (!outcome) { display(); return; }
        const market = markets.get(outcome.signal.symbol);
        const item = market?.trackers.find(candidate => candidate.barrier === outcome.signal.barrier);
        if (!item) {
            const reason = 'Unable to identify the settled market tracker';
            const notifyStop = markStopped(reason);
            display();
            if (notifyStop) announceStop(reason);
            onChange();
            return;
        }
        item.state = 'SETTLEMENT';
        if ((outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) {
            const reason = 'Invalid confirmed settlement; check the account before restarting';
            const notifyStop = markStopped(reason);
            display();
            if (notifyStop) announceStop(reason);
            onChange();
            return;
        }
        const total = round(risk.totalProfit + outcome.profit);
        if (!Number.isFinite(total)) {
            const reason = 'Invalid calculated session profit';
            const notifyStop = markStopped(reason);
            display();
            if (notifyStop) announceStop(reason);
            onChange();
            return;
        }
        risk.totalProfit = total;
        if (outcome.result === 'won') { item.actualWins += 1; risk.actualWins += 1; risk.consecutiveActualLosses = 0; }
        else { item.actualLosses += 1; risk.actualLosses += 1; risk.consecutiveActualLosses += 1; }
        const exit = outcome.exitTime == null || outcome.exitTime === '' ? null : Number(outcome.exitTime);
        resetTracker(item, Number.isInteger(exit) ? exit : market.lastEpoch);
        let reason = config.stopLoss > 0 && total <= -config.stopLoss ? 'Stop loss reached'
            : config.takeProfit > 0 && total >= config.takeProfit ? 'Take profit reached'
                : config.maxLosses > 0 && risk.consecutiveActualLosses >= config.maxLosses ? 'Maximum consecutive actual losses reached'
                    : config.maxTrades > 0 && submitted >= config.maxTrades && !pending && !tracker.active.size ? 'Maximum trades reached' : null;
        if (!reason && config.martingale > 1) {
            nextStake = outcome.result === 'won' ? initialStake : round(outcome.stake * config.martingale);
            if (!Number.isFinite(nextStake) || nextStake <= 0) reason = 'Invalid calculated martingale stake';
        }
        const notifyStop = reason ? markStopped(reason) : false;
        display();
        writeJournal({ type: 'settlement', ...outcome, totalProfit: total, marketTracker: item, statistics: risk });
        if (notifyStop) announceStop(reason);
        onChange();
    };
    const submit = (item, epoch, pipSize) => {
        const stake = config.martingale > 1 ? nextStake : initialStake;
        const signal = { tickIndex: ++signalId, barrier: item.barrier, symbol: item.symbol, contractType: 'DIGITOVER',
            duration: config.actualDuration, stake, timestamp: epoch, pipSize, status: 'submitted' };
        item.state = 'PURCHASING_CONTRACT';
        pending += 1;
        submitted += 1;
        signals.push(signal);
        if (signals.length > 1000) signals.shift();
        let request;
        try { request = buy({ barrier: item.barrier, stake, symbol: item.symbol, contractType: 'DIGITOVER', duration: config.actualDuration }); }
        catch (error) { request = Promise.reject(error); }
        writeJournal({ type: 'signal', ...signal, marketTracker: item, statistics: risk });
        Promise.resolve(request).then(response => {
            if (!registerMirrorPurchase(tracker, signal, response)) throw new Error('Invalid purchase confirmation');
            pending -= 1;
            signal.status = 'executed';
            signal.contractId = response.buy.contract_id;
            item.state = 'CONTRACT_ACTIVE';
            item.contractId = response.buy.contract_id;
            item.actualTrades += 1;
            risk.actualTrades += 1;
            const early = earlySettlements.get(String(item.contractId));
            earlySettlements.delete(String(item.contractId));
            const showPurchase = () => {
                try { onPurchase(response.buy, signal); } catch (error) {
                    writeJournal({ type: 'display_error', reason: error?.message || String(error), contractId: signal.contractId });
                }
                writeJournal({ type: 'purchase', signal, contractId: signal.contractId, stake: response.buy.buy_price,
                    duration: signal.duration, barrier: signal.barrier, marketTracker: item, statistics: risk });
            };
            if (early) settlement(early, showPurchase);
            else showPurchase();
            onChange();
            if (!tracker.active.has(String(signal.contractId))) return undefined;
            return Promise.resolve(refreshContract(signal.contractId)).then(result => settlement(result?.proposal_open_contract));
        }).catch(error => {
            if (signal.status === 'submitted') {
                pending -= 1;
                item.state = 'PURCHASE_UNCONFIRMED';
                writeJournal({ type: 'purchase_error', signal, reason: error?.error?.message || error?.message || String(error) });
                stop('Purchase was rejected or not confirmed; check account before restarting');
            } else if (!tracker.settled.has(String(signal.contractId)) && error?.code !== 'MIRROR_CONNECTION_INTERRUPTED') {
                stop('Could not confirm contract settlement; check account before restarting');
            }
            onChange();
        });
    };
    const tick = (digit, epoch, executable = true, symbol = config.symbol, _receivedAt, pipSize) => {
        const market = markets.get(symbol);
        if (!enabled || !market || !Number.isInteger(epoch) || !Number.isInteger(digit) || digit < 0 || digit > 9) return;
        market.lastEpoch = epoch;
        const item = market.trackers[0];
        if (!item.enabled || item.state !== 'VIRTUAL_OBSERVATION' || (item.ignoreThroughEpoch != null && epoch <= item.ignoreThroughEpoch)) return;
        item.ignoreThroughEpoch = null;
        if (!item.remaining) item.remaining = config.virtualDuration;
        item.remaining -= 1;
        if (item.remaining > 0) return;
        item.remaining = config.virtualDuration;
        item.virtualContracts += 1;
        if (digit > item.barrier) { item.virtualWins += 1; item.consecutiveVirtualLosses = 0; return; }
        item.virtualLosses += 1;
        item.consecutiveVirtualLosses += 1;
        if (item.consecutiveVirtualLosses < item.threshold) return;
        item.state = 'LOSS_THRESHOLD_REACHED';
        if (config.mode === 'VIRTUAL') {
            resetTracker(item, epoch);
            writeJournal({ type: 'virtual_signal', symbol: item.symbol, barrier: item.barrier, marketTracker: item, statistics: risk });
        } else if (!executable || paused) missed(item, 'Historical tick or connection recovery', epoch);
        else if (pending + tracker.active.size >= config.maxContracts ||
            (config.maxTrades > 0 && submitted >= config.maxTrades)) missed(item, 'Contract or session trade limit', epoch);
        else submit(item, epoch, pipSize);
    };
    const resetWindow = symbol => {
        const selected = symbol ? markets.get(symbol)?.trackers || [] : trackers;
        selected.forEach(item => { if (item.state === 'VIRTUAL_OBSERVATION') resetTracker(item); });
    };
    return { tick, settle: settlement, stop, pauseExecution: () => { paused = true; }, resumeExecution: () => { paused = false; },
        resetWindow, clearPendingTick: () => {}, staleBufferedAnalysisOnly: true, tracker, risk, signals,
        isEnabled: () => enabled, pendingBuys: () => pending, queuedSignals: () => 0 };
};
