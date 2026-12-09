import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';

export const createFrequencyGroupDiffersStrategy = ({ symbol, signalMarket = symbol, executionMarket = symbol, windowSize = 1000, duration = 1 }) => {
    const size = Number(windowSize);
    if (typeof signalMarket !== 'string' || !signalMarket.trim() || typeof executionMarket !== 'string' || !executionMarket.trim() ||
        windowSize == null || typeof windowSize === 'boolean' ||
        (typeof windowSize === 'string' && !windowSize.trim()) || !Number.isInteger(size) || size < 1 || size > 1000) {
        throw new Error('Select both markets and a history window between 1 and 1000 ticks.');
    }
    const signalSymbol = signalMarket.trim();
    const executionSymbol = executionMarket.trim();
    const symbols = [...new Set([signalSymbol, executionSymbol])];
    const contractDuration = requireTickDuration(duration);
    const emptyMarket = () => ({ digits: [], counts: Array(10).fill(0), groupA: [], groupB: [], lastEpoch: null });
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        waitForAllMarkets: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        initialHistoryTicks: size, latestHistory: true, requireConsecutiveInitialHistory: true,
        tickInterval: current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0 }),
        createDetector: () => ({ signalId: 0, markets: new Map(symbols.map(current => [current, emptyMarket()])), executionValid: false }),
        evaluate(state, digit, _risk, current, epoch, executable, available) {
            const market = state.markets.get(current);
            if (!market || !Number.isInteger(digit) || digit < 0 || digit > 9 ||
                !Number.isInteger(epoch) || (market.lastEpoch !== null && epoch <= market.lastEpoch)) return null;
            market.lastEpoch = epoch;
            market.digits.push(digit);
            market.counts[digit] += 1;
            if (market.digits.length > size) market.counts[market.digits.shift()] -= 1;
            if (current === executionSymbol && executable) state.executionValid = true;
            if (market.digits.length < size) return null;
            const ranked = Array.from({ length: 10 }, (_, value) => value)
                .sort((left, right) => market.counts[left] - market.counts[right] || left - right);
            market.groupA = ranked.slice(0, 5);
            market.groupB = ranked.slice(5);
            if (current !== signalSymbol || !executable || !available || !state.executionValid) return null;
            const execution = state.markets.get(executionSymbol);
            if (execution.digits.length < size) return null;
            const position = market.groupA.indexOf(digit);
            if (position < 0) return null;
            return { tickIndex: ++state.signalId, trigger: digit, position: position + 1,
                barrier: execution.groupB[position], symbol: executionSymbol, signalMarket: signalSymbol,
                contractType: 'DIGITDIFF', duration: contractDuration };
        },
        reset(state, current) {
            if (current && state.markets.has(current)) state.markets.set(current, emptyMarket());
            else if (!current) symbols.forEach(market => state.markets.set(market, emptyMarket()));
            if (!current || current === executionSymbol) state.executionValid = false;
        },
        invalidateLiveTick(state, current) {
            if (!current || current === executionSymbol) state.executionValid = false;
        },
        recordSkip() {},
        recordPurchase: risk => { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) throw new Error('Invalid settlement');
            risk.totalProfit = round(risk.totalProfit + outcome.profit);
            if (outcome.result === 'won') risk.wins += 1; else risk.losses += 1;
        },
        statistics: risk => ({ trades: risk.trades, wins: risk.wins, losses: risk.losses, profit: risk.totalProfit }),
        signalMarket: current => current,
        formatPattern: signal => `${signal.signalMarket} Group A digit ${signal.trigger} at position ${signal.position} → ${signal.symbol} Differs ${signal.barrier}`,
        formatJournal: (event, currency) => formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Digit Frequency — Paired Index Differs'),
    };
};
