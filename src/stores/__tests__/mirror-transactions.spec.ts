import { observable, runInAction } from 'mobx';
import { observer as botObserver } from '@/external/bot-skeleton/utils/observer';
import { getStoredItemsByKey } from '@/utils/session-storage';
import * as sessionStorageUtils from '@/utils/session-storage';
import { createMirrorBotSession } from '@/external/bot-skeleton/services/tradeEngine/utils/mirror-bot-session';
import { createSwiftOddStrategy } from '@/external/bot-skeleton/services/tradeEngine/utils/swift-odd-over-under';
import { createAnchorPairHybridStrategy } from '@/external/bot-skeleton/services/tradeEngine/utils/anchor-pair-hybrid';
import { contract_stages } from '@/constants/contract-stage';
import { createTestSignalStrategy } from '../../test-utils/trade-signal-strategy';
import TransactionsStore from '../transactions-store';
import RunPanelStore from '../run-panel-store';
import SummaryCardStore from '../summary-card-store';

jest.mock('@/components/shared', () => ({
    formatDate: (value: unknown) => String(value ?? ''),
    isEnded: (contract: { status?: string }) => Boolean(contract.status && contract.status !== 'open'),
    getIndicativePrice: () => 0,
    isMultiplierContract: () => false,
    isAccumulatorContract: () => false,
}));
jest.mock('@/external/bot-skeleton', () => ({
    LogTypes: { PROFIT: 'profit', LOST: 'lost' },
    observer: jest.requireActual('@/external/bot-skeleton/utils/observer').observer,
    ErrorTypes: {}, MessageTypes: {}, unrecoverable_errors: [],
}));
jest.mock('@/utils/store-helpers', () => ({ helpers: {} }));

describe('mirror contracts in Transactions', () => {
    beforeEach(() => sessionStorage.clear());

    it('shows an actual hybrid purchase and settlement in both the card and Transactions', async () => {
        const client = observable({ loginid: 'VRTC123' });
        const core = { client, common: { is_socket_opened: false }, ui: {} } as any;
        const root = { dbot: {} } as any;
        root.summary_card = new SummaryCardStore(root, core);
        root.run_panel = new RunPanelStore(root, core);
        root.transactions = new TransactionsStore(root, core);
        root.run_panel.run_id = 'hybrid-run';
        root.run_panel.setIsRunning(true);
        root.run_panel.setContractStage(contract_stages.STARTING);
        root.run_panel.registerBotListeners();
        const listeners = new Set<(message: any) => void>();
        const tick = (epoch: number, digit: number) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
            tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
        const api = {
            connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: (listener: (message: any) => void) => {
                listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) };
            } }),
            send: jest.fn(async (request: any) => {
                if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
                if (request.ticks) return tick(100, 4);
                if (request.buy) {
                    expect(request).toEqual({ buy: '1', price: 1, parameters: {
                        amount: 1, basis: 'stake', contract_type: 'DIGITODD', currency: 'USD',
                        duration: 1, duration_unit: 't', underlying_symbol: '1HZ25V',
                    } });
                    return { buy: { contract_id: 777, transaction_id: 88, buy_price: request.price, payout: 1.9 } };
                }
                return {};
            }),
        };
        const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'VRTC123', account: 'VRTC123',
            currency: 'USD', settings: { stake: 1, symbols: ['1HZ25V'] },
            strategy: createAnchorPairHybridStrategy({ symbol: '1HZ25V', anchor: 4 }), journal: jest.fn(),
            onStop: jest.fn(), round: (value: number) => value,
            onContract: (contract: any) => botObserver.emit('mirror.contract', contract) });
        const emit = (data: any) => listeners.forEach(listener => listener({ data }));
        await session.attach();
        [7, 3, 8, 2, 4].forEach((digit, index) => emit(tick(101 + index, digit)));
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(api.send.mock.calls.filter(([request]: any[]) => request.buy)).toHaveLength(1);
        expect(root.summary_card.contract_info).toMatchObject({ contract_id: 777, contract_type: 'DIGITODD', buy_price: 1 });
        expect(root.summary_card.is_contract_loading).toBe(false);
        expect(root.transactions.transactions[0].data).toMatchObject({ contract_id: 777, is_completed: false });
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
            contract_id: 777, status: 'won', sell_price: '1.9', profit: '0.9',
            entry_spot: '100.04', entry_spot_time: 105, exit_spot: '100.07', exit_spot_time: 106,
        } });
        expect(root.summary_card.contract_info).toMatchObject({ contract_id: 777, profit: 0.9, is_sold: 1 });
        expect(root.summary_card.is_contract_completed).toBe(true);
        expect(root.transactions.transactions[0].data).toMatchObject({ contract_id: 777, profit: 0.9, is_completed: true,
            entry_tick: '100.04', entry_tick_time: '105', exit_tick: '100.07', exit_tick_time: '106' });
        root.run_panel.run_id = 'new-run';
        root.run_panel.setContractStage(contract_stages.STARTING);
        botObserver.emit('mirror.contract', { accountID: 'VRTC123', contract_id: 777, status: 'won', is_sold: 1, profit: 0.9 });
        expect(root.run_panel.contract_stage).toBe(contract_stages.STARTING);
        session.stop();
        root.run_panel.unregisterBotListeners();
        root.run_panel.disposeReactionsFn();
        root.summary_card.disposeReactionsFn();
        root.transactions.disposeReactionsFn();
        root.transactions.disposeMirrorListener();
    });

    it('shows confirmed purchases and updates the correct contract after a stop', () => {
        const client = observable({ loginid: 'A' });
        const root = { run_panel: { run_id: 'run-1' } } as any;
        const store = new TransactionsStore(root, { client } as any);
        botObserver.emit('mirror.contract', { accountID: 'A', contract_id: 11, transaction_ids: { buy: 101 },
            status: 'open', date_start: 1, currency: 'USD', buy_price: 0.62, contract_type: 'DIGITDIFF' });
        botObserver.emit('mirror.contract', { accountID: 'A', contract_id: 12, transaction_ids: {},
            status: 'open', date_start: 2, currency: 'USD', buy_price: 0.62, contract_type: 'DIGITDIFF' });
        expect(store.transactions).toHaveLength(2);
        root.run_panel.run_id = 'next-run';
        botObserver.emit('bot.stop');
        // The run panel can unmount while an already-bought contract is settling.
        store.disposeReactionsFn();
        botObserver.emit('mirror.contract', { accountID: 'A', contract_id: 11, transaction_ids: { buy: 101 },
            status: 'won', date_start: 1, currency: 'USD', buy_price: 0.62, payout: 0.67, profit: 0.05 });
        botObserver.emit('mirror.contract', { accountID: 'A', contract_id: 12, transaction_ids: {},
            status: 'won', date_start: 2, currency: 'USD', buy_price: 0.62, payout: 0.67, profit: 0.05 });
        expect(store.transactions).toHaveLength(2);
        expect(store.transactions.find(item => (item.data as any).contract_id === 11)?.data)
            .toMatchObject({ is_completed: true, profit: 0.05, run_id: 'run-1' });
        expect(store.statistics).toMatchObject({ number_of_runs: 2, won_contracts: 2, total_profit: 0.1 });
        expect(getStoredItemsByKey('transaction_cache', {}).A).toHaveLength(2);
        store.disposeMirrorListener();
        const reloaded = new TransactionsStore(root, { client } as any);
        expect(reloaded.transactions).toHaveLength(2);
        expect(reloaded.statistics.total_profit).toBe(0.1);
        reloaded.disposeReactionsFn();
        reloaded.disposeMirrorListener();
    });

    it('attributes late settlements to the original account', () => {
        const client = observable({ loginid: 'B' });
        const store = new TransactionsStore({ run_panel: { run_id: 'run-1' } } as any, { client } as any);
        botObserver.emit('mirror.contract', { accountID: 'A', contract_id: 99, transaction_ids: {}, status: 'lost',
            date_start: 1, currency: 'USD', buy_price: 1, profit: -1 });
        expect(store.transactions).toHaveLength(0);
        expect(getStoredItemsByKey('transaction_cache', {}).A[0].data.contract_id).toBe(99);
        runInAction(() => { client.loginid = 'A'; });
        expect(store.transactions).toHaveLength(1);
        store.disposeReactionsFn();
        store.disposeMirrorListener();
    });

    it('retains legacy tick details and a zero exit spot', () => {
        const client = observable({ loginid: 'A' });
        const store = new TransactionsStore({ run_panel: { run_id: 'run-1' } } as any, { client } as any);
        botObserver.emit('mirror.contract', { accountID: 'A', contract_id: 42, status: 'won',
            buy_price: 1, profit: 0.5, entry_tick: 12.3, entry_tick_time: 11,
            exit_spot: 0, exit_tick: 12.4, exit_tick_time: 12 });
        expect(store.transactions[0].data).toMatchObject({ entry_tick: 12.3, entry_tick_time: '11',
            exit_tick: 0, exit_tick_time: '12' });
        store.disposeReactionsFn();
        store.disposeMirrorListener();
    });

    it('keeps different contracts separate when buy transaction ids are missing', () => {
        const client = observable({ loginid: 'A' });
        const store = new TransactionsStore({ run_panel: { run_id: 'run-1' } } as any, { client } as any);
        for (const contract_id of [21, 22]) {
            botObserver.emit('mirror.contract', { accountID: 'A', contract_id, transaction_ids: {}, status: 'open',
                date_start: 1, currency: 'USD', buy_price: 1 });
        }
        expect(store.transactions).toHaveLength(2);
        store.disposeReactionsFn();
        store.disposeMirrorListener();
    });

    it('persists a current-account contract once, and still persists updates after reactions are disposed', () => {
        const client = observable({ loginid: 'A' });
        const store = new TransactionsStore({ run_panel: { run_id: 'run-1' } } as any, { client } as any);
        const persist = jest.spyOn(sessionStorageUtils, 'setStoredItemsByKey');
        botObserver.emit('mirror.contract', { accountID: 'A', contract_id: 21, transaction_ids: {}, status: 'open',
            date_start: 1, currency: 'USD', buy_price: 1 });
        expect(persist).toHaveBeenCalledTimes(1);
        store.disposeReactionsFn();
        persist.mockClear();
        botObserver.emit('mirror.contract', { accountID: 'A', contract_id: 21, transaction_ids: {}, status: 'won',
            date_start: 1, currency: 'USD', buy_price: 1, payout: 1.1, profit: 0.1 });
        expect(persist).toHaveBeenCalledTimes(1);
        expect(getStoredItemsByKey('transaction_cache', {}).A[0].data.profit).toBe(0.1);
        persist.mockRestore();
        store.disposeMirrorListener();
    });

    it('displays a confirmed mirror purchase and its result even when it settles after stop', async () => {
        const client = observable({ loginid: 'A' });
        const store = new TransactionsStore({ run_panel: { run_id: 'run-1' } } as any, { client } as any);
        let listener: (message: any) => void = () => {};
        const api = {
            connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: (callback: (message: any) => void) => {
                listener = callback; return { unsubscribe: jest.fn() };
            } }),
            send: jest.fn(async (request: any) => {
                if (request.ticks) {
                    const first = { msg_type: 'tick', subscription: { id: 'ticks' },
                        tick: { symbol: '1HZ75V', epoch: 1, quote: 100.07, pip_size: 2 } };
                    listener({ data: first });
                    return first;
                }
                if (request.buy) return { buy: { contract_id: 22054422119, transaction_id: 88, buy_price: 0.62 } };
                if (request.proposal_open_contract) return { proposal_open_contract: { contract_id: request.contract_id, status: 'open' } };
                return {};
            }),
        };
        const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
            settings: { stake: 0.62 }, strategy: createTestSignalStrategy(), journal: jest.fn(), onStop: jest.fn(), round: (value: number) => value,
            onContract: (contract: any) => botObserver.emit('mirror.contract', contract) });
        await session.attach();
        for (const [epoch, quote] of [[2, 100.04], [3, 100.07]]) {
            listener({ data: { msg_type: 'tick', subscription: { id: 'ticks' },
                tick: { symbol: '1HZ75V', epoch, quote, pip_size: 2 } } });
        }
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(store.transactions).toHaveLength(1);
        expect(store.transactions[0].data).toMatchObject({ contract_id: 22054422119, buy_price: 0.62, is_completed: false });
        session.stop();
        listener({ data: { msg_type: 'proposal_open_contract', proposal_open_contract: {
            contract_id: 22054422119, status: 'won', sell_price: 0.67, profit: 0.05,
        } } });
        expect(store.transactions).toHaveLength(1);
        expect(store.transactions[0].data).toMatchObject({ contract_id: 22054422119, profit: 0.05, is_completed: true });
        expect(store.statistics).toMatchObject({ number_of_runs: 1, total_profit: 0.05, total_payout: 0.67 });
        store.disposeReactionsFn();
        store.disposeMirrorListener();
    });

    it('shows a confirmed Swift purchase immediately and updates its final result', async () => {
        const client = observable({ loginid: 'A' });
        const store = new TransactionsStore({ run_panel: { run_id: 'run-1' } } as any, { client } as any);
        let listener: (message: any) => void = () => {};
        const tick = (epoch: number, digit: number) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
            tick: { symbol: '1HZ75V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
        const api = {
            connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: (callback: (message: any) => void) => {
                listener = callback; return { unsubscribe: jest.fn() };
            } }),
            send: jest.fn(async (request: any) => {
                if (request.ticks) { const first = tick(1001, 8); listener({ data: first }); return first; }
                if (request.proposal_open_contract && !request.contract_id) return { subscription: { id: 'all' } };
                if (request.buy) return { buy: { contract_id: 777, buy_price: request.price } };
                return {};
            }),
        };
        const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
            settings: { stake: 5, maxLosses: 2, profitThreshold: 10, symbols: ['1HZ75V'] },
            strategy: createSwiftOddStrategy({ side: 'OVER', prediction: 2, payoutPercent: 40 }), journal: jest.fn(), onStop: jest.fn(), round: (value: number) => value,
            onContract: (contract: any) => botObserver.emit('mirror.contract', contract) });
        await session.attach();
        listener({ data: tick(1002, 9) });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(store.transactions).toHaveLength(1);
        expect(store.transactions[0].data).toMatchObject({ contract_id: 777, contract_type: 'DIGITOVER',
            barrier: 2, tick_count: 1, buy_price: 5, is_completed: false });
        expect((store.transactions[0].data as any).date_start).toBeUndefined();
        listener({ data: { msg_type: 'proposal_open_contract', proposal_open_contract: {
            contract_id: 777, status: 'won', sell_price: 5.48, profit: 0.48,
        } } });
        expect(store.transactions).toHaveLength(1);
        expect(store.transactions[0].data).toMatchObject({ contract_id: 777, profit: 0.48, is_completed: true });
        session.stop();
        store.disposeReactionsFn();
        store.disposeMirrorListener();
    });
});
