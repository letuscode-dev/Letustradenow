import { toOpenStrategyHubTransaction, toStrategyHubTransaction } from '../transaction-bridge';

describe('Strategy Hub transaction bridge', () => {
    it('represents a confirmed purchase as an open contract', () => {
        expect(toOpenStrategyHubTransaction({ account_id: 'VRT1', amount: 0.5, barrier: 3, contract_id: '42', contract_type: 'DIGITOVER', currency: 'USD', duration: 2, purchased_at: 1760000000, symbol: '1HZ100V' })).toMatchObject({
            barrier: '3', buy_price: 0.5, contract_id: 42, contract_type: 'DIGITOVER', date_start: 1760000000,
            is_sold: 0, status: 'open', underlying_symbol: '1HZ100V',
        });
    });
    it('includes the momentum mode in shared transaction details', () => {
        const strategy_name = 'Combined Digit Momentum | Cluster Only';
        const open = toOpenStrategyHubTransaction({ account_id: 'VRT1', amount: 0.5, barrier: 3, contract_id: '42', contract_type: 'DIGITOVER', currency: 'USD', duration: 2, purchased_at: 1760000000, symbol: '1HZ100V', strategy_name });
        expect(open.display_name).toBe(`1HZ100V · ${strategy_name}`);
        const settled = toStrategyHubTransaction({ barrier: '3', contract_id: '42', contract_type: 'DIGITOVER', duration: '2 ticks', entry_spot: '', exit_spot: '', market: '1HZ100V', payout: '0', profit_loss: '-0.5', stake: '0.5', status: 'lost', strategy_name, timestamp: '2026-12-17T12:00:00.000Z' }, 'USD');
        expect(settled.display_name).toBe(open.display_name);
        expect(settled.underlying_symbol).toBe('1HZ100V');
    });
    it('adapts a settled strategy contract for the shared transaction panels', () => {
        const transaction = toStrategyHubTransaction({
            barrier: '2',
            contract_id: '42',
            contract_type: 'DIGITOVER',
            duration: '2 ticks',
            entry_spot: '100.01',
            exit_spot: '100.23',
            market: '1HZ100V',
            payout: '0.95',
            profit_loss: '0.45',
            stake: '0.50',
            status: 'won',
            strategy_name: 'Identical Digit Pro',
            timestamp: '2026-12-17T12:00:00.000Z',
        }, 'USD');

        expect(transaction).toMatchObject({
            buy_price: 0.5,
            contract_id: 42,
            contract_type: 'DIGITOVER',
            currency: 'USD',
            is_sold: 1,
            profit: 0.45,
            status: 'won',
            tick_count: 2,
            underlying_symbol: '1HZ100V',
        });
    });
});
