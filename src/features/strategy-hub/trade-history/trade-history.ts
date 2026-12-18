export type TradeHistoryRecord = {
    account_id?: string;
    barrier: string;
    contract_id: string;
    contract_type: string;
    currency?: string;
    duration: string;
    entry_spot: string;
    exit_spot: string;
    market: string;
    payout: string;
    profit_loss: string;
    purchased_at?: number;
    stake: string;
    status: string;
    strategy_name: string;
    timestamp: string;
};
