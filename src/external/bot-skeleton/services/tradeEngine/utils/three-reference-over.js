import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

const emptyCycle = () => ({ phase: 'first', firstDigits: [], secondDigits: [] });
const resetSequence = detector => { detector.cycles = Array.from({ length: 10 }, emptyCycle); detector.latestBusyCandidate = null; };
const contractLabel = signal => signal.contractType === 'DIGITOVER' ? `Over ${signal.barrier}` : 'No qualifying trade';
const numberInRange = (value, label, min, max, integer = false) => {
    if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) throw new Error(`${label} is invalid.`);
    const number = Number(value);
    if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) throw new Error(`${label} is invalid.`);
    return number;
};

export const createThreeReferenceOverStrategy = ({ symbol, recoveryBarrier = 3, payoutPercent = 63, takeProfit = 0, stopLoss = 0, entryDuration = 3, recoveryDuration = 3, useMartingale = false }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    if (!market) throw new Error('Select a market before starting Three Reference Over.');
    const recoveryDigit = numberInRange(recoveryBarrier, 'Recovery Over barrier (0–8)', 0, 8, true);
    const payout = numberInRange(payoutPercent, 'Estimated recovery net payout percent', Number.MIN_VALUE, Number.MAX_VALUE);
    const profitLimit = numberInRange(takeProfit, 'Take profit', 0, Number.MAX_VALUE);
    const lossLimit = numberInRange(stopLoss, 'Stop loss', 0, Number.MAX_VALUE);
    const entryTicks = numberInRange(entryDuration, 'Entry duration in ticks (1–10)', 1, 10, true);
    const recoveryTicks = numberInRange(recoveryDuration, 'Recovery duration in ticks (1–10)', 1, 10, true);
    const stopReasonFor = total => lossLimit > 0 && total <= -lossLimit ? 'Stop loss reached'
        : profitLimit > 0 && total >= profitLimit ? 'Take profit reached' : null;
    const tickInterval = current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null;
    const signalFor = (detector, candidate, risk) => {
        const recovery = Boolean(risk?.recovery);
        const barrier = recovery ? recoveryDigit : 2;
        const over = candidate.firstDigits[2] > barrier && candidate.secondDigits[2] > barrier;
        return { tickIndex: ++detector.signalId, reference: candidate.reference,
            firstDigits: candidate.firstDigits, secondDigits: candidate.secondDigits,
            barrier: over ? barrier : null, recovery,
            contractType: over ? 'DIGITOVER' : null, duration: recovery ? recoveryTicks : entryTicks,
            ...(over ? {} : { entryPassed: false, reason: `Both recorded third digits must be above ${barrier}` }) };
    };
    return {
        multiMarket: true, skipBusySignals: true, bufferEarlySettlements: true,
        monitorAllContracts: true, prioritizeExecution: true, reportPurchaseBeforeSettlement: true,
        resetOnUnverifiableDisconnect: true, staleBufferedAnalysisOnly: true, capturePrecision: true,
        tickInterval,
        createRisk: settings => {
            const risk = createMirrorRiskState({ stake: settings.stake });
            if (!Number.isFinite(risk.initialStake + risk.initialStake * 100 / payout)) {
                throw new Error('Estimated recovery net payout percent produces an invalid recovery stake.');
            }
            return { ...risk, recovery: false, trades: 0, wins: 0, losses: 0 };
        },
        createDetector: () => ({ cycles: Array.from({ length: 10 }, emptyCycle), signalId: 0, latestBusyCandidate: null }),
        evaluate(detector, digit, risk, current, timestamp, executable = true, available = true, receivedAt = Date.now()) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9) return null;
            detector.latestBusyCandidate = null;
            const cycle = detector.cycles[digit];
            // Eligibility is determined before recording this tick. A reference
            // on a recording tick cannot also count as the next occurrence.
            const phase = cycle.phase;
            detector.cycles.forEach(item => {
                if (item.phase === 'recordFirst') {
                    item.firstDigits.push(digit);
                    if (item.firstDigits.length === 3) item.phase = 'second';
                } else if (item.phase === 'recordSecond') {
                    item.secondDigits.push(digit);
                    if (item.secondDigits.length === 3) item.phase = 'third';
                }
            });
            if (phase === 'first') cycle.phase = 'recordFirst';
            else if (phase === 'second') cycle.phase = 'recordSecond';
            else if (phase === 'third') {
                const candidate = { reference: digit, firstDigits: [...cycle.firstDigits],
                    secondDigits: [...cycle.secondDigits], timestamp, receivedAt };
                const signal = signalFor(detector, candidate, risk);
                detector.cycles[digit] = emptyCycle();
                if (executable && !available) detector.latestBusyCandidate = candidate;
                if (signal.contractType && (!executable || !available)) {
                    signal.entryPassed = false;
                    signal.reason = executable ? 'A purchase or contract is pending' : 'Historical or stale tick';
                }
                return signal;
            }
            return null;
        },
        reset: resetSequence,
        invalidateLiveTick: detector => { detector.latestBusyCandidate = null; },
        recordSkip() {},
        recordPurchase: risk => { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) {
                throw new Error('A confirmed settlement with a consistent profit is required.');
            }
            const total = round(risk.totalProfit + outcome.profit);
            const totalLoss = Math.max(0, round(risk.totalLoss - outcome.profit));
            const stopReason = stopReasonFor(total);
            const stake = useMartingale ? risk.stake : (!stopReason && totalLoss > 0 ? round(risk.initialStake + totalLoss * 100 / payout) : risk.initialStake);
            if (!Number.isFinite(total) || !Number.isFinite(totalLoss) || !Number.isFinite(stake) || stake <= 0) {
                throw new Error('Invalid calculated profit or recovery stake.');
            }
            risk.totalProfit = total;
            risk.totalLoss = totalLoss;
            risk.recovery = totalLoss > 0;
            if (outcome.result === 'won') {
                risk.wins += 1;
                risk.inARow = 0;
            } else {
                risk.losses += 1;
                risk.lossCount += 1;
                risk.inARow += 1;
            }
            risk.stake = stake;
            if (stopReason) { risk.stopped = true; risk.stopReason = stopReason; }
        },
        afterSettlement(detector, risk, outcome) {
            const candidate = detector.latestBusyCandidate;
            detector.latestBusyCandidate = null;
            const interval = tickInterval(market);
            const exitTime = outcome?.exitTime;
            const entryTime = outcome?.signal?.timestamp;
            const age = candidate ? Date.now() - candidate.receivedAt : NaN;
            if (!candidate || interval === null || !Number.isInteger(candidate.timestamp) ||
                exitTime == null || exitTime === '' || !Number.isInteger(Number(exitTime)) ||
                candidate.timestamp < Number(exitTime) || !Number.isInteger(entryTime) ||
                candidate.timestamp <= entryTime || !Number.isFinite(age) || age < 0 || age >= interval * 1000) return null;
            const signal = signalFor(detector, candidate, risk);
            return signal.entryPassed === false ? null : { ...signal, timestamp: candidate.timestamp, symbol: market };
        },
        statistics: risk => ({ trades: risk.trades, wins: risk.wins, losses: risk.losses, profit: risk.totalProfit,
            winRate: risk.wins + risk.losses ? 100 * risk.wins / (risk.wins + risk.losses) : 0 }),
        signalMarket: current => current,
        formatPattern: signal => `Reference ${signal.reference} → ${contractLabel(signal)}`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal') return {
                message: `Three Reference Over | ${event.status === 'submitted' ? 'BUY REQUESTED' : 'SKIPPED'} | Market: ${event.symbol} | ${event.recovery ? 'Recovery' : 'Entry'} | Reference: ${event.reference} | First digits: ${event.firstDigits.join(', ')} | Second digits: ${event.secondDigits.join(', ')} | ${contractLabel(event)} | Duration: ${event.duration} ticks${event.reason ? ` | ${event.reason}` : ''}`,
                className: event.status === 'submitted' ? 'journal__text' : 'journal__text--warn',
            };
            if (event.type === 'purchase') return {
                message: `Three Reference Over | CONTRACT BOUGHT | Market: ${event.signal.symbol} | ID: ${event.contractId} | ${event.signal.recovery ? 'Recovery' : 'Entry'} | Reference: ${event.signal.reference} | ${contractLabel(event.signal)} | Duration: ${event.duration} ticks | Stake: ${event.stake} ${currency}`,
                className: 'journal__text--success',
            };
            if (event.type === 'settlement') return {
                message: `Three Reference Over | ${event.result.toUpperCase()} | ID: ${event.contract_id} | ${contractLabel(event.signal)} | Profit/loss: ${event.profit} ${currency} | Consecutive losses: ${event.inARow} | Unrecovered loss: ${event.totalLoss} ${currency} | ${stopReasonFor(event.totalProfit) ? `Stopping: ${stopReasonFor(event.totalProfit)}` : `Next mode: ${event.totalLoss > 0 ? `Recovery Over ${recoveryDigit}` : 'Entry Over 2'} | Next stake: ${event.nextStake} ${currency}`} | Estimated recovery net payout: ${payout}% | Stop loss: ${lossLimit || 'off'} | Take profit: ${profitLimit || 'off'}`,
                className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error',
            };
            return formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Three Reference Over');
        },
    };
};
