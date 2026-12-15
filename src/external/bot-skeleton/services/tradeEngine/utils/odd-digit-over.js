import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';

const number = (value, name, min, integer = false) => {
    if (value === null || value === '' || typeof value === 'boolean' || !Number.isFinite(Number(value)) || Number(value) < min ||
        (integer && !Number.isInteger(Number(value)))) throw new Error(`${name} is invalid.`);
    return Number(value);
};

export const createOddDigitOverStrategy = ({ symbol, stake = 0.5, duration = 2, takeProfit = 0, stopLoss = 0,
    martingaleEnabled = false, multiplier = 2, maxSteps = 5, maxStake = 16 }) => {
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market.');
    if (typeof martingaleEnabled !== 'boolean') throw new Error('Martingale must be enabled or disabled.');
    const config = { symbol: symbol.trim(), stake: number(stake, 'Stake', 0.01), duration: requireTickDuration(duration),
        takeProfit: number(takeProfit, 'Take profit', 0), stopLoss: number(stopLoss, 'Stop loss', 0),
        martingaleEnabled, multiplier: number(multiplier, 'Multiplier', 1), maxSteps: number(maxSteps, 'Maximum steps', 0, true),
        maxStake: number(maxStake, 'Maximum stake', 0.01) };
    if (config.stake > config.maxStake || (config.stopLoss && config.stake > config.stopLoss)) throw new Error('Initial stake exceeds the configured risk limit.');
    const withinLimits = risk => risk.stake <= config.maxStake && (!config.stopLoss || risk.totalProfit - risk.stake >= -config.stopLoss - 1e-9);
    return {
        config, multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, captureQuote: true, resetOnUnverifiableDisconnect: true,
        prioritizeExecution: true, coalesceProgressEvents: true, deferProgressStatistics: true, deferDashboardUpdates: true,
        progressIntervalMs: 100, suppressSubmittedSignalJournal: true, initialCachedTicks: 0,
        dashboardKey: 'oddDigitOverDashboard', dashboardEvent: 'odd_digit_over.dashboard',
        // Each live tick stands alone; gaps do not require historical replay.
        tickInterval: () => null,
        createRisk: () => ({ ...createMirrorRiskState({ stake: config.stake }), trades: 0, wins: 0, losses: 0,
            consecutiveWins: 0, consecutiveLosses: 0, peak: 0, maxDrawdown: 0, level: 0, active: null, latency: null }),
        createDetector: () => ({ lastEpoch: null, digit: null, quote: null, pip: null, signalId: 0 }),
        evaluate(state, digit, risk, market, epoch, executable, available, receivedAt, pip, observedLive, quote) {
            if (market !== config.symbol || !Number.isInteger(digit) || digit < 0 || digit > 9 || !Number.isInteger(epoch) ||
                (state.lastEpoch !== null && epoch < state.lastEpoch)) return null;
            state.lastEpoch = epoch; state.digit = digit; state.quote = quote; state.pip = pip;
            if (!executable || !available || !withinLimits(risk) || digit % 2 === 0) return null;
            return { tickIndex: ++state.signalId, symbol: market, contractType: 'DIGITOVER', barrier: 2,
                duration: config.duration, digit, receivedAt };
        },
        reset: state => { state.lastEpoch = null; },
        recordSkip() {},
        recordPurchase(risk, signal) {
            risk.trades += 1; risk.active = signal.contractId;
            risk.latency = Math.max(0, Date.now() - signal.receivedAt);
        },
        applySettlement(risk, outcome, round) {
            risk.active = null; risk.totalProfit = round(risk.totalProfit + outcome.profit);
            risk.peak = Math.max(risk.peak, risk.totalProfit);
            risk.maxDrawdown = Math.max(risk.maxDrawdown, round(risk.peak - risk.totalProfit));
            if (outcome.result === 'won') {
                risk.wins += 1; risk.consecutiveWins += 1; risk.consecutiveLosses = 0; risk.level = 0; risk.stake = risk.initialStake;
            } else {
                risk.losses += 1; risk.consecutiveLosses += 1; risk.consecutiveWins = 0;
                if (config.martingaleEnabled) {
                    if (risk.level >= config.maxSteps) { risk.stopped = true; risk.stopReason = 'Maximum Martingale steps reached'; return; }
                    risk.level += 1; risk.stake = round(Number(outcome.stake) * config.multiplier);
                } else { risk.level = 0; risk.stake = risk.initialStake; }
            }
            if (!Number.isFinite(risk.stake) || risk.stake <= 0 || !withinLimits(risk)) {
                risk.stopped = true; risk.stopReason = 'Next stake exceeds the configured risk limit';
            }
        },
        statistics: (risk, detector) => ({ ...risk, digit: detector.digit, quote: detector.quote, pip: detector.pip, config }),
        progressEvent: () => ({ type: 'matrix_progress' }),
        formatPattern: signal => `Odd digit ${signal.digit}: Digit Over 2`,
        formatJournal: (event, currency) => formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Odd Digit Over 2'),
    };
};
