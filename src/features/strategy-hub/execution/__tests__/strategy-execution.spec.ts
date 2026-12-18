import { createDerivTradingGateway, type DerivApi } from '../strategy-execution';

describe('Deriv Strategy Hub gateway', () => {
    it('does not turn missing settlement values into a confirmed zero', () => {
        let onMessage: ((message: { data?: unknown }) => void) | undefined;
        const api: DerivApi = {
            onMessage: () => ({ subscribe: callback => { onMessage = callback; return { unsubscribe: jest.fn() }; } }),
            send: jest.fn().mockResolvedValue({}),
        };
        const onUpdate = jest.fn();
        const subscription = createDerivTradingGateway(api).subscribe_contract('42', onUpdate);
        onMessage?.({ data: { proposal_open_contract: { contract_id: 42, status: 'lost', is_sold: 1, profit: null, payout: null } } });
        expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ contract_id: '42', profit: undefined, payout: undefined }));
        subscription.unsubscribe();
    });

    it('uses a proposal ID for purchase and releases the contract stream', async () => {
        let onMessage: ((message: { data?: unknown }) => void) | undefined;
        const send = jest.fn((request: Record<string, unknown>) => {
            if (request.proposal) return Promise.resolve({ proposal: { ask_price: 0.5, date_expiry: Math.floor(Date.now() / 1000) + 60, id: 'proposal-1', payout: 0.95 } });
            if (request.buy) return Promise.resolve({ buy: { buy_price: 0.5, contract_id: '42', payout: 0.95, purchase_time: 10 } });
            if (request.proposal_open_contract) return Promise.resolve({ subscription: { id: 'contract-stream-42' } });
            return Promise.resolve({});
        });
        const unsubscribe = jest.fn();
        const api: DerivApi = {
            onMessage: () => ({ subscribe: callback => {
                onMessage = callback;
                return { unsubscribe };
            } }),
            send,
        };
        const gateway = createDerivTradingGateway(api);

        const proposal = await gateway.request_proposal({
            amount: 0.5,
            barrier: 2,
            basis: 'stake',
            contract_type: 'DIGITOVER',
            currency: 'USD',
            duration: 2,
            duration_unit: 't',
            symbol: '1HZ100V',
        });
        await gateway.purchase(proposal.id, 0.5);
        const subscription = gateway.subscribe_contract('42', jest.fn());
        await Promise.resolve();
        subscription.unsubscribe();

        expect(send).toHaveBeenCalledWith(expect.objectContaining({ proposal: 1, underlying_symbol: '1HZ100V' }));
        expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ proposal: 1, symbol: '1HZ100V' }));
        expect(send).toHaveBeenCalledWith({ buy: 'proposal-1', price: 0.5 });
        expect(send).toHaveBeenCalledWith({ contract_id: '42', proposal_open_contract: 1, subscribe: 1 });
        expect(send).toHaveBeenCalledWith({ forget: 'contract-stream-42' });
        expect(unsubscribe).toHaveBeenCalledTimes(1);
        expect(onMessage).toEqual(expect.any(Function));
    });
});
