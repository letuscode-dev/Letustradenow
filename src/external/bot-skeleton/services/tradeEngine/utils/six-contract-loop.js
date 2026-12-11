import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';

const MAIN_CONTRACTS = [
    { contractType: 'DIGITDIFF', barrier: 9 },
    { contractType: 'DIGITUNDER', barrier: 9 },
    { contractType: 'DIGITUNDER', barrier: 8 },
    { contractType: 'DIGITDIFF', barrier: 0 },
    { contractType: 'DIGITOVER', barrier: 0 },
    { contractType: 'DIGITOVER', barrier: 1 },
];
const labels = { DIGITDIFF: 'Differs', DIGITUNDER: 'Under', DIGITOVER: 'Over', DIGITEVEN: 'Even', DIGITODD: 'Odd' };

export const createSixContractLoopStrategy = ({ symbol, duration = 1, confirmationTicks = 2, recoveryParity = 'EVEN' }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    const count = Number(confirmationTicks);
    if (!market) throw new Error('Select a market for Six-Contract Loop.');
    if (!['EVEN', 'ODD'].includes(recoveryParity)) throw new Error('Select Even or Odd for recovery.');
    const selectedParity = recoveryParity.toLowerCase();
    if (confirmationTicks == null || typeof confirmationTicks === 'boolean' ||
        (typeof confirmationTicks === 'string' && !confirmationTicks.trim()) ||
        !Number.isSafeInteger(count) || count < 1 || count > 1000) {
        throw new Error('Consecutive parity ticks must be an integer from 1 to 1000.');
    }
    const contractDuration = requireTickDuration(duration);
    const tickInterval = current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null;
    const clearParity = detector => { detector.parity = null; detector.consecutive = 0; };
    const mainSignal = (detector, risk) => ({ tickIndex: ++detector.signalId, ...MAIN_CONTRACTS[risk.loopIndex],
        symbol: market, duration: contractDuration, mode: 'main', loopPosition: risk.loopIndex + 1 });
    const describe = signal => `${labels[signal.contractType] || signal.contractType}${signal.barrier == null ? '' : ` ${signal.barrier}`}`;
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        prioritizeExecution: true, reportPurchaseBeforeSettlement: true, staleBufferedAnalysisOnly: true,
        resetOnUnverifiableDisconnect: true, capturePrecision: true, tickInterval,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), mode: 'main', loopIndex: 0, recoverySince: null, trades: 0, wins: 0, losses: 0 }),
        createDetector: () => ({ signalId: 0, lastEpoch: null, parity: null, consecutive: 0, validAfter: 0,
            lastProgressParity: null, lastProgressCount: -1 }),
        evaluate(detector, digit, risk, current, epoch, executable, available, receivedAt = Date.now(), _pipSize, observedLive = false) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9 || !Number.isInteger(epoch) ||
                (detector.lastEpoch !== null && (epoch < detector.lastEpoch || (epoch === detector.lastEpoch && tickInterval(current) !== null)))) return null;
            detector.lastEpoch = epoch;
            if (!available || (!executable && !observedLive)) { clearParity(detector); return null; }
            if (risk.mode === 'main') return executable ? mainSignal(detector, risk) : null;
            if (!Number.isFinite(receivedAt) || receivedAt < Math.max(risk.recoverySince, detector.validAfter)) { clearParity(detector); return null; }
            const parity = digit % 2 === 0 ? 'even' : 'odd';
            if (parity !== selectedParity) { clearParity(detector); return null; }
            detector.consecutive += 1;
            detector.parity = parity;
            // Buffered live ticks contribute to the streak, but an entry must
            // always be triggered by a fresh executable tick.
            if (detector.consecutive < count || !executable) return null;
            clearParity(detector);
            return { tickIndex: ++detector.signalId, symbol: market, duration: contractDuration, mode: 'recovery',
                loopPosition: risk.loopIndex + 1, contractType: recoveryParity === 'EVEN' ? 'DIGITEVEN' : 'DIGITODD' };
        },
        reset(detector) { clearParity(detector); detector.lastEpoch = null; detector.validAfter = Date.now(); detector.lastProgressCount = -1; },
        invalidateLiveTick(detector, _symbol, receivedAt) {
            clearParity(detector);
            detector.validAfter = Number.isFinite(receivedAt) ? receivedAt : Date.now();
            detector.lastProgressCount = -1;
        },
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
            if (outcome.result === 'won') { risk.wins += 1; risk.inARow = 0; risk.stake = risk.initialStake; }
            else { risk.losses += 1; risk.lossCount += 1; risk.inARow += 1; }
        },
        onSettlement(detector, risk, outcome) {
            clearParity(detector);
            detector.lastProgressCount = -1;
            if (outcome.result === 'lost') { risk.mode = 'recovery'; risk.recoverySince = Date.now(); }
            else if (outcome.signal.mode === 'recovery') { risk.mode = 'main'; risk.loopIndex = 0; }
            else { risk.mode = 'main'; risk.loopIndex = (risk.loopIndex + 1) % MAIN_CONTRACTS.length; }
        },
        afterSettlement(detector, risk, outcome) {
            return outcome.result === 'won' ? mainSignal(detector, risk) : null;
        },
        progressEvent(detector, risk, tick) {
            if (risk.mode !== 'recovery' || !tick.executable || !tick.available ||
                (detector.lastProgressCount === detector.consecutive && detector.lastProgressParity === detector.parity)) return null;
            detector.lastProgressCount = detector.consecutive;
            detector.lastProgressParity = detector.parity;
            return { type: 'parity_progress' };
        },
        statistics: (risk, detector) => ({ mode: risk.mode, loopPosition: risk.loopIndex + 1, recoveryParity: selectedParity,
            parity: detector.parity, consecutive: detector.consecutive, required: count,
            stake: risk.stake, profit: risk.totalProfit, trades: risk.trades, wins: risk.wins, losses: risk.losses }),
        formatPattern: describe,
        formatJournal(event, currency) {
            const stats = event.statistics;
            const status = stats ? ` | Mode: ${stats.mode === 'main' ? 'Main loop' : 'Even/Odd recovery'} | Loop position: ${stats.loopPosition}/6 | Recovery choice: ${stats.recoveryParity} | Consecutive parity: ${stats.parity || 'none'} ${stats.consecutive}/${stats.required} | Current stake: ${stats.stake} ${currency} | Total profit/loss: ${stats.profit} ${currency}` : '';
            if (event.type === 'parity_progress') return { message: `Six-Contract Loop | Waiting for the selected parity streak${status}`, className: 'journal__text' };
            if (event.type === 'signal') return { message: `Six-Contract Loop | ${event.status === 'submitted' ? 'BUY REQUESTED' : event.status} | ${describe(event)}${status}`, className: 'journal__text' };
            if (event.type === 'purchase') return { message: `Six-Contract Loop | CONTRACT BOUGHT | ID: ${event.contractId} | ${describe(event.signal)} | Stake: ${event.stake} ${currency}${status}`, className: 'journal__text--success' };
            if (event.type === 'settlement') return { message: `Six-Contract Loop | ${event.result.toUpperCase()} | ID: ${event.contract_id} | ${describe(event.signal)} | Profit/loss: ${event.profit} ${currency}${status}`, className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error' };
            const entry = formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Six-Contract Loop');
            return { ...entry, message: entry.message + status };
        },
    };
};
