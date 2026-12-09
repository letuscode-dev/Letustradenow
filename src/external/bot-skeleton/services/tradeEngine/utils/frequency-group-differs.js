import { createMirrorRiskState } from './mirror-risk';
import { requireTickDuration } from './tick-duration';
import { formatTradeEventJournal } from './trade-event-journal';

export const createFrequencyGroupDiffersStrategy = ({ symbol, signalMarket = symbol, executionMarket = symbol, duration = 1 }) => {
    if (typeof signalMarket !== 'string' || !signalMarket.trim() || typeof executionMarket !== 'string' || !executionMarket.trim()) {
        throw new Error('Select both the signal and execution markets.');
    }
    const signalSymbol = signalMarket.trim();
    const executionSymbol = executionMarket.trim();
    const symbols = [...new Set([signalSymbol, executionSymbol])];
    const contractDuration = requireTickDuration(duration);
    const emptyMarket = () => ({ lastEpoch: null });
    const tickInterval = current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null;
    return {
        multiMarket: true, skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        waitForAllMarkets: true,
        staleBufferedAnalysisOnly: true, capturePrecision: true, resetOnUnverifiableDisconnect: true,
        tickInterval,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0 }),
        createDetector: () => ({ signalId: 0, markets: new Map(symbols.map(current => [current, emptyMarket()])), executionValid: false }),
        evaluate(state, digit, _risk, current, epoch, executable, available) {
            const market = state.markets.get(current);
            if (!market || !Number.isInteger(digit) || digit < 0 || digit > 9 ||
                !Number.isInteger(epoch) || (market.lastEpoch !== null && (epoch < market.lastEpoch ||
                    (epoch === market.lastEpoch && tickInterval(current) !== null)))) return null;
            market.lastEpoch = epoch;
            if (current === executionSymbol && executable) state.executionValid = true;
            if (current !== signalSymbol || !executable || !available || !state.executionValid) return null;
            return { tickIndex: ++state.signalId, trigger: digit,
                barrier: digit, symbol: executionSymbol, signalMarket: signalSymbol,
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
        formatPattern: signal => `${signal.signalMarket} digit ${signal.trigger} → ${signal.symbol} Differs ${signal.barrier}`,
        formatJournal: (event, currency) => formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Cross-Market Same Digit Differs'),
    };
};
