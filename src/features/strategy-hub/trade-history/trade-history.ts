export type TradeHistoryRecord = {
    barrier: string;
    contract_id: string;
    contract_type: string;
    duration: string;
    entry_spot: string;
    exit_spot: string;
    market: string;
    payout: string;
    profit_loss: string;
    stake: string;
    status: string;
    strategy_name: string;
    timestamp: string;
};

export const TRADE_HISTORY_COLUMNS: Array<keyof TradeHistoryRecord> = [
    'timestamp',
    'strategy_name',
    'market',
    'contract_type',
    'barrier',
    'duration',
    'stake',
    'entry_spot',
    'exit_spot',
    'payout',
    'profit_loss',
    'contract_id',
    'status',
];

export const toTradeHistoryCsv = (records: TradeHistoryRecord[]) => {
    const escape = (value: string) => `"${String(value).replace(/"/g, '""')}"`;
    return [
        TRADE_HISTORY_COLUMNS.join(','),
        ...records.map(record => TRADE_HISTORY_COLUMNS.map(column => escape(record[column])).join(',')),
    ].join('\n');
};
