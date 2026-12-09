import { LogTypes } from '../../../../constants/messages';
import { observer } from '../../../../utils/observer';
import { api_base } from '../../../api/api-base';
import Purchase from '../../trade/Purchase';
import { BEFORE_PURCHASE } from '../../trade/state/constants';
import { getPurchaseMarketName, logConfirmedPurchase, purchaseJournalDetails } from '../purchase-journal';

afterEach(() => { jest.restoreAllMocks(); });

it('uses the confirmed Deriv description and preserves contract and transaction IDs', () => {
    const buy = { contract_id: 44596271859, transaction_id: 123, longcode: 'Win payout if the last digit of Volatility 50 (1s) Index is strictly higher than 1 after 1 ticks.' };
    expect(purchaseJournalDetails(buy, { longcode: 'A different proposal description', contractType: 'DIGITUNDER' })).toEqual({
        longcode: buy.longcode, contract_id: 44596271859, transaction_id: 123,
    });
    const emit = jest.spyOn(observer, 'emit');
    logConfirmedPurchase(buy);
    expect(emit).toHaveBeenCalledWith('ui.log.success', { log_type: LogTypes.PURCHASE, extra: purchaseJournalDetails(buy) });
});

it.each([
    ['DIGITOVER', 1, 'Digit Over contract on Volatility 50 (1s) Index with barrier 1 for 1 tick'],
    ['DIGITUNDER', 0, 'Digit Under contract on Volatility 50 (1s) Index with barrier 0 for 1 tick'],
    ['DIGITDIFF', 4, 'Digit Differs contract on Volatility 50 (1s) Index with barrier 4 for 1 tick'],
])('describes a %s purchase when the broker provides no longcode', (contractType, barrier, expected) => {
    const details = purchaseJournalDetails({ contract_id: 5 }, { contractType, market: 'Volatility 50 (1s) Index', barrier, duration: 1, durationUnit: 't' });
    expect(details.longcode).toBe(expected);
});

it('falls back to a proposal description, then known details, and does not invent missing values', () => {
    expect(purchaseJournalDetails({ contract_id: 5 }, { longcode: 'Proposal description', contractType: 'PUT' }).longcode).toBe('Proposal description');
    expect(purchaseJournalDetails({ contract_id: 5 }, { contractType: 'PUT', market: 'R_50' }).longcode).toBe('Fall contract on R_50');
    expect(purchaseJournalDetails({ contract_id: 5 }, {}).longcode).toBeUndefined();
    expect(getPurchaseMarketName('1HZ50V', [{ symbol: '1HZ50V', display_name: 'Volatility 50 (1s) Index' }])).toBe('Volatility 50 (1s) Index');
    expect(getPurchaseMarketName('1HZ50V', null)).toBe('1HZ50V');
});

it('logs only confirmed IDs and isolates observer failures from trade processing', () => {
    const emit = jest.spyOn(observer, 'emit').mockImplementation(() => { throw new Error('listener failed'); });
    expect(() => logConfirmedPurchase({ contract_id: 123, longcode: 'Confirmed' })).not.toThrow();
    emit.mockClear();
    logConfirmedPurchase({ longcode: 'Not confirmed' });
    expect(emit).not.toHaveBeenCalled();
});

it('uses the same journal event for a standard Bot Builder purchase', () => {
    const emit = jest.spyOn(observer, 'emit');
    const Engine = Purchase(class {});
    const engine = new Engine();
    engine.store = { dispatch: jest.fn() };
    engine.accountInfo = { loginid: 'CR123' };
    engine.updateAndReturnTotalRuns = () => 1;
    api_base.active_symbols = [{ symbol: '1HZ50V', display_name: 'Volatility 50 (1s) Index' }];
    const buy = { contract_id: 45, transaction_id: 54, buy_price: 1, longcode: 'Broker contract description.' };
    engine.handlePurchaseSuccess({ buy }, 'DIGITOVER', { parameters: { underlying_symbol: '1HZ50V', barrier: '1', duration: 1, duration_unit: 't' } });
    expect(emit.mock.calls.filter(([name]) => name === 'ui.log.success')).toEqual([['ui.log.success', {
        log_type: LogTypes.PURCHASE, extra: { longcode: buy.longcode, contract_id: 45, transaction_id: 54 },
    }]]);
});

it('journals the separately purchased Fall leg of a Rise/Fall hedge', async () => {
    const oldApi = api_base.api;
    const oldSymbols = api_base.active_symbols;
    const emit = jest.spyOn(observer, 'emit');
    const Engine = Purchase(class {});
    const engine = new Engine();
    engine.store = { getState: () => ({ scope: BEFORE_PURCHASE }) };
    engine.tradeOptions = { amount: 1, symbol: '1HZ50V', duration: 1 };
    engine.data = { proposals: [] };
    engine.selectProposal = jest.fn(() => ({ id: 'proposal', askPrice: 1, longcode: 'Fall proposal description' }));
    engine.purchase = jest.fn(async () => { engine.last_buy = { contract_id: 44, buy_price: 1 }; });
    api_base.active_symbols = [{ symbol: '1HZ50V', display_name: 'Volatility 50 (1s) Index' }];
    api_base.api = { send: jest.fn(async () => ({ buy: { contract_id: 45, transaction_id: 46, buy_price: 1, longcode: 'Fall broker description' } })) };
    try {
        await engine.purchaseRiseFallHedge();
        expect(emit.mock.calls.filter(([name]) => name === 'ui.log.success')).toEqual([['ui.log.success', {
            log_type: LogTypes.PURCHASE, extra: { longcode: 'Fall broker description', contract_id: 45, transaction_id: 46 },
        }]]);
    } finally {
        api_base.api = oldApi;
        api_base.active_symbols = oldSymbols;
    }
});
