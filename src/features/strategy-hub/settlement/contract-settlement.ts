/**
 * Phase 1 intentionally has no contract lifecycle handling. Future settlement
 * adapters can normalize completed directly coded strategy contracts here.
 */
export type ContractSettlement = {
    contract_id: string;
    payout: number;
    profit_loss: number;
    status: 'lost' | 'sold' | 'won';
};
