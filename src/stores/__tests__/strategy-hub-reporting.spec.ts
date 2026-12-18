import { observable } from 'mobx';
import { toOpenStrategyHubTransaction, toStrategyHubTransaction } from '@/features/strategy-hub/transaction-bridge';
import TransactionsStore from '../transactions-store';

jest.mock('@/components/shared', () => ({
    formatDate: (value: unknown) => String(value ?? ''),
    isEnded: (contract: { status?: string }) => Boolean(contract.status && contract.status !== 'open'),
}));
jest.mock('@/external/bot-skeleton', () => ({ LogTypes: { PROFIT: 'profit', LOST: 'lost' } }));

it('updates one transaction and shared statistics when a strategy contract settles', () => {
    const client = observable({ loginid: 'VRT1' });
    const root = { run_panel: { run_id: 'strategy-run' } } as never;
    const store = new TransactionsStore(root, { client } as never);
    const open = toOpenStrategyHubTransaction({ account_id: 'VRT1', amount: 0.5, barrier: 3, contract_id: '42', contract_type: 'DIGITOVER', currency: 'USD', duration: 2, purchased_at: 1760000000, symbol: '1HZ100V' });
    const settled = toStrategyHubTransaction({ account_id: 'VRT1', barrier: '3', contract_id: '42', contract_type: 'DIGITOVER', currency: 'USD', duration: '2 ticks', entry_spot: '100.01', exit_spot: '100.02', market: '1HZ100V', payout: '0.95', profit_loss: '0.45', purchased_at: 1760000000, stake: '0.50', status: 'won', strategy_name: 'Combined Digit Momentum', timestamp: '2026-12-17T12:00:00.000Z' }, 'USD');
    store.pushTransaction(open, 'VRT1');
    expect(store.statistics.number_of_runs).toBe(0);
    store.pushTransaction(settled, 'VRT1');
    store.pushTransaction(settled, 'VRT1');
    expect(store.transactions).toHaveLength(1);
    expect(store.transactions[0].data).toMatchObject({ contract_id: 42, status: 'won', barrier: '3', entry_tick: 100.01, exit_tick: 100.02 });
    expect(store.statistics).toMatchObject({ number_of_runs: 1, total_stake: 0.5, total_payout: 0.95, total_profit: 0.45, won_contracts: 1, lost_contracts: 0 });
    store.disposeReactionsFn();
    store.disposeMirrorListener();
});
