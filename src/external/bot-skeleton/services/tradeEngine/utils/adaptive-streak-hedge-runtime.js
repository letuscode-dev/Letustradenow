import { createMirrorContractTracker, recordMirrorSettlement, registerMirrorPurchase } from './mirror-contract-tracker';

// Kept local so the strategy factory can load this runtime without an ES-module
// cycle. The public factory exports the same names and contract mapping.
const LOWER_ZONE = 'lower';
const UPPER_ZONE = 'upper';
const DANGER_ZONE = 'danger';
const REVERSAL = 'reversal';
const CONTINUATION = 'continuation';
const ZONES = [LOWER_ZONE, UPPER_ZONE];
const STRATEGIES = [REVERSAL, CONTINUATION];
const CONFIDENCE_Z = 1.96;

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
    signals: 0, wins: 0, losses: 0, netProfit: 0, sumSquares: 0,
    outcomes: { lower: 0, upper: 0, danger: 0 }, consecutiveLosses: 0, maxConsecutiveLosses: 0,
});

const virtualProfit = (zone, strategy, outcome, config) => {
    const legs = hedgeLegsFor({ zone, strategy, totalStake: config.totalStake, hedgeAllocation: config.hedgeAllocation });
    const under = legs.find(leg => leg.side === 'under').stake;
    const over = legs.find(leg => leg.side === 'over').stake;
    // Virtual P/L deliberately uses one unit of net return per winning unit of
    // stake. Actual entry is separately repriced with current Deriv proposals.
    if (outcome === LOWER_ZONE) return round(under - over);
    if (outcome === UPPER_ZONE) return round(over - under);
    return round(-(under + over));
};

export const summarizeAdaptiveStreakRecord = record => {
    const n = record.signals;
    const expectedValue = n ? record.netProfit / n : null;
    const variance = n > 1 ? Math.max(0, (record.sumSquares - (record.netProfit ** 2) / n) / (n - 1)) : null;
    const standardError = variance == null ? null : Math.sqrt(variance / n);
    const lowerConfidenceEV = standardError == null ? null : expectedValue - CONFIDENCE_Z * standardError;
    return {
        signals: n, wins: record.wins, losses: record.losses, winRate: n ? record.wins / n : null,
        netProfit: round(record.netProfit), expectedValue: expectedValue == null ? null : round(expectedValue),
        lowerConfidenceEV: lowerConfidenceEV == null ? null : round(lowerConfidenceEV),
        consecutiveLosses: record.consecutiveLosses, maxConsecutiveLosses: record.maxConsecutiveLosses,
        outcomes: { ...record.outcomes },
    };
};

export const selectAdaptiveStreakStrategy = (records, zone, minimumSignals) => {
    const candidates = STRATEGIES.map(strategy => ({ strategy, stats: summarizeAdaptiveStreakRecord(records[zone][strategy]) }))
        .filter(({ stats }) => stats.signals >= minimumSignals && stats.lowerConfidenceEV !== null && stats.lowerConfidenceEV > 0);
    candidates.sort((a, b) => b.stats.lowerConfidenceEV - a.stats.lowerConfidenceEV || b.stats.expectedValue - a.stats.expectedValue ||
        b.stats.winRate - a.stats.winRate || a.strategy.localeCompare(b.strategy));
    return candidates[0] || null;
};

const liveExpectedValue = (record, quotes) => {
    const under = quotes?.under, over = quotes?.over;
    if (![under?.price, under?.payout, over?.price, over?.payout].every(finite) || record.signals < 1) return null;
    const cost = Number(under.price) + Number(over.price);
    if (cost <= 0) return null;
    const lower = record.outcomes.lower / record.signals;
    const upper = record.outcomes.upper / record.signals;
    const danger = record.outcomes.danger / record.signals;
    return round(lower * (Number(under.payout) - cost) + upper * (Number(over.payout) - cost) - danger * cost);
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
        pendingVirtual: [], recentDigits: [], active: null, pairId: 0, pending: 0, paused: false, enabled: true,
        reason: 'Collecting live streak observations', selectedStrategy: null, lastExpectedValue: null, lastQuotes: null,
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
            streakTarget: config.streakLength, activeStrategy: state.selectedStrategy,
            allocation: { totalStake: risk.nextStake, primaryPercent: config.hedgeAllocation, secondaryPercent: round(100 - config.hedgeAllocation),
                underStake: state.active?.underStake ?? state.lastQuotes?.under?.price ?? planned?.find(leg => leg.side === 'under')?.stake ?? null,
                overStake: state.active?.overStake ?? state.lastQuotes?.over?.price ?? planned?.find(leg => leg.side === 'over')?.stake ?? null },
            strategies: Object.fromEntries(ZONES.map(zone => [zone, Object.fromEntries(STRATEGIES.map(kind => [kind, summarizeAdaptiveStreakRecord(records[zone][kind])]))])),
            totalProfit: risk.totalProfit, expectedValue: state.lastExpectedValue, consecutiveWins: risk.consecutiveWins,
            consecutiveLosses: risk.consecutiveLosses, totalTrades: risk.totalTrades, maxDrawdown: risk.maxDrawdown,
            activeHedge: state.active ? { id: state.active.id, status: state.active.status, strategy: state.active.signal.strategy,
                zone: state.active.signal.zone, expiryVerified: state.active.expiryVerified } : null,
            quotes: state.lastQuotes, reason: state.reason,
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
    const registerVirtualOutcome = (virtual, outcome) => {
        const record = records[virtual.zone][virtual.strategy];
        const profit = virtualProfit(virtual.zone, virtual.strategy, outcome, config);
        record.signals += 1;
        record.netProfit = round(record.netProfit + profit);
        record.sumSquares += profit ** 2;
        record.outcomes[outcome] += 1;
        if (profit > 0) { record.wins += 1; record.consecutiveLosses = 0; }
        else { record.losses += 1; record.consecutiveLosses += 1; record.maxConsecutiveLosses = Math.max(record.maxConsecutiveLosses, record.consecutiveLosses); }
    };
    const resolveVirtualSignals = outcome => {
        const due = state.pendingVirtual.filter(item => item.targetSequence <= state.tickSequence);
        state.pendingVirtual = state.pendingVirtual.filter(item => item.targetSequence > state.tickSequence);
        due.forEach(item => registerVirtualOutcome(item, outcome));
        return due.length;
    };
    const queueVirtualSignals = zone => {
        STRATEGIES.forEach(strategyName => state.pendingVirtual.push({ zone, strategy: strategyName, streakId: state.streakId,
            targetSequence: state.tickSequence + 1 }));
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
    const submit = ({ zone, strategyName, selected }) => {
        const legs = hedgeLegsFor({ zone, strategy: strategyName, totalStake: risk.nextStake, hedgeAllocation: config.hedgeAllocation });
        const pairId = ++state.pairId;
        const signal = { pairId, zone, strategy: strategyName, streakId: state.streakId, sequence: state.tickSequence,
            timestamp: state.lastEpoch, symbol: config.symbol, legs, status: 'submitted', underStake: legs.find(leg => leg.side === 'under').stake,
            overStake: legs.find(leg => leg.side === 'over').stake, selectedStats: selected.stats,
            isFresh: () => state.enabled && !state.paused && state.tickSequence === signal.sequence && !state.active,
            validateQuotes: quotes => {
                const expectedValue = liveExpectedValue(records[zone][strategyName], quotes);
                state.lastExpectedValue = expectedValue;
                state.lastQuotes = quotes;
                if (expectedValue == null || expectedValue <= 0) {
                    state.reason = 'Current proposal payouts remove the estimated advantage';
                    return { approved: false, reason: state.reason };
                }
                return { approved: true };
            },
        };
        addSignal(signal);
        state.pending += 1;
        state.selectedStrategy = strategyName;
        state.reason = 'Obtaining live Under 4 and Over 5 proposals';
        emit({ type: 'signal', ...signal });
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
        resolveVirtualSignals(zone);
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
        // Both strategies receive the same pre-outcome signal. The next tick
        // resolves it; the current tick is never used as its own result.
        queueVirtualSignals(zone);
        const selected = selectAdaptiveStreakStrategy(records, zone, config.minimumVirtualSignals);
        if (!selected) {
            state.selectedStrategy = null;
            state.reason = `Virtual evidence for ${zone}-zone streaks is not yet statistically positive`;
            emit({ type: 'virtual_signal', zone, streakId: state.streakId, reason: state.reason });
            return;
        }
        if (!executable || state.paused || state.pending || state.active) {
            state.selectedStrategy = selected.strategy;
            state.reason = !executable ? 'Historical or stale tick: virtual signal only' : 'A hedge purchase or settlement is already active';
            emit({ type: 'virtual_signal', zone, streakId: state.streakId, reason: state.reason });
            return;
        }
        submit({ zone, strategyName: selected.strategy, selected });
    };
    const resetWindow = () => {
        state.currentZone = null;
        state.streakLength = 0;
        state.firedStreakId = null;
        state.pendingVirtual = [];
        state.reason = 'Feed reset; streak and unresolved virtual signals cleared';
        emitProgress();
    };
    return {
        tick, settle, stop, pauseExecution: () => { state.paused = true; }, resumeExecution: () => { state.paused = false; },
        resetWindow, clearPendingTick: resetWindow, tracker, risk, signals, staleBufferedAnalysisOnly: true,
        isEnabled: () => state.enabled, pendingBuys: () => state.pending, queuedSignals: () => 0,
    };
};
