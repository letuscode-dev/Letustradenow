import { applyMirrorSettlement, createMirrorRiskState } from './mirror-risk';

export const LEAST_DIGIT_WINDOW = 1000;

/** Keep a rolling count for each market and trade the least frequent digit. */
export const leastDigitDecreaseStrategy = {
    multiMarket: true,
    initialHistoryTicks: LEAST_DIGIT_WINDOW,
    bufferEarlySettlements: true,
    monitorAllContracts: true,
    prioritizeExecution: true,
    reportPurchaseBeforeSettlement: true,
    skipBusySignals: true,
    staleBufferedAnalysisOnly: true,
    createRisk: settings => ({ ...createMirrorRiskState(settings),
        rotateMarkets: new Set(settings?.symbols || []).size > 1, lastPurchaseSymbol: null }),
    recordPurchase: (risk, signal) => { risk.lastPurchaseSymbol = signal.symbol; },
    createDetector: () => ({ markets: new Map(), signalId: 0 }),
    evaluate(detector, digit, risk, symbol) {
        if (!Number.isInteger(digit) || digit < 0 || digit > 9) {
            detector.markets.delete(symbol);
            return null;
        }
        let state = detector.markets.get(symbol);
        if (!state) {
            state = { digits: new Uint8Array(LEAST_DIGIT_WINDOW), counts: Array(10).fill(0), next: 0, filled: 0 };
            detector.markets.set(symbol, state);
        }
        if (state.filled < LEAST_DIGIT_WINDOW) {
            state.digits[state.next] = digit;
            state.counts[digit] += 1;
            state.next = (state.next + 1) % LEAST_DIGIT_WINDOW;
            state.filled += 1;
            return null;
        }
        const outgoing = state.digits[state.next];
        state.counts[outgoing] -= 1;
        state.counts[digit] += 1;
        state.digits[state.next] = digit;
        state.next = (state.next + 1) % LEAST_DIGIT_WINDOW;
        const currentCount = Math.min(...state.counts);
        const tiedDigits = state.counts.map((count, index) => count === currentCount ? index : -1).filter(index => index >= 0);
        if (tiedDigits.includes(digit)) return null;
        const barrier = tiedDigits[0];
        const sameMarket = risk?.rotateMarkets && risk.lastPurchaseSymbol === symbol;
        return { tickIndex: ++detector.signalId, barrier, lastDigit: digit,
            ...(sameMarket ? { entryPassed: false, reason: 'Waiting for a different volatility market' } : {}),
            currentPercentage: currentCount / 10, windowSize: LEAST_DIGIT_WINDOW, tiedDigits };
    },
    reset(detector, symbol) {
        if (symbol === undefined) detector.markets.clear();
        else detector.markets.delete(symbol);
    },
    recordSkip() {},
    applySettlement: applyMirrorSettlement,
    formatPattern: signal => `Least digit ${signal.barrier}: ${signal.currentPercentage.toFixed(1)}%`,
};
