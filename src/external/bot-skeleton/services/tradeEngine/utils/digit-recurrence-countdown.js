import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

/** Each observed recurrence arms its own countdown, including overlapping ones. */
export const createDigitRecurrenceCountdownStrategy = ({ symbol }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    if (!market) throw new Error('Select a market for Digit Differs.');
    return {
        multiMarket: true, skipBusySignals: true, bufferEarlySettlements: true,
        resetOnUnverifiableDisconnect: true,
        monitorAllContracts: true, prioritizeExecution: true, reportPurchaseBeforeSettlement: true,
        staleBufferedAnalysisOnly: true, suppressSignalJournal: true, journalSkippedSignals: true, suppressSubmittedSignalJournal: true,
        tickInterval: current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null,
        createRisk: settings => createMirrorRiskState(settings),
        createDetector: () => ({ index: -1, signalId: 0, lastSeen: Array(10).fill(null), due: new Map() }),
        evaluate(detector, digit, _risk, current) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9) return [];
            const index = ++detector.index;
            const due = detector.due.get(index) || [];
            detector.due.delete(index);
            const previous = detector.lastSeen[digit];
            if (previous !== null) {
                const elapsed = index - previous;
                const deadline = index + elapsed;
                const countdowns = detector.due.get(deadline) || [];
                countdowns.push({ digit, elapsed });
                detector.due.set(deadline, countdowns);
            }
            detector.lastSeen[digit] = index;
            return due.map(({ digit: barrier, elapsed }) => ({ tickIndex: ++detector.signalId,
                barrier, elapsed, lastDigit: digit, contractType: 'DIGITDIFF' }));
        },
        reset(detector) {
            detector.index = -1;
            detector.lastSeen.fill(null);
            detector.due.clear();
        },
        recordSkip() {},
        applySettlement(state, settlement, round) {
            if (!settlement || !['won', 'lost'].includes(settlement.result) || !Number.isFinite(settlement.profit) ||
                (settlement.result === 'won' && settlement.profit < 0) || (settlement.result === 'lost' && settlement.profit >= 0)) {
                throw new Error('A confirmed settlement with a consistent profit is required.');
            }
            state.totalProfit = round(state.totalProfit + settlement.profit);
            if (settlement.result === 'lost') { state.lossCount += 1; state.inARow += 1; }
            else state.inARow = 0;
            if (!Number.isFinite(state.totalProfit)) throw new Error('Invalid calculated profit');
        },
        formatPattern: signal => `Differs ${signal.barrier} after ${signal.elapsed} ticks`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal' && event.status === 'skipped') {
                return { message: `Digit Recurrence Countdown | SKIPPED | Market: ${event.symbol} | Differs ${event.barrier} | ${event.reason}`, className: 'journal__text--warn' };
            }
            if (event.type === 'signal' && event.status === 'submitted') {
                return { message: `Digit Recurrence Countdown | BUY REQUEST SENT — awaiting confirmation | Market: ${event.symbol} | Differs ${event.barrier} | Countdown: ${event.elapsed} ticks | Stake: ${event.stake} ${currency}`, className: 'journal__text' };
            }
            const formatted = formatTradeEventJournal(event, currency, 'Digit Recurrence Countdown');
            const current = event.symbol || event.signal?.symbol;
            return { ...formatted, message: `${formatted.message}${current ? ` | Market: ${current}` : ''}` };
        },
    };
};
