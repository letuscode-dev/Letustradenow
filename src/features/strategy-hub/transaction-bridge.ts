import type { TContractInfo } from '@/components/summary/summary-card.types';
import type { TradingEngineSnapshot } from './engine/trading-engine';
import type { TradeHistoryRecord } from './trade-history/trade-history';

const toNumber = (value: string) => {
    if (value.trim() === '') return undefined;
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
};

export type StrategyHubTransaction = TContractInfo & { exit_spot?: number };

export const toOpenStrategyHubTransaction = (contract: NonNullable<TradingEngineSnapshot['active_contract']>): TContractInfo => ({
    barrier: contract.barrier == null ? undefined : String(contract.barrier),
    buy_price: contract.amount,
    contract_id: Number(contract.contract_id),
    contract_type: contract.contract_type,
    currency: contract.currency,
    date_start: contract.purchased_at,
    display_name: contract.strategy_name?.startsWith('Combined Digit Momentum |') ? `${contract.symbol} · ${contract.strategy_name}` : contract.symbol,
    id: contract.contract_id,
    is_sold: 0,
    status: 'open',
    tick_count: contract.duration,
    underlying_symbol: contract.symbol,
});

/** Adapts settled direct-strategy contracts for the shared Summary and Transactions stores. */
export const toStrategyHubTransaction = (record: TradeHistoryRecord, currency: string): StrategyHubTransaction => ({
    barrier: record.barrier,
    bid_price: toNumber(record.payout),
    buy_price: toNumber(record.stake),
    contract_id: Number(record.contract_id),
    contract_type: record.contract_type,
    currency,
    date_expiry: Math.floor(new Date(record.timestamp).getTime() / 1000),
    date_start: record.purchased_at ?? record.timestamp,
    display_name: record.strategy_name.startsWith('Combined Digit Momentum |') ? `${record.market} · ${record.strategy_name}` : record.market,
    entry_spot: toNumber(record.entry_spot),
    exit_tick: toNumber(record.exit_spot),
    exit_spot: toNumber(record.exit_spot),
    id: record.contract_id,
    is_sold: 1,
    payout: toNumber(record.payout),
    profit: toNumber(record.profit_loss),
    sell_price: toNumber(record.payout),
    status: record.status === 'won' ? 'won' : 'lost',
    tick_count: Number(record.duration.match(/\d+/)?.[0] || 0),
    underlying_symbol: record.market,
});
