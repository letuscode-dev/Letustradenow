export type ContractSettlement = {
    contract_id: string;
    entry_spot: number | null;
    exit_spot: number | null;
    payout: number;
    profit_loss: number;
    settled_at: number;
    status: 'lost' | 'sold' | 'won';
};

export type SettlementUpdate = {
    contract_id: string;
    date_expiry?: number;
    entry_spot?: number;
    exit_spot?: number;
    is_sold?: boolean | number;
    payout?: number;
    profit?: number;
    status?: string;
};

export const normalizeSettlement = (update: SettlementUpdate): ContractSettlement | null => {
    const status = update.status?.toLowerCase();
    const settled = Boolean(update.is_sold) || status === 'won' || status === 'lost' || status === 'sold';
    if (!settled || !update.contract_id || !status || !['won', 'lost', 'sold'].includes(status)) return null;

    return {
        contract_id: String(update.contract_id),
        entry_spot: Number.isFinite(update.entry_spot) ? Number(update.entry_spot) : null,
        exit_spot: Number.isFinite(update.exit_spot) ? Number(update.exit_spot) : null,
        payout: Number(update.payout || 0),
        profit_loss: Number(update.profit || 0),
        settled_at: Number(update.date_expiry || Math.floor(Date.now() / 1000)),
        status: status as ContractSettlement['status'],
    };
};

/** Keeps settlement processing idempotent, including repeated WebSocket updates. */
export class SettlementProcessor {
    private readonly processed = new Set<string>();
    private readonly ordered_ids: string[] = [];

    constructor(private readonly capacity = 2000) {}

    accept(update: SettlementUpdate) {
        const settlement = normalizeSettlement(update);
        if (!settlement || this.processed.has(settlement.contract_id)) return null;

        this.processed.add(settlement.contract_id);
        this.ordered_ids.push(settlement.contract_id);
        if (this.ordered_ids.length > this.capacity) {
            const oldest = this.ordered_ids.shift();
            if (oldest) this.processed.delete(oldest);
        }
        return settlement;
    }
}
