import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

export const createAnchorTransitionMatrixStrategy = ({ symbol, windowSize = 1000, random = Math.random, successorMode = 'most' }) => {
    const size = Number(windowSize);
    if (!symbol || !Number.isInteger(size) || size < 2 || size > 1000) {
        throw new Error('Select a market and a history window between 2 and 1000 ticks.');
    }
    if (!['most', 'least', 'over2'].includes(successorMode)) throw new Error('Invalid successor selection mode.');
    const clear = state => {
        state.digits = [];
        state.matrix = Array.from({ length: 10 }, () => Array(10).fill(0));
        state.lastEpoch = null;
    };
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        initialHistoryTicks: size, latestHistory: true, requireConsecutiveInitialHistory: true,
        tickInterval: market => /^1HZ\d+V$/.test(market) ? 1 : /^R_\d+$/.test(market) ? 2 : null,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0 }),
        createDetector: () => { const state = { signalId: 0 }; clear(state); return state; },
        evaluate(state, digit, _risk, market, epoch, executable, available) {
            if (market !== symbol || !Number.isInteger(digit) || digit < 0 || digit > 9 ||
                !Number.isInteger(epoch) || (state.lastEpoch !== null && epoch <= state.lastEpoch)) return null;
            state.lastEpoch = epoch;
            const digits = state.digits;
            if (digits.length) state.matrix[digits[digits.length - 1]][digit] += 1;
            digits.push(digit);
            if (digits.length > size) {
                state.matrix[digits[0]][digits[1]] -= 1;
                digits.shift();
            }
            if (digits.length < size) return null;
            if (successorMode === 'over2') {
                if (!executable || !available) return null;
                const row = state.matrix[digit];
                const maximum = Math.max(...row);
                if (!maximum) return null;
                const successors = row.flatMap((count, successor) => count === maximum ? [successor] : []);
                const successor = successors[Math.floor(random() * successors.length)];
                if (successor <= 2) return null;
                return { tickIndex: ++state.signalId, anchor: digit, successor, barrier: 2, contractType: 'DIGITOVER', duration: 1 };
            }
            if (successorMode === 'least') {
                if (!executable || !available) return null;
                let bestCount = null;
                let bestTotal = 1;
                let anchors = [];
                state.matrix.forEach((row, anchor) => {
                    const total = row.reduce((sum, value) => sum + value, 0);
                    const count = row[digit];
                    if (!total || count !== Math.min(...row)) return;
                    const comparison = bestCount === null ? -1 : count * bestTotal - bestCount * total;
                    if (comparison < 0) {
                        bestCount = count;
                        bestTotal = total;
                        anchors = [anchor];
                    } else if (comparison === 0) {
                        anchors.push(anchor);
                    }
                });
                if (!anchors.length) return null;
                const anchor = anchors[Math.floor(random() * anchors.length)];
                return { tickIndex: ++state.signalId, anchor, trigger: digit, barrier: anchor, contractType: 'DIGITDIFF', duration: 1 };
            }
            if (!executable || !available) return null;
            let bestCount = 0;
            let bestTotal = 1;
            let anchors = [];
            state.matrix.forEach((row, anchor) => {
                const count = row[digit];
                if (!count || count !== Math.max(...row)) return;
                const total = row.reduce((sum, value) => sum + value, 0);
                const comparison = count * bestTotal - bestCount * total;
                if (comparison > 0) {
                    bestCount = count;
                    bestTotal = total;
                    anchors = [anchor];
                } else if (comparison === 0) {
                    anchors.push(anchor);
                }
            });
            if (!anchors.length) return null;
            const anchor = anchors[Math.floor(random() * anchors.length)];
            return { tickIndex: ++state.signalId, anchor, trigger: digit, barrier: anchor, contractType: 'DIGITDIFF', duration: 1 };
        },
        reset: clear,
        recordSkip() {},
        recordPurchase: risk => { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) throw new Error('Invalid settlement');
            risk.totalProfit = round(risk.totalProfit + outcome.profit);
            if (outcome.result === 'won') risk.wins += 1; else risk.losses += 1;
        },
        statistics: risk => ({ trades: risk.trades, wins: risk.wins, losses: risk.losses, profit: risk.totalProfit }),
        formatPattern: signal => successorMode === 'over2'
            ? `Anchor ${signal.anchor} → successor ${signal.successor} → Over 2`
            : `Anchor ${signal.anchor} → Differs ${signal.barrier}`,
        formatJournal: (event, currency) => formatTradeEventJournal({ ...event, statistics: undefined }, currency,
            successorMode === 'least' ? 'Anchor Transition Matrix — Least Frequent Successor'
                : successorMode === 'over2' ? 'Anchor Transition Matrix — Most Frequent Successor Over 2' : 'Anchor Transition Matrix'),
    };
};
