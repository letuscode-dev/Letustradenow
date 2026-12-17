import type { TContractInfo } from '@/components/summary/summary-card.types';
import type { TradeHistoryRecord } from './trade-history/trade-history';

const toNumber = (value: string) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
};

export type StrategyHubTransaction = TContractInfo & { exit_spot?: number };

/** Adapts settled direct-strategy contracts for the shared Summary and Transactions stores. */
export const toStrategyHubTransaction = (record: TradeHistoryRecord, currency: string): StrategyHubTransaction => ({
    barrier: record.barrier,
    bid_price: toNumber(record.payout),
    buy_price: toNumber(record.stake),
    contract_id: Number(record.contract_id),
    contract_type: record.contract_type,
    currency,
    date_expiry: Math.floor(new Date(record.timestamp).getTime() / 1000),
    date_start: record.timestamp,
    display_name: record.market,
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
