import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';
import { createConditionalDigitMatrix } from './conditional-digit-matrix';

export const createAdaptiveConditionalDigitAvoidanceStrategy = ({ symbol, windowSize = 1000, minimumProbability = 95,
    minimumObservations = 100, margin = 2, duration = 1, random = Math.random }) => {
    const valid = value => value != null && typeof value !== 'boolean' && !(typeof value === 'string' && !value.trim());
    const size = Number(windowSize), threshold = Number(minimumProbability), observations = Number(minimumObservations), requiredMargin = Number(margin);
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market for Adaptive Conditional Digit Avoidance.');
    if (![windowSize, minimumProbability, minimumObservations, margin].every(valid) || !Number.isInteger(size) || size < 2 || size > 1000 ||
        !Number.isFinite(threshold) || threshold < 0 || threshold > 100 || !Number.isSafeInteger(observations) || observations < 1 ||
        !Number.isFinite(requiredMargin) || requiredMargin < 0 || requiredMargin > 100 || typeof random !== 'function') throw new Error('Invalid conditional probability settings.');
    const market = symbol.trim(), contractDuration = requireTickDuration(duration);
    const interval = /^1HZ\d+V$/.test(market) ? 1 : /^R_\d+$/.test(market) ? 2 : null;
    const tickInterval = current => current === market ? interval : null;
    const progress = Object.freeze({ type: 'matrix_progress' });
    let detector;
    const reset = state => {
        state.matrix = createConditionalDigitMatrix(size); state.lastEpoch = null; state.anchor = null;
        state.selected = null; state.quote = null; state.reason = 'Collecting historical ticks';
    };
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        initialHistoryTicks: size, latestHistory: true, historyPageSize: 1000, historyRetryAttempts: 3,
        abortOnHistoryFailure: true, requireConsecutiveInitialHistory: false, tickInterval,
        dashboardKey: 'conditionalAvoidanceDashboard', dashboardEvent: 'conditional_avoidance.dashboard',
        deferDashboardUpdates: true, deferProgressStatistics: true, coalesceProgressEvents: true, suppressSubmittedSignalJournal: true,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0, activeBarrier: null, activeQuote: null }),
        createDetector: () => { detector = { signalId: 0 }; reset(detector); return detector; },
        evaluate(state, digit, _risk, current, epoch, executable, available, receivedAt) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 || !Number.isInteger(epoch) ||
                (state.lastEpoch !== null && epoch <= state.lastEpoch)) return null;
            state.lastEpoch = epoch; state.matrix.push(digit); state.anchor = digit; state.selected = null; state.quote = null;
            if (!state.matrix.ready) { state.reason = 'Collecting historical ticks'; return null; }
            if (!executable) { state.reason = 'Historical or stale tick'; return null; }
            if (!available) { state.reason = 'Purchase or contract already active'; return null; }
            const row = state.matrix.least(digit);
            if (!row.total || row.total < observations) { state.reason = 'Insufficient anchor observations'; return null; }
            if (100 * row.probability < threshold) { state.reason = 'Conditional win probability below minimum'; return null; }
            const draw = random();
            if (!Number.isFinite(draw) || draw < 0 || draw >= 1) throw new Error('Invalid random selection.');
            const barrier = row.successors[Math.floor(draw * row.successors.length)];
            state.selected = barrier; state.reason = 'Requesting current proposal';
            return { tickIndex: ++state.signalId, symbol: market, contractType: 'DIGITDIFF', barrier, duration: contractDuration,
                anchor: digit, probability: row.probability, observations: row.total, minimum: row.minimum,
                sequence: state.matrix.sequence, observedAt: receivedAt };
        },
        isSignalFresh(signal) {
            const age = Date.now() - signal.observedAt;
            if (!detector || detector.matrix.sequence !== signal.sequence || detector.anchor !== signal.anchor ||
                !Number.isFinite(age) || age < 0 || age >= (interval ?? 1) * 1000) return false;
            const row = detector.matrix.least(signal.anchor);
            return row.total >= observations && row.total === signal.observations && row.minimum === signal.minimum &&
                row.successors.includes(signal.barrier) && 100 * row.probability >= threshold;
        },
        async preparePurchase({ signal, stake, symbol: current, duration: period, durationUnit, currency, request }) {
            let timer;
            try {
                const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Proposal request timed out')), 2000); });
                const response = await Promise.race([request({ proposal: 1, amount: stake, basis: 'stake', contract_type: 'DIGITDIFF',
                    barrier: String(signal.barrier), currency, duration: period, duration_unit: durationUnit, underlying_symbol: current }), timeout]);
                const proposal = response?.proposal, price = Number(proposal?.ask_price), payout = Number(proposal?.payout);
                if (!proposal?.id || !Number.isFinite(price) || price <= 0 || !Number.isFinite(payout) || payout <= 0) throw new Error('Invalid current proposal');
                const breakEven = price / payout, expected = signal.probability * payout - price;
                const qualifies = signal.probability > breakEven && (signal.probability - breakEven) * 100 + 1e-10 >= requiredMargin;
                signal.quote = { price, payout, breakEven, expected };
                if (detector?.matrix.sequence === signal.sequence) {
                    detector.quote = signal.quote;
                    detector.reason = qualifies ? 'Conditional probability and proposal margin meet entry requirements' : 'Proposal break-even margin not met';
                }
                if (!qualifies) throw new Error('Proposal break-even margin not met');
                return { id: proposal.id, price, contractType: 'DIGITDIFF' };
            } catch (error) {
                if (detector?.matrix.sequence === signal.sequence) detector.reason = error?.message || 'Proposal request failed';
                throw error;
            } finally { clearTimeout(timer); }
        },
        reset, recordSkip() {}, recordPurchase: (risk, signal) => { risk.trades++; risk.activeBarrier = signal.barrier; risk.activeQuote = signal.quote; },
        onSettlement: state => { state.selected = null; state.quote = null; state.reason = 'Waiting for the next fresh tick after settlement'; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) throw new Error('Invalid settlement');
            risk.totalProfit = round(risk.totalProfit + outcome.profit);
            if (!Number.isFinite(risk.totalProfit)) throw new Error('Invalid calculated profit.');
            risk.activeBarrier = null; risk.activeQuote = null;
            if (outcome.result === 'won') { risk.wins++; risk.stake = risk.initialStake; } else risk.losses++;
        },
        progressEvent: (_state, _risk, tick) => tick.observedLive ? progress : null,
        statistics: (risk, state) => ({ anchor: state.anchor, selected: state.selected, activeBarrier: risk.activeBarrier,
            quote: state.quote || risk.activeQuote, quoteContext: state.quote ? 'Current proposal' : risk.activeQuote ? 'Active contract proposal' : 'Current proposal',
            rows: state.matrix.ready ? Array.from({ length: 10 }, (_, anchor) => ({ anchor, ...state.matrix.least(anchor) })) : [],
            reason: state.reason, stake: risk.stake, profit: risk.totalProfit, duration: contractDuration }),
        formatPattern: signal => `Anchor ${signal.anchor} → Differs ${signal.barrier}; conditional probability ${(100 * signal.probability).toFixed(2)}%`,
        formatJournal: (event, currency) => formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Adaptive Conditional Digit Avoidance'),
    };
};
