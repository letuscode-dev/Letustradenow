import { createMirrorContractTracker, recordMirrorSettlement, registerMirrorPurchase } from './mirror-contract-tracker';

// Kept local so the strategy factory can load this runtime without an ES-module
// cycle. The public factory exports the same names and contract mapping.
const LOWER_ZONE = 'lower';
const UPPER_ZONE = 'upper';
const DANGER_ZONE = 'danger';
const REVERSAL = 'reversal';
const CONTINUATION = 'continuation';
const AUTOMATIC = 'automatic';
const ZONES = [LOWER_ZONE, UPPER_ZONE];
const STRATEGIES = [REVERSAL, CONTINUATION];

const finite = value => Number.isFinite(Number(value));
const amount = value => finite(value) ? Number(value) : null;
const round = value => Math.round((value + Number.EPSILON) * 10000) / 10000;
const roundStake = value => Math.round((value + Number.EPSILON) * 100) / 100;
const digitZone = digit => digit <= 3 ? LOWER_ZONE : digit >= 6 ? UPPER_ZONE : DANGER_ZONE;
const hedgeLegsFor = ({ zone, strategy, totalStake, hedgeAllocation }) => {
    const primaryUnder = strategy === CONTINUATION ? zone === LOWER_ZONE : zone === UPPER_ZONE;
    const primary = roundStake(totalStake * hedgeAllocation / 100);
    const secondary = roundStake(totalStake - primary);
    return [{ side: 'under', contractType: 'DIGITUNDER', barrier: 4, stake: primaryUnder ? primary : secondary },
        { side: 'over', contractType: 'DIGITOVER', barrier: 5, stake: primaryUnder ? secondary : primary }];
};

const newRecord = () => ({
    actualHedges: 0, wins: 0, losses: 0, draws: 0, netProfit: 0, totalPayout: 0, totalStake: 0,
    peakProfit: 0, maxDrawdown: 0, consecutiveLosses: 0, maxConsecutiveLosses: 0,
});

export const summarizeActualStreakRecord = record => {
    const n = record.actualHedges;
    return {
        actualHedges: n, wins: record.wins, losses: record.losses, draws: record.draws, winRate: n ? record.wins / n : null,
        netProfit: round(record.netProfit), totalPayout: round(record.totalPayout), totalStake: round(record.totalStake),
        maxDrawdown: round(record.maxDrawdown),
        consecutiveLosses: record.consecutiveLosses, maxConsecutiveLosses: record.maxConsecutiveLosses,
    };
};

/** Selects from completed paired hedges only; a zero-trade strategy has no score. */
export const selectActualStreakStrategy = (records, zone, { strategyMode, initialStrategy }) => {
    if (strategyMode !== AUTOMATIC) return { strategy: strategyMode, reason: 'Configured strategy selection' };
    const candidates = STRATEGIES.map(strategy => ({ strategy, stats: summarizeActualStreakRecord(records[zone][strategy]) }));
    const completed = candidates.filter(({ stats }) => stats.actualHedges > 0);
    if (!completed.length) return { strategy: initialStrategy, reason: 'Configured initial strategy; no completed actual hedge history' };
    const untested = candidates.find(({ stats }) => stats.actualHedges === 0);
    if (untested) return { strategy: untested.strategy, reason: 'Automatic mode is collecting its first completed actual hedge for this strategy' };
    completed.sort((a, b) => b.stats.netProfit - a.stats.netProfit || b.stats.totalPayout - a.stats.totalPayout ||
        a.stats.maxDrawdown - b.stats.maxDrawdown || b.stats.winRate - a.stats.winRate || a.strategy.localeCompare(b.strategy));
    if (completed[0].stats.netProfit <= 0) return null;
    return { strategy: completed[0].strategy, reason: 'Automatic mode selected the strongest completed actual-hedge record' };
};

const matchedExpiry = confirmed => {
    const startTimes = confirmed.map(item => amount(item.response?.buy?.start_time ?? item.response?.buy?.purchase_time ?? item.quote?.dateStart));
    return startTimes.every(Number.isInteger) && new Set(startTimes).size === 1;
};

/**
 * A dedicated two-leg runtime. The normal mirror runtime intentionally has a
 * one-contract settlement queue; this runtime reserves a whole hedge from
 * quotation until both legs settle and therefore never interleaves hedges.
 */
export const createAdaptiveStreakHedgeRuntime = ({ buyPair, refreshContract, journal, round: roundCurrency = value => value,
    onStop = () => {}, onChange = () => {}, onPurchase = () => {}, onContractUpdate = () => {}, strategy }) => {
    const config = strategy.config;
    const tracker = createMirrorContractTracker();
    const records = Object.fromEntries(ZONES.map(zone => [zone, Object.fromEntries(STRATEGIES.map(kind => [kind, newRecord()]))]));
    const state = {
        lastEpoch: null, tickSequence: 0, currentZone: null, streakLength: 0, streakId: 0, firedStreakId: null,
        recentDigits: [], active: null, pairId: 0, pending: 0, paused: false, enabled: true,
        reason: 'Monitoring live digits for a qualifying zone streak', selectedStrategy: null,
    };
    const risk = {
        totalProfit: 0, totalTrades: 0, wins: 0, losses: 0, consecutiveWins: 0, consecutiveLosses: 0,
        maxDrawdown: 0, peakProfit: 0, nextStake: config.totalStake,
    };
    const signals = [];
    const earlySettlements = new Map();

    const snapshot = () => {
        const planned = ZONES.includes(state.currentZone) && state.selectedStrategy
            ? hedgeLegsFor({ zone: state.currentZone, strategy: state.selectedStrategy, totalStake: risk.nextStake, hedgeAllocation: config.hedgeAllocation }) : null;
        return {
            recentDigits: [...state.recentDigits], currentZone: state.currentZone, streakLength: state.streakLength,
            streakTarget: config.streakLength, activeStrategy: state.selectedStrategy, strategyMode: config.strategyMode,
            initialStrategy: config.initialStrategy,
            allocation: { totalStake: risk.nextStake, primaryPercent: config.hedgeAllocation, secondaryPercent: round(100 - config.hedgeAllocation),
                underStake: state.active?.underStake ?? planned?.find(leg => leg.side === 'under')?.stake ?? null,
                overStake: state.active?.overStake ?? planned?.find(leg => leg.side === 'over')?.stake ?? null },
            strategies: Object.fromEntries(ZONES.map(zone => [zone, Object.fromEntries(STRATEGIES.map(kind => [kind, summarizeActualStreakRecord(records[zone][kind])]))])),
            totalProfit: risk.totalProfit, consecutiveWins: risk.consecutiveWins,
            consecutiveLosses: risk.consecutiveLosses, totalTrades: risk.totalTrades, maxDrawdown: risk.maxDrawdown,
            activeHedge: state.active ? { id: state.active.id, status: state.active.status, strategy: state.active.signal.strategy,
                zone: state.active.signal.zone, expiryVerified: state.active.expiryVerified } : null,
            reason: state.reason,
        };
    };
    const emit = event => {
        try { journal({ ...event, statistics: snapshot() }); } catch (_) { /* Journal failures must not leave a hedge unmanaged. */ }
    };
    const emitProgress = () => emit({ type: 'matrix_progress' });
    const stop = reason => {
        if (!state.enabled) return;
        state.enabled = false;
        state.reason = reason;
        emit({ type: 'stop', reason });
        onStop(reason);
    };
    const recordActualHedge = (hedge, profit) => {
        const record = records[hedge.signal.zone][hedge.signal.strategy];
        const legs = [...hedge.legs.values()];
        record.actualHedges += 1;
        record.netProfit = round(record.netProfit + profit);
        record.totalPayout = round(record.totalPayout + legs.reduce((total, leg) => total + Number(leg.outcome.payout), 0));
        record.totalStake = round(record.totalStake + legs.reduce((total, leg) => total + Number(leg.outcome.stake), 0));
        record.peakProfit = Math.max(record.peakProfit, record.netProfit);
        record.maxDrawdown = Math.max(record.maxDrawdown, round(record.peakProfit - record.netProfit));
        if (profit > 0) { record.wins += 1; record.consecutiveLosses = 0; }
        else if (profit < 0) { record.losses += 1; record.consecutiveLosses += 1; record.maxConsecutiveLosses = Math.max(record.maxConsecutiveLosses, record.consecutiveLosses); }
        else { record.draws += 1; record.consecutiveLosses = 0; }
    };
    const addSignal = signal => { signals.push(signal); if (signals.length > 1000) signals.shift(); };
    const settle = (contract, beforeDisplay = () => {}) => {
        const id = contract?.contract_id;
        const tracked = id == null ? null : tracker.active.get(String(id));
        if (!tracked) {
            if (state.pending && id != null && ['won', 'lost'].includes(contract?.status) && finite(contract?.profit) && finite(contract?.sell_price)) {
                earlySettlements.set(String(id), contract);
            }
            return;
        }
        const outcome = recordMirrorSettlement(tracker, contract);
        const display = () => {
            try { beforeDisplay(); onContractUpdate(contract, tracked.signal); } catch (error) {
                emit({ type: 'display_error', reason: error?.message || String(error), contractId: id });
            }
        };
        if (!outcome) { display(); return; }
        display();
        const hedge = state.active;
        if (!hedge || hedge.id !== outcome.signal.pairId) {
            stop('Received a contract settlement that could not be matched to the active hedge');
            onChange();
            return;
        }
        hedge.legs.get(String(outcome.contract_id)).outcome = outcome;
        if (![...hedge.legs.values()].every(leg => leg.outcome)) { onChange(); return; }
        const profit = roundCurrency(round([...hedge.legs.values()].reduce((sum, leg) => sum + Number(leg.outcome.profit), 0)));
        risk.totalProfit = roundCurrency(round(risk.totalProfit + profit));
        risk.totalTrades += 1;
        risk.peakProfit = Math.max(risk.peakProfit, risk.totalProfit);
        risk.maxDrawdown = Math.max(risk.maxDrawdown, round(risk.peakProfit - risk.totalProfit));
        if (profit > 0) { risk.wins += 1; risk.consecutiveWins += 1; risk.consecutiveLosses = 0; }
        else if (profit < 0) { risk.losses += 1; risk.consecutiveLosses += 1; risk.consecutiveWins = 0; }
        else { risk.consecutiveWins = 0; risk.consecutiveLosses = 0; }
        if (config.martingaleEnabled) risk.nextStake = profit > 0 ? config.totalStake : round(risk.nextStake * config.martingaleMultiplier);
        else risk.nextStake = config.totalStake;
        // Partial/mismatched orders affect account P/L and stop the bot, but
        // never fabricate a strategy result: only completed paired hedges are
        // eligible to influence Automatic selection.
        if (!hedge.safetyReason && hedge.legs.size === 2 && hedge.expiryVerified) recordActualHedge(hedge, profit);
        state.active = null;
        const result = profit > 0 ? 'won' : profit < 0 ? 'lost' : 'draw';
        let stopReason = hedge.safetyReason || null;
        if (!stopReason && config.takeProfit > 0 && risk.totalProfit >= config.takeProfit) stopReason = 'Take profit reached';
        if (!stopReason && config.stopLoss > 0 && risk.totalProfit <= -config.stopLoss) stopReason = 'Stop loss reached';
        if (!stopReason && config.consecutiveLossLimit > 0 && risk.consecutiveLosses >= config.consecutiveLossLimit) stopReason = 'Consecutive loss limit reached';
        state.reason = stopReason || 'Hedge settled; waiting for a new qualifying streak';
        emit({ type: 'settlement', pairId: hedge.id, result, profit, totalProfit: risk.totalProfit,
            reason: hedge.safetyReason || undefined });
        if (stopReason) stop(stopReason);
        onChange();
    };
    const monitorConfirmedLeg = item => {
        const early = earlySettlements.get(String(item.response.buy.contract_id));
        earlySettlements.delete(String(item.response.buy.contract_id));
        if (early) settle(early);
        else Promise.resolve(refreshContract(item.response.buy.contract_id)).then(response => settle(response?.proposal_open_contract)).catch(error => {
            if (!tracker.settled.has(String(item.response.buy.contract_id)) && error?.code !== 'MIRROR_CONNECTION_INTERRUPTED') {
                stop('Could not confirm a hedge-leg settlement; check account before restarting');
            }
        });
    };
    const submit = ({ zone, strategyName, selectionReason }) => {
        const legs = hedgeLegsFor({ zone, strategy: strategyName, totalStake: risk.nextStake, hedgeAllocation: config.hedgeAllocation });
        const pairId = ++state.pairId;
        const signal = { pairId, zone, strategy: strategyName, streakId: state.streakId, sequence: state.tickSequence,
            timestamp: state.lastEpoch, symbol: config.symbol, legs, status: 'submitted', underStake: legs.find(leg => leg.side === 'under').stake,
            overStake: legs.find(leg => leg.side === 'over').stake,
            isFresh: () => state.enabled && !state.paused && state.tickSequence === signal.sequence && !state.active,
        };
        addSignal(signal);
        state.pending += 1;
        state.selectedStrategy = strategyName;
        state.reason = selectionReason || 'Obtaining live Under 4 and Over 5 proposals';
        emit({ type: 'signal', ...signal, reason: state.reason });
        Promise.resolve(buyPair({ signal, legs })).then(result => {
            state.pending -= 1;
            const purchases = result?.purchases || [];
            const confirmed = purchases.map((entry, index) => ({ ...entry, leg: legs[index], quote: result?.quotes?.[legs[index]?.side] }))
                .filter(item => item.status === 'fulfilled' && item.response?.buy?.contract_id != null);
            if (!confirmed.length) {
                const rejection = purchases.find(entry => entry.status === 'rejected')?.reason;
                stop(rejection?.message || 'Neither hedge leg was confirmed; check account before restarting');
                onChange();
                return;
            }
            const hedge = { id: pairId, signal, legs: new Map(), status: 'OPEN', expiryVerified: matchedExpiry(confirmed),
                underStake: signal.underStake, overStake: signal.overStake, safetyReason: null };
            confirmed.forEach(item => {
                const legSignal = { ...signal, ...item.leg, stake: item.response.buy.buy_price ?? item.leg.stake,
                    contractType: item.leg.contractType, barrier: item.leg.barrier };
                if (!registerMirrorPurchase(tracker, legSignal, item.response)) {
                    hedge.safetyReason = 'A hedge-leg purchase confirmation was invalid';
                    return;
                }
                hedge.legs.set(String(item.response.buy.contract_id), { ...item, signal: legSignal, outcome: null });
                try { onPurchase(item.response.buy, legSignal); } catch (error) { emit({ type: 'display_error', reason: error?.message || String(error) }); }
            });
            state.active = hedge;
            if (confirmed.length !== 2) hedge.safetyReason = 'Only one hedge leg was confirmed; no further trades will be opened';
            if (!hedge.expiryVerified) hedge.safetyReason = hedge.safetyReason || 'Paired legs could not be verified for the same expiry';
            if (hedge.safetyReason) {
                emit({ type: 'expiry_mismatch', pairId, reason: hedge.safetyReason });
                confirmed.forEach(monitorConfirmedLeg);
                stop(hedge.safetyReason);
                onChange();
                return;
            }
            state.reason = 'Paired one-tick hedge is active';
            emit({ type: 'purchase', pairId, underId: [...hedge.legs.values()].find(leg => leg.leg.side === 'under')?.response.buy.contract_id,
                overId: [...hedge.legs.values()].find(leg => leg.leg.side === 'over')?.response.buy.contract_id });
            confirmed.forEach(monitorConfirmedLeg);
            onChange();
        }).catch(error => {
            state.pending = Math.max(0, state.pending - 1);
            if (error?.code === 'MIRROR_SIGNAL_SKIPPED') {
                state.reason = error.message || 'Signal expired or current proposals did not qualify';
                emitProgress();
            } else {
                emit({ type: 'purchase_error', pairId, reason: error?.message || String(error) });
                stop('Hedge purchase could not be completed safely');
            }
            onChange();
        });
    };
    const tick = (digit, epoch, executable = true, symbol = config.symbol) => {
        if (!state.enabled || symbol !== config.symbol || !Number.isInteger(epoch) || !Number.isInteger(digit) || digit < 0 || digit > 9 ||
            (state.lastEpoch !== null && epoch <= state.lastEpoch)) return;
        state.lastEpoch = epoch;
        state.tickSequence += 1;
        const zone = digitZone(digit);
        state.recentDigits.push(digit);
        if (state.recentDigits.length > 30) state.recentDigits.shift();
        if (zone === DANGER_ZONE) {
            state.currentZone = DANGER_ZONE;
            state.streakLength = 0;
            state.firedStreakId = null;
            state.reason = 'Danger digit 4 or 5 reset the streak';
            emitProgress();
            return;
        }
        if (state.currentZone !== zone) {
            state.currentZone = zone;
            state.streakLength = 1;
            state.streakId += 1;
            state.firedStreakId = null;
        } else state.streakLength += 1;
        if (state.streakLength < config.streakLength || state.firedStreakId === state.streakId) {
            state.reason = `Waiting for ${config.streakLength} consecutive ${zone}-zone digits`;
            emitProgress();
            return;
        }
        state.firedStreakId = state.streakId;
        const selected = selectActualStreakStrategy(records, zone, config);
        if (!selected) {
            state.selectedStrategy = null;
            stop('No positive completed actual-hedge advantage remains in Automatic mode');
            return;
        }
        state.selectedStrategy = selected.strategy;
        if (!executable || state.paused || state.pending || state.active) {
            state.reason = !executable ? 'Historical or stale tick: no contract was opened' : 'A hedge purchase or settlement is already active';
            emitProgress();
            return;
        }
        submit({ zone, strategyName: selected.strategy, selectionReason: selected.reason });
    };
    const resetWindow = () => {
        state.currentZone = null;
        state.streakLength = 0;
        state.firedStreakId = null;
        state.reason = 'Feed reset; streak restarted';
        emitProgress();
    };
    return {
        tick, settle, stop, pauseExecution: () => { state.paused = true; }, resumeExecution: () => { state.paused = false; },
        resetWindow, clearPendingTick: resetWindow, tracker, risk, signals, staleBufferedAnalysisOnly: true,
        isEnabled: () => state.enabled, isExecutionPaused: () => state.paused, pendingBuys: () => state.pending, queuedSignals: () => 0,
    };
};
