import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';
import { createAdaptiveResetMatrix, selectAdaptiveResetQuote } from './adaptive-reset-matrix';

export const createAdaptiveResetProbabilityStrategy = ({ symbol, windowSize = 10000, patternLength = 5,
    minimumProbability = 75, minimumObservations = 100, margin = 2, duration = 2, durationUnit = 'm' }) => {
    const size = Number(windowSize), length = Number(patternLength), threshold = Number(minimumProbability),
        observations = Number(minimumObservations), requiredMargin = Number(margin), period = Number(duration);
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market for Adaptive Reset Probability Matrix.');
    const validNumber = value => value != null && typeof value !== 'boolean' && !(typeof value === 'string' && !value.trim());
    if (!validNumber(windowSize) || !validNumber(patternLength) || !validNumber(duration) ||
        !Number.isSafeInteger(size) || size < 3 || size > 100000 || !Number.isSafeInteger(length) || length < 1 || length >= size || length > 1000 ||
        !Number.isSafeInteger(period) || period < 1 || !['t', 's', 'm', 'h'].includes(durationUnit)) throw new Error('Invalid history, pattern length or duration.');
    if (!validNumber(minimumProbability) || !Number.isFinite(threshold) || threshold < 0 || threshold > 100 ||
        !validNumber(minimumObservations) || !Number.isSafeInteger(observations) || observations < 1 || observations > size ||
        !validNumber(margin) || !Number.isFinite(requiredMargin) || requiredMargin < 0 || requiredMargin > 100) throw new Error('Invalid probability, observation or margin setting.');
    const market = symbol.trim(), tickInterval = current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null;
    let detector;
    const makeMatrix = () => createAdaptiveResetMatrix({ windowSize: size, patternLength: length, duration: period, durationUnit });
    const setReason = reason => { if (detector) detector.reason = reason; };
    return {
        multiMarket: true, captureQuote: true, capturePrecision: true, initialHistoryTicks: size, dashboardKey: 'adaptiveResetDashboard',
        latestHistory: true, historyPageSize: 2000, abortOnHistoryFailure: true, requireConsecutiveInitialHistory: true,
        skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, resetOnUnverifiableDisconnect: true, suppressSubmittedSignalJournal: true, tickInterval,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0, activeContract: null }),
        createDetector: () => { detector = { matrix: makeMatrix(), signalId: 0, current: null, stats: null, quotes: null, selected: null, reason: 'Collecting historical ticks', receivedAt: null }; return detector; },
        evaluate(state, _digit, _risk, current, epoch, executable, available, receivedAt, _pip, observedLive, quote) {
            if (current !== market) return null;
            const result = state.matrix.advance({ epoch, quote });
            state.current = result.pattern;
            state.stats = state.matrix.snapshot(result.pattern);
            state.receivedAt = receivedAt;
            state.selected = null;
            state.quotes = null;
            if (!observedLive) return null;
            if (!result.pattern) { state.reason = 'No matching movement pattern'; return null; }
            if (!executable) { state.reason = 'Historical or stale tick'; return null; }
            if (!available) { state.reason = 'Purchase or contract already active'; return null; }
            state.reason = 'Requesting current proposals';
            return { tickIndex: ++state.signalId, symbol: market, contractType: 'RESETCALL', duration: period, durationUnit,
                analysisPattern: result.pattern, sequence: result.sequence, observedAt: receivedAt, sample: { ...state.stats } };
        },
        isSignalFresh(signal) {
            const age = Date.now() - signal.observedAt, interval = tickInterval(market);
            return detector?.matrix.sequence === signal.sequence && Number.isFinite(age) && age >= 0 && age < (interval ?? 1) * 1000;
        },
        async preparePurchase({ signal, stake, symbol: current, duration: lengthOfContract, durationUnit: unit, currency, request }) {
            let timer;
            try {
                const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Proposal request timed out')), 2000); });
                const responses = await Promise.race([Promise.all(['RESETCALL', 'RESETPUT'].map(contract_type => request({ proposal: 1,
                    amount: stake, basis: 'stake', contract_type, currency, duration: lengthOfContract, duration_unit: unit, underlying_symbol: current }))), timeout]);
                const quotes = { RESETCALL: responses[0]?.proposal, RESETPUT: responses[1]?.proposal };
                const decision = selectAdaptiveResetQuote({ stats: signal.sample, quotes, minimumProbability: threshold, minimumObservations: observations, margin: requiredMargin });
                if (detector?.matrix.sequence === signal.sequence) { detector.quotes = decision.evaluated || null; detector.selected = decision.selected; detector.reason = decision.reason; }
                if (!decision.selected) throw new Error(decision.reason);
                return { id: quotes[decision.selected].id, price: decision.evaluated[decision.selected].price, contractType: decision.selected };
            } catch (error) { if (detector?.matrix.sequence === signal.sequence) setReason(error?.message || 'Proposal request failed'); throw error; }
            finally { clearTimeout(timer); }
        },
        onStaleSignal: () => setReason('Signal expired while obtaining proposals'),
        reset(state) { state.matrix = makeMatrix(); state.current = null; state.stats = null; state.quotes = null; state.selected = null; state.reason = 'Price history reset'; },
        recordSkip() {}, recordPurchase: (risk, signal) => { risk.trades += 1; risk.activeContract = signal.contractType; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) throw new Error('Invalid settlement');
            risk.totalProfit = round(risk.totalProfit + outcome.profit);
            if (!Number.isFinite(risk.totalProfit)) throw new Error('Invalid calculated profit.');
            risk.activeContract = null;
            if (outcome.result === 'won') { risk.wins += 1; risk.stake = risk.initialStake; } else risk.losses += 1;
        },
        progressEvent: (_state, _risk, tick) => tick.observedLive ? { type: 'matrix_progress' } : null,
        statistics: (risk, state) => ({ pattern: state.current, historical: state.stats, quotes: state.quotes,
            selected: state.selected || risk.activeContract, reason: state.reason, stake: risk.stake, profit: risk.totalProfit }),
        formatPattern: signal => `${signal.analysisPattern} price pattern`,
        formatJournal(event, currency) {
            const s = event.statistics || {}, history = s.historical || {}, values = s.quotes || {};
            const percent = value => Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : 'unavailable';
            const quote = type => { const q = values[type]; return q ? `price ${q.price}, payout ${q.payout}, break-even ${percent(q.breakEven)}, expected ${Number.isFinite(q.expected) ? q.expected.toFixed(4) : 'unavailable'}` : 'proposal unavailable'; };
            const status = ` | Pattern: ${s.pattern || 'none'} | Simulated observations: ${history.observations ?? 0} | Reset Call win: ${percent(history.RESETCALL)} (${history.callWins ?? 0} wins, ${history.callLosses ?? 0} losses; ${quote('RESETCALL')}) | Reset Put win: ${percent(history.RESETPUT)} (${history.putWins ?? 0} wins, ${history.putLosses ?? 0} losses; ${quote('RESETPUT')}) | Selected: ${s.selected || 'none'} | Stake: ${s.stake ?? 'unavailable'} ${currency} | Profit/loss: ${s.profit ?? 0} ${currency} | Reason: ${event.reason || s.reason || 'waiting'} | Simulation assumes immediate processing and next-tick entry`;
            if (event.type === 'matrix_progress' || event.type === 'signal') return { message: `Adaptive Reset Probability Matrix${status}`, className: 'journal__text' };
            if (event.type === 'purchase') return { message: `Adaptive Reset Probability Matrix | Bought ${event.signal.contractType} | ID: ${event.contractId}${status}`, className: 'journal__text--success' };
            if (event.type === 'settlement') return { message: `Adaptive Reset Probability Matrix | ${event.result.toUpperCase()} | ID: ${event.contract_id}${status}`, className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error' };
            const entry = formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Adaptive Reset Probability Matrix');
            return { ...entry, message: entry.message + status };
        },
    };
};
