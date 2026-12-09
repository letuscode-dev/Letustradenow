import { mirrorTickDigit } from './mirror-deriv-stream';
import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';

const emptyCycles = () => Array.from({ length: 10 }, () => ({ phase: 'idle', remaining: 0, barrier: null }));
const value = item => item == null || item === '' ? 'unavailable' : String(item);
const settlementDigit = outcome => typeof outcome.exitSpot === 'string' && !outcome.exitSpot.trim()
    ? null : mirrorTickDigit(outcome.exitSpot, outcome.signal?.pipSize);
const summary = (stats, currency) => `Trades: ${stats.trades} | Wins: ${stats.wins} | Losses: ${stats.losses} | Win rate: ${stats.winRate.toFixed(1)}% | Net profit/loss: ${stats.profit} ${currency}`;

export const createThirdTickAnchorDiffersStrategy = ({ symbol, duration = 3 }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    if (!market) throw new Error('Select a market before starting Third Tick Anchor Differs.');
    const contractDuration = requireTickDuration(duration);
    const clearCycles = detector => { detector.cycles = emptyCycles(); };
    return {
        multiMarket: true, skipBusySignals: true, bufferEarlySettlements: true,
        monitorAllContracts: true, prioritizeExecution: true, reportPurchaseBeforeSettlement: true,
        resetOnUnverifiableDisconnect: true, staleBufferedAnalysisOnly: true, capturePrecision: true,
        tickInterval: current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake, maxLosses: 1, profitThreshold: 1 }),
            trades: 0, wins: 0, losses: 0 }),
        createDetector: () => ({ cycles: emptyCycles(), signalId: 0, inTrade: false,
            awaitFreshTick: false, ignoreThroughEpoch: null }),
        evaluate(detector, digit, _risk, current, timestamp, executable = true, available = true, _receivedAt, pipSize) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 || detector.inTrade) return null;
            if (detector.awaitFreshTick) {
                if (!executable || !available) return null;
                if (detector.ignoreThroughEpoch !== null &&
                    (!Number.isInteger(timestamp) || timestamp <= detector.ignoreThroughEpoch)) return null;
                detector.awaitFreshTick = false;
                detector.ignoreThroughEpoch = null;
            }
            const anchor = detector.cycles[digit];
            // Only an anchor armed before this tick can trigger. The third tick
            // may itself equal the anchor, but the entry must be a later one.
            const eligible = anchor.phase === 'armed';
            detector.cycles.forEach(cycle => {
                if (cycle.phase !== 'counting') return;
                cycle.remaining -= 1;
                if (cycle.remaining === 0) { cycle.barrier = digit; cycle.phase = 'armed'; }
            });
            if (eligible) {
                const signal = { tickIndex: ++detector.signalId, anchor: digit, barrier: anchor.barrier,
                    contractType: 'DIGITDIFF', duration: contractDuration, pipSize };
                if (executable && available) detector.inTrade = true;
                else {
                    // The occurrence cannot be traded now. Start a new cycle
                    // from this anchor instead of trading the old signal later.
                    anchor.phase = 'counting';
                    anchor.remaining = 3;
                    anchor.barrier = null;
                    signal.entryPassed = false;
                    signal.reason = executable ? 'A purchase or contract is pending' : 'Historical or stale tick';
                }
                return signal;
            }
            if (anchor.phase === 'idle') { anchor.phase = 'counting'; anchor.remaining = 3; }
            return null;
        },
        reset: clearCycles,
        recordSkip() {},
        recordPurchase: risk => { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) {
                throw new Error('A confirmed settlement with a consistent profit is required.');
            }
            const total = round(risk.totalProfit + outcome.profit);
            if (!Number.isFinite(total)) throw new Error('Invalid calculated profit.');
            risk.totalProfit = total;
            if (outcome.result === 'won') risk.wins += 1;
            else risk.losses += 1;
            risk.stake = risk.initialStake;
        },
        onSettlement(detector, _risk, outcome) {
            clearCycles(detector);
            detector.inTrade = false;
            detector.awaitFreshTick = true;
            const epoch = outcome?.exitTime;
            detector.ignoreThroughEpoch = epoch != null && epoch !== '' && Number.isInteger(Number(epoch)) && Number(epoch) >= 0
                ? Number(epoch) : null;
        },
        statistics: risk => ({ trades: risk.trades, wins: risk.wins, losses: risk.losses, profit: risk.totalProfit,
            winRate: risk.wins + risk.losses ? 100 * risk.wins / (risk.wins + risk.losses) : 0 }),
        formatPattern: signal => `Anchor ${signal.anchor} → Differs ${signal.barrier}`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal') {
                return { message: `Third Tick Anchor Differs | ${event.status === 'submitted' ? 'BUY REQUESTED' : 'SKIPPED'} | Market: ${event.symbol} | Anchor: ${event.anchor} | Recorded digit: ${event.barrier} | Duration: ${event.duration} ticks${event.reason ? ` | ${event.reason}` : ''}`,
                    className: event.status === 'submitted' ? 'journal__text' : 'journal__text--warn' };
            }
            if (event.type === 'purchase') {
                return { message: `Third Tick Anchor Differs | CONTRACT BOUGHT | Market: ${event.signal.symbol} | ID: ${event.contractId} | Anchor: ${event.signal.anchor} | Differs: ${event.signal.barrier} | Duration: ${event.signal.duration} ticks | Stake: ${value(event.stake)} ${currency} | Quoted payout: ${value(event.quotedPayout)} ${currency} | ${summary(event.statistics, currency)}`, className: 'journal__text--success' };
            }
            if (event.type === 'settlement') {
                return { message: `Third Tick Anchor Differs | ${event.result.toUpperCase()} | ID: ${event.contract_id} | Market: ${event.signal.symbol} | Anchor: ${event.signal.anchor} | Differs: ${event.signal.barrier} | Settlement digit: ${value(settlementDigit(event))} | Net profit/loss: ${event.profit} ${currency} | ${summary(event.statistics, currency)}`,
                    className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error' };
            }
            if (event.type === 'stop') return { message: `Third Tick Anchor Differs | STOPPED — ${event.reason} | ${summary(event.statistics, currency)}`, className: 'journal__text--warn' };
            return formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Third Tick Anchor Differs');
        },
    };
};
