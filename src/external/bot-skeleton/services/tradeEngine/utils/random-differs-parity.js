import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

export const PARITY_RECOVERY_MARKET = 'R_10';

export const createRandomDiffersParityStrategy = ({ symbol, payoutPercent = 90, random = Math.random }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    const payout = Number(payoutPercent);
    if (!market) throw new Error('Select a market for Digit Differs.');
    if (payoutPercent == null || typeof payoutPercent === 'boolean' ||
        (typeof payoutPercent === 'string' && !payoutPercent.trim()) || !Number.isFinite(payout) || payout <= 0) {
        throw new Error('Recovery payout percentage must be positive.');
    }
    return {
        multiMarket: true, bufferEarlySettlements: true, monitorAllContracts: true, waitForAllMarkets: true,
        prioritizeExecution: true, reportPurchaseBeforeSettlement: true, skipBusySignals: true,
        staleBufferedAnalysisOnly: true, suppressSignalJournal: true,
        // Only known fixed-interval Volatility feeds support gap detection by timestamp.
        tickInterval: current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null,
        createRisk: settings => {
            const risk = createMirrorRiskState(settings);
            if (!Number.isFinite(risk.initialStake * 100 / payout)) {
                throw new Error('Recovery payout percentage produces an invalid recovery stake.');
            }
            return { ...risk, recovery: false };
        },
        createDetector: () => ({ signalId: 0 }),
        evaluate(detector, digit, risk, current, _timestamp, executable = true, available = true) {
            if (!Number.isInteger(digit) || digit < 0 || digit > 9 || !executable || !available) return null;
            if (risk.recovery) {
                if (current !== PARITY_RECOVERY_MARKET) return null;
                return { tickIndex: ++detector.signalId, lastDigit: digit,
                    contractType: digit % 2 ? 'DIGITODD' : 'DIGITEVEN' };
            }
            if (current !== market) return null;
            const value = random();
            if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error('Random digit source returned an invalid value.');
            return { tickIndex: ++detector.signalId, lastDigit: digit, barrier: Math.floor(value * 10), contractType: 'DIGITDIFF' };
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
            state.recovery = state.totalLoss > 0;
            state.stake = state.recovery ? Math.max(state.initialStake, round(state.totalLoss * 100 / payout)) : state.initialStake;
            if (!Number.isFinite(state.stake) || state.stake <= 0 || !Number.isFinite(state.totalProfit)) {
                state.stopped = true; state.stopReason = 'Invalid calculated stake or profit';
            } else if (state.totalProfit >= state.profitThreshold) {
                state.stopped = true; state.stopReason = 'Profit threshold reached';
            } else if (state.inARow >= state.maxLosses) {
                state.stopped = true; state.stopReason = 'Maximum consecutive losses reached';
            }
        },
        formatPattern: signal => signal.contractType === 'DIGITDIFF' ? `Differs ${signal.barrier}` :
            `Recovery ${signal.contractType === 'DIGITODD' ? 'Odd' : 'Even'} after ${signal.lastDigit}`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal' && event.status === 'submitted') {
                const trade = event.contractType === 'DIGITDIFF' ? `Differs ${event.barrier}` :
                    `${event.contractType === 'DIGITODD' ? 'Odd' : 'Even'} (last digit ${event.lastDigit})`;
                return { message: `Random Differs Parity Recovery | BUY REQUEST SENT — awaiting confirmation | Market: ${event.symbol} | ${trade} | Stake: ${event.stake} ${currency}`, className: 'journal__text' };
            }
            const formatted = formatTradeEventJournal(event, currency, 'Random Differs Parity Recovery');
            if (event.type === 'purchase' && event.signal?.contractType !== 'DIGITDIFF') {
                const side = event.signal?.contractType === 'DIGITODD' ? 'Odd' : 'Even';
                formatted.message = formatted.message.replace('Digit Differs barrier: unavailable', `Contract: ${side}`);
            }
            const current = event.symbol || event.signal?.symbol;
            return { ...formatted, message: `${formatted.message}${current ? ` | Market: ${current}` : ''}` };
        },
    };
};
