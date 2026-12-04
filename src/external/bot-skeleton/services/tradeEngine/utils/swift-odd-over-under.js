import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

export const createSwiftOddStrategy = ({ side, prediction, payoutPercent }) => {
    const direction = String(side || '').trim().toUpperCase();
    const barrier = Number(prediction);
    const payout = Number(payoutPercent);
    if (!['OVER', 'UNDER'].includes(direction)) throw new Error('Side must be OVER or UNDER.');
    if (prediction == null || typeof prediction === 'boolean' || (typeof prediction === 'string' && !prediction.trim()) ||
        !Number.isInteger(barrier) || barrier < 0 || barrier > 9 ||
        (direction === 'OVER' && barrier === 9) || (direction === 'UNDER' && barrier === 0)) {
        throw new Error('Prediction must be a tradable digit for the selected side.');
    }
    if (payoutPercent == null || typeof payoutPercent === 'boolean' || (typeof payoutPercent === 'string' && !payoutPercent.trim()) ||
        !Number.isFinite(payout) || payout <= 0) throw new Error('Recovery payout percentage must be positive.');
    return {
        multiMarket: true, bufferEarlySettlements: true, monitorAllContracts: true,
        prioritizeExecution: true, reportPurchaseBeforeSettlement: true, skipBusySignals: true,
        staleBufferedAnalysisOnly: true, suppressSignalJournal: true,
        createRisk: settings => {
            const risk = createMirrorRiskState(settings);
            if (!Number.isFinite(risk.initialStake * 100 / payout)) {
                throw new Error('Recovery payout percentage produces an invalid recovery stake.');
            }
            return risk;
        },
        createDetector: () => ({ signalId: 0 }),
        evaluate(detector, digit) {
            if (!Number.isInteger(digit) || digit < 0 || digit > 9 || digit % 2 === 0) return null;
            return { tickIndex: ++detector.signalId, barrier, lastDigit: digit, contractType: `DIGIT${direction}` };
        },
        reset() {},
        recordSkip() {},
        applySettlement(state, settlement, round) {
            if (!settlement || !['won', 'lost'].includes(settlement.result) || !Number.isFinite(settlement.profit) ||
                (settlement.result === 'won' && settlement.profit < 0) || (settlement.result === 'lost' && settlement.profit >= 0)) {
                throw new Error('A confirmed settlement with a consistent profit is required.');
            }
            state.totalProfit = round(state.totalProfit + settlement.profit);
            state.totalLoss = Math.max(0, round(state.totalLoss - settlement.profit));
            if (settlement.result === 'lost') { state.lossCount += 1; state.inARow += 1; }
            else state.inARow = 0;
            state.stake = state.totalLoss > 0 ? Math.max(state.initialStake, round(state.totalLoss * 100 / payout)) : state.initialStake;
            if (!Number.isFinite(state.stake) || state.stake <= 0 || !Number.isFinite(state.totalProfit)) {
                state.stopped = true; state.stopReason = 'Invalid calculated stake or profit';
            } else if (state.totalProfit >= state.profitThreshold) {
                state.stopped = true; state.stopReason = 'Profit threshold reached';
            } else if (state.inARow >= state.maxLosses) {
                state.stopped = true; state.stopReason = 'Maximum consecutive losses reached';
            }
        },
        formatPattern: signal => `Odd ${signal.lastDigit} → ${direction} ${barrier}`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal') {
                if (event.status !== 'submitted') return null;
                return { message: `Swift Odd Over/Under | BUY REQUEST SENT — awaiting confirmation | Market: ${event.symbol} | Last digit: ${event.lastDigit} | ${direction} ${event.barrier} | Stake: ${event.stake} ${currency}`, className: 'journal__text' };
            }
            const formatted = formatTradeEventJournal(event, currency, 'Swift Odd Over/Under');
            return { ...formatted, message: formatted.message.replace('Digit Differs barrier:', `${direction} barrier:`) };
        },
    };
};
