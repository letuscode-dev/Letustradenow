import { createVirtualLossOverRuntime } from './virtual-loss-over-runtime';
import { formatTradeEventJournal } from './trade-event-journal';

const number = (value, label, min, max, integer = false) => {
    if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) throw new Error(`${label} is invalid.`);
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max || (integer && !Number.isInteger(parsed))) throw new Error(`${label} is invalid.`);
    return parsed;
};
const flag = (value, label) => number(value, label, 0, 1, true) === 1;

export const createVirtualLossOverStrategy = ({ symbol, symbols, sharedStake = 1, stake1 = 1, stake2 = 1, useSharedStake = 1,
    enableOver1 = 1, enableOver2 = 1, threshold1 = 2, threshold2 = 3, virtualDuration = 1, actualDuration = 1,
    maxContracts = 1, priority = 'OVER1', takeProfit = 0, stopLoss = 0, maxLosses = 0, maxTrades = 0,
    mode = 'LIVE', autoReconnect = 1 }) => {
    const selected = symbols === undefined ? [symbol] : symbols;
    if (!Array.isArray(selected) || !selected.length || selected.some(market => typeof market !== 'string' || !/^1HZ\d+V$/.test(market.trim()))) {
        throw new Error('Virtual Loss Over requires at least one 1-second Volatility market.');
    }
    const markets = [...new Set(selected.map(market => market.trim()))];
    if (!['OVER1', 'OVER2', 'ALTERNATE', 'BOTH'].includes(priority)) throw new Error('Simultaneous signal priority is invalid.');
    if (!['VIRTUAL', 'LIVE'].includes(mode)) throw new Error('Trading mode is invalid.');
    const config = {
        symbol: markets[0], symbols: markets,
        sharedStake: number(sharedStake, 'Shared stake', Number.MIN_VALUE, Number.MAX_VALUE),
        stake1: number(stake1, 'Over 1 stake', Number.MIN_VALUE, Number.MAX_VALUE),
        stake2: number(stake2, 'Over 2 stake', Number.MIN_VALUE, Number.MAX_VALUE),
        useSharedStake: flag(useSharedStake, 'Shared stake mode'),
        enableOver1: flag(enableOver1, 'Over 1 enabled'), enableOver2: flag(enableOver2, 'Over 2 enabled'),
        threshold1: number(threshold1, 'Over 1 virtual loss threshold (2–3)', 2, 3, true),
        threshold2: number(threshold2, 'Over 2 virtual loss threshold (2–3)', 2, 3, true),
        virtualDuration: number(virtualDuration, 'Virtual duration in ticks (1–3)', 1, 3, true),
        actualDuration: number(actualDuration, 'Actual duration in ticks (1–3)', 1, 3, true),
        maxContracts: number(maxContracts, 'Maximum simultaneous contracts (1–2)', 1, 2, true),
        priority, mode, autoReconnect: flag(autoReconnect, 'Automatic reconnection'),
        takeProfit: number(takeProfit, 'Take profit', 0, Number.MAX_VALUE),
        stopLoss: number(stopLoss, 'Stop loss', 0, Number.MAX_VALUE),
        maxLosses: number(maxLosses, 'Maximum consecutive actual losses', 0, Number.MAX_SAFE_INTEGER, true),
        maxTrades: number(maxTrades, 'Maximum trades per session', 0, Number.MAX_SAFE_INTEGER, true),
    };
    if (!config.enableOver1 && !config.enableOver2) throw new Error('Enable at least one Over tracker.');
    const counts = (stats, symbol) => stats?.trackers?.filter(item => item.symbol === symbol).map(item => `Over ${item.barrier}: virtual ${item.virtualContracts} (${item.virtualWins} wins, ${item.virtualLosses} losses), streak ${item.consecutiveVirtualLosses}, actual ${item.actualTrades} (${item.actualWins} wins, ${item.actualLosses} losses), missed ${item.missedSignals}`).join(' | ') || '';
    return {
        config, createRuntime: createVirtualLossOverRuntime, multiMarket: true, monitorAllContracts: true, waitForAllMarkets: true,
        resetOnUnverifiableDisconnect: true, staleBufferedAnalysisOnly: true, capturePrecision: true,
        autoReconnect: config.autoReconnect,
        tickInterval: current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null,
        formatJournal: (event, currency) => {
            const market = event.symbol || event.signal?.symbol;
            const suffix = counts(event.statistics, market);
            if (event.type === 'signal') return { message: `Virtual Loss Over | BUY REQUESTED | Market: ${market} | Over ${event.barrier} | Stake: ${event.stake} ${currency} | Duration: ${event.duration} ticks | ${suffix}`, className: 'journal__text' };
            if (event.type === 'virtual_signal') return { message: `Virtual Loss Over | VIRTUAL SIGNAL | Market: ${market} | Over ${event.barrier} | ${suffix}`, className: 'journal__text' };
            if (event.type === 'missed') return { message: `Virtual Loss Over | MISSED | Market: ${market} | Over ${event.barrier} | ${event.reason} | ${suffix}`, className: 'journal__text--warn' };
            if (event.type === 'purchase') return { message: `Virtual Loss Over | CONTRACT BOUGHT | Market: ${market} | Over ${event.barrier} | ID: ${event.contractId} | Stake: ${event.stake} ${currency} | ${suffix}`, className: 'journal__text--success' };
            if (event.type === 'settlement') return { message: `Virtual Loss Over | ${event.result.toUpperCase()} | Market: ${market} | Over ${event.signal.barrier} | ID: ${event.contract_id} | Profit/loss: ${event.profit} ${currency} | Session profit: ${event.totalProfit} ${currency} | ${suffix}`, className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error' };
            if (event.type === 'stop') return { message: `Virtual Loss Over | STOPPED — ${event.reason} | Actual trades: ${event.statistics.actualTrades} | Wins: ${event.statistics.actualWins} | Losses: ${event.statistics.actualLosses} | Session profit: ${event.statistics.totalProfit} ${currency}`, className: 'journal__text--warn' };
            return formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Virtual Loss Over');
        },
    };
};
