import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

const emptyCycle = () => ({ phase: 'first', firstDigits: [], secondDigits: [] });
const resetSequence = detector => { detector.cycles = Array.from({ length: 10 }, emptyCycle); };
const PAYOUT_PERCENT = 63;
const contractLabel = signal => signal.contractType === 'DIGITOVER' ? `Over ${signal.barrier}` : 'No qualifying trade';

export const createThreeReferenceOverStrategy = ({ symbol }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    if (!market) throw new Error('Select a market before starting Three Reference Over.');
    return {
        multiMarket: true, skipBusySignals: true, bufferEarlySettlements: true,
        monitorAllContracts: true, prioritizeExecution: true, reportPurchaseBeforeSettlement: true,
        resetOnUnverifiableDisconnect: true, staleBufferedAnalysisOnly: true, capturePrecision: true,
        tickInterval: current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), recovery: false, trades: 0, wins: 0, losses: 0 }),
        createDetector: () => ({ cycles: Array.from({ length: 10 }, emptyCycle), signalId: 0 }),
        evaluate(detector, digit, risk, current, _timestamp, executable = true, available = true) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9) return null;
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
                const first = cycle.firstDigits[2];
                const second = cycle.secondDigits[2];
                const recovery = Boolean(risk?.recovery);
                const barrier = recovery ? 3 : 2;
                const over = first > barrier && second > barrier;
                const signal = { tickIndex: ++detector.signalId, reference: digit,
                    firstDigits: [...cycle.firstDigits], secondDigits: [...cycle.secondDigits],
                    barrier: over ? barrier : null, recovery,
                    contractType: over ? 'DIGITOVER' : null, duration: 3 };
                detector.cycles[digit] = emptyCycle();
                if (!signal.contractType || !executable || !available) {
                    signal.entryPassed = false;
                    signal.reason = !signal.contractType ? `Both recorded third digits must be above ${barrier}` :
                        executable ? 'A purchase or contract is pending' : 'Historical or stale tick';
                }
                return signal;
            }
            return null;
        },
        reset: resetSequence,
        recordSkip() {},
        recordPurchase: risk => { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) {
                throw new Error('A confirmed settlement with a consistent profit is required.');
            }
            const total = round(risk.totalProfit + outcome.profit);
            const totalLoss = Math.max(0, round(risk.totalLoss - outcome.profit));
            const stake = totalLoss > 0 ? round(risk.initialStake + totalLoss * 100 / PAYOUT_PERCENT) : risk.initialStake;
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
        },
        statistics: risk => ({ trades: risk.trades, wins: risk.wins, losses: risk.losses, profit: risk.totalProfit,
            winRate: risk.wins + risk.losses ? 100 * risk.wins / (risk.wins + risk.losses) : 0 }),
        signalMarket: current => current,
        formatPattern: signal => `Reference ${signal.reference} → ${contractLabel(signal)}`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal') return {
                message: `Three Reference Over | ${event.status === 'submitted' ? 'BUY REQUESTED' : 'SKIPPED'} | Market: ${event.symbol} | ${event.recovery ? 'Recovery' : 'Entry'} | Reference: ${event.reference} | First digits: ${event.firstDigits.join(', ')} | Second digits: ${event.secondDigits.join(', ')} | ${contractLabel(event)} | Duration: 3 ticks${event.reason ? ` | ${event.reason}` : ''}`,
                className: event.status === 'submitted' ? 'journal__text' : 'journal__text--warn',
            };
            if (event.type === 'purchase') return {
                message: `Three Reference Over | CONTRACT BOUGHT | Market: ${event.signal.symbol} | ID: ${event.contractId} | ${event.signal.recovery ? 'Recovery' : 'Entry'} | Reference: ${event.signal.reference} | ${contractLabel(event.signal)} | Duration: ${event.duration} ticks | Stake: ${event.stake} ${currency}`,
                className: 'journal__text--success',
            };
            if (event.type === 'settlement') return {
                message: `Three Reference Over | ${event.result.toUpperCase()} | ID: ${event.contract_id} | ${contractLabel(event.signal)} | Profit/loss: ${event.profit} ${currency} | Consecutive losses: ${event.inARow} | Unrecovered loss: ${event.totalLoss} ${currency} | Next mode: ${event.totalLoss > 0 ? 'Recovery Over 3' : 'Entry Over 2'} | Next stake: ${event.nextStake} ${currency} | Estimated recovery net payout: ${PAYOUT_PERCENT}%`,
                className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error',
            };
            return formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Three Reference Over');
        },
    };
};
