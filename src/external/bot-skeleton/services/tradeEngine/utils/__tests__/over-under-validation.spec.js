import { tradeOptionToBuy } from '../helpers';

describe('Over/Under purchase parameters', () => {
    it('builds a direct buy for the current side, stake and prediction', () => {
        const base = { symbol: '1HZ75V', currency: 'USD', duration: 1, duration_unit: 't', basis: 'stake' };
        const over = tradeOptionToBuy('DIGITOVER', { ...base, amount: 1, prediction: 2 });
        const under = tradeOptionToBuy('DIGITUNDER', { ...base, amount: 2, prediction: 7 });
        expect(over).toMatchObject({ buy: '1', price: 1, parameters: { contract_type: 'DIGITOVER', barrier: '2', amount: 1 } });
        expect(under).toMatchObject({ buy: '1', price: 2, parameters: { contract_type: 'DIGITUNDER', barrier: '7', amount: 2 } });
    });
});
