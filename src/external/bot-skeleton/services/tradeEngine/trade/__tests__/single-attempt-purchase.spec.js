import { api_base } from '../../../api/api-base';
import { contractStatus } from '../../utils/broadcast';
import * as helpers from '../../utils/helpers';
import OpenContract from '../OpenContract';
import Purchase from '../Purchase';
import { BEFORE_PURCHASE } from '../state/constants';

jest.mock('../../../api/api-base', () => ({ api_base: {} }));
jest.mock('../../utils/broadcast', () => ({ contract: jest.fn(), contractStatus: jest.fn(), info: jest.fn() }));
jest.mock('../../utils/helpers', () => ({ ...jest.requireActual('../../utils/helpers'), doUntilDone: jest.fn(action => action()) }));

const setup = send => {
    contractStatus.mockReset();
    const Engine = Purchase(class {}), engine = new Engine();
    engine.store = { getState: () => ({ scope: BEFORE_PURCHASE }) };
    engine.tradeOptions = { symbol: 'JD10', currency: 'USD', amount: 0.35, duration: 1, duration_unit: 't', basis: 'stake' };
    engine.options = { timeMachineEnabled: false };
    engine.handlePurchaseSuccess = jest.fn(response => { engine.last_buy = response.buy; });
    engine.resetPurchaseAttemptOnError = jest.fn(error => { engine.resetPurchaseAttempt(); throw error; });
    engine.data = { contract: {} }; engine.sessionProfit = 0;
    engine.configureMatchingOverUnderRisk(0, false, 2, 0.35);
    api_base.api = { send };
    return engine;
};

it('sends one direct order immediately and locks concurrent entries', async () => {
    let confirm;
    const send = jest.fn(() => new Promise(resolve => { confirm = resolve; }));
    const engine = setup(send);
    const pending = engine.purchase('DIGITEVEN', true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.invocationCallOrder[0]).toBeLessThan(contractStatus.mock.invocationCallOrder[0]);
    await engine.purchase('DIGITODD', true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ buy: '1', price: 0.35, parameters: { contract_type: 'DIGITEVEN' } });
    confirm({ buy: { contract_id: 7 } });
    await pending;
    expect(engine.handlePurchaseSuccess).toHaveBeenCalledTimes(1);
});

it.each([['DIGITOVER', '2'], ['DIGITUNDER', '7']])('sends one %s order with fixed barrier %s', async (type, barrier) => {
    let confirm;
    const send = jest.fn(() => new Promise(resolve => { confirm = resolve; })), engine = setup(send);
    engine.options.contractTypes = ['DIGITOVER', 'DIGITUNDER'];
    Object.assign(engine.tradeOptions, { prediction: 8, barrierOffset: '+4', secondBarrierOffset: '+5', duration: 3 });
    const pending = engine.purchaseMatchingOverUnder(type);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toEqual({ buy: '1', price: 0.35, parameters: {
        amount: 0.35, basis: 'stake', contract_type: type, currency: 'USD', duration: 3,
        duration_unit: 't', underlying_symbol: 'JD10', barrier,
    } });
    await engine.purchaseMatchingOverUnder(type === 'DIGITOVER' ? 'DIGITUNDER' : 'DIGITOVER');
    expect(send).toHaveBeenCalledTimes(1);
    confirm({ buy: { contract_id: 7 } });
    await pending;
    expect(engine.handlePurchaseSuccess).toHaveBeenCalledWith(expect.anything(), type,
        { parameters: expect.objectContaining({ barrier, contract_type: type }) });
    const { purchaseJournalDetails } = require('../../utils/purchase-journal');
    expect(purchaseJournalDetails({ contract_id: 7 }, { contractType: type, barrier }).longcode)
        .toContain(`${type === 'DIGITOVER' ? 'Digit Over' : 'Digit Under'} contract with barrier ${barrier}`);
});

it('fails closed on invalid matching-pair settings and an unconfirmed order', async () => {
    const send = jest.fn(() => Promise.reject({ error: { code: 'DisconnectError' } })), engine = setup(send);
    engine.options.contractTypes = ['DIGITOVER'];
    await expect(engine.purchaseMatchingOverUnder('DIGITOVER')).rejects.toMatchObject({ code: 'ContractCreationFailure' });
    engine.options.contractTypes = ['DIGITOVER', 'DIGITUNDER'];
    await expect(engine.purchaseMatchingOverUnder('DIGITEVEN')).rejects.toMatchObject({ code: 'ContractCreationFailure' });
    engine.tradeOptions.basis = 'payout';
    await expect(engine.purchaseMatchingOverUnder('DIGITUNDER')).rejects.toMatchObject({ code: 'ContractCreationFailure' });
    engine.tradeOptions.basis = 'stake'; engine.is_proposal_subscription_required = true;
    await expect(engine.purchaseMatchingOverUnder('DIGITUNDER')).rejects.toMatchObject({ code: 'ContractCreationFailure' });
    expect(send).not.toHaveBeenCalled();
    engine.is_proposal_subscription_required = false;
    await expect(engine.purchaseMatchingOverUnder('DIGITUNDER')).rejects.toMatchObject({ code: 'ContractCreationFailure' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(engine.is_purchase_attempt_in_progress).toBe(false);
});

it('preserves legacy recovery by default and applies optional Martingale to confirmed settlements', async () => {
    const send = jest.fn()
        .mockResolvedValueOnce({ buy: { contract_id: 1, buy_price: 0.35 } })
        .mockResolvedValueOnce({ buy: { contract_id: 2, buy_price: 0.7 } })
        .mockResolvedValueOnce({ buy: { contract_id: 3, buy_price: 0.35 } });
    const engine = setup(send);
    engine.options.contractTypes = ['DIGITOVER', 'DIGITUNDER'];
    engine.configureMatchingOverUnderRisk(0, true, 2, 0.35);
    await engine.purchaseMatchingOverUnder('DIGITOVER');
    expect(send.mock.calls[0][0].price).toBe(0.35);
    engine.resetPurchaseAttempt();
    engine.data.contract = { contract_id: 1, is_sold: 1, buy_price: 0.35, sell_price: 0 };
    engine.recordMatchingOverUnderSettlement(engine.data.contract);
    engine.sessionProfit = -0.35;
    await engine.purchaseMatchingOverUnder('DIGITUNDER');
    expect(send.mock.calls[1][0].price).toBe(0.7);
    engine.resetPurchaseAttempt();
    engine.data.contract = { contract_id: 2, is_sold: 1, buy_price: 0.7, sell_price: 1 };
    engine.recordMatchingOverUnderSettlement(engine.data.contract);
    engine.sessionProfit = -0.05;
    await engine.purchaseMatchingOverUnder('DIGITOVER');
    expect(send.mock.calls[2][0].price).toBe(0.35);
    const normal = setup(jest.fn(async () => ({ buy: { contract_id: 4, buy_price: 0.55 } })));
    normal.options.contractTypes = ['DIGITOVER', 'DIGITUNDER']; normal.tradeOptions.amount = 0.55;
    await normal.purchaseMatchingOverUnder('DIGITOVER');
    expect(normal.last_buy.buy_price).toBe(0.55);
});

it('stops at the configured session loss and rejects exposure exceeding it', async () => {
    const send = jest.fn(async () => ({ buy: { contract_id: 1, buy_price: 0.35 } })), engine = setup(send);
    engine.options.contractTypes = ['DIGITOVER', 'DIGITUNDER'];
    engine.sessionProfit = 2;
    engine.configureMatchingOverUnderRisk(0.5, false, 2, 0.35);
    expect(engine.matchingOverUnderMayContinue()).toBe(true);
    await engine.purchaseMatchingOverUnder('DIGITOVER');
    engine.resetPurchaseAttempt(); engine.sessionProfit = 1.65;
    engine.recordMatchingOverUnderSettlement({ contract_id: 1, buy_price: 0.35, sell_price: 0 });
    engine.sessionProfit = 100;
    expect(engine.matchingOverUnderRisk.realizedProfit).toBe(-0.35);
    await expect(engine.purchaseMatchingOverUnder('DIGITUNDER')).rejects.toMatchObject({ code: 'ContractCreationFailure' });
    expect(send).toHaveBeenCalledTimes(1);
    engine.matchingOverUnderRisk.realizedProfit = -0.5;
    expect(engine.matchingOverUnderMayContinue()).toBe(false);
    engine.configureMatchingOverUnderRisk(0, false, 2, 0.35);
    engine.matchingOverUnderRisk.realizedProfit = -100;
    expect(engine.matchingOverUnderMayContinue()).toBe(true);
});

it('rejects invalid settings and does not use an unsettled contract for Martingale', async () => {
    const send = jest.fn(async () => ({ buy: { contract_id: 1, buy_price: 0.35 } })), engine = setup(send);
    engine.options.contractTypes = ['DIGITOVER', 'DIGITUNDER'];
    expect(() => engine.configureMatchingOverUnderRisk(-1, false, 2, 0.35)).toThrow();
    expect(() => engine.configureMatchingOverUnderRisk(1, true, 0, 0.35)).toThrow();
    engine.configureMatchingOverUnderRisk(0, true, 2, 0.35);
    await engine.purchaseMatchingOverUnder('DIGITOVER');
    engine.resetPurchaseAttempt();
    engine.data.contract = { contract_id: 1, is_sold: 0, buy_price: 0.35, sell_price: 0 };
    await expect(engine.purchaseMatchingOverUnder('DIGITUNDER')).rejects.toMatchObject({ code: 'ContractCreationFailure' });
    expect(send).toHaveBeenCalledTimes(1);
});

it('continues tracking a sent order if its status display fails', async () => {
    const send = jest.fn(async () => ({ buy: { contract_id: 7 } })), engine = setup(send);
    contractStatus.mockImplementationOnce(() => { throw new Error('display failed'); });
    await engine.purchase('DIGITODD', true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(engine.handlePurchaseSuccess).toHaveBeenCalledTimes(1);
});

it('uses a single confirmed-proposal buy when a proposal subscription is required', async () => {
    const send = jest.fn(async () => ({ buy: { contract_id: 8 } })), engine = setup(send);
    engine.is_proposal_subscription_required = true;
    engine.selectProposal = jest.fn(() => ({ id: 'proposal-id', askPrice: 0.35 }));
    await engine.purchase('DIGITODD', true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ buy: 'proposal-id', price: 0.35 });
    expect(engine.handlePurchaseSuccess).toHaveBeenCalledTimes(1);
});

it('processes an early settlement once after the matching buy is confirmed', async () => {
    let confirm;
    const send = jest.fn(() => new Promise(resolve => { confirm = resolve; }));
    const Engine = Purchase(OpenContract(class {})), engine = new Engine();
    engine.store = { getState: () => ({ scope: BEFORE_PURCHASE }), dispatch: jest.fn() };
    engine.tradeOptions = { symbol: 'JD10', currency: 'USD', amount: 0.35, duration: 1, duration_unit: 't', basis: 'stake' };
    engine.options = { timeMachineEnabled: false };
    engine.data = { contract: {} };
    engine.updateTotals = jest.fn();
    engine.handlePurchaseSuccess = jest.fn(response => { engine.contractId = response.buy.contract_id; });
    api_base.api = { send };
    api_base.account_info = { loginid: 'VRTC-TEST' };
    const pending = engine.purchase('DIGITODD', true);
    const sold = { contract_id: 7, is_sold: 1, transaction_ids: { sell: 3 }, buy_price: 0.35, sell_price: 0.65 };
    engine.processOpenContract(sold);
    engine.processOpenContract({ contract_id: 7, is_sold: 0 });
    engine.processOpenContract({ contract_id: 9, is_sold: 1 });
    expect(engine.updateTotals).not.toHaveBeenCalled();
    confirm({ buy: { contract_id: 7 } });
    await pending;
    expect(engine.updateTotals).toHaveBeenCalledTimes(1);
    expect(engine.updateTotals).toHaveBeenCalledWith(sold);
    expect(engine.data.contract).toBe(sold);
    expect(engine.earlySingleAttemptUpdates.size).toBe(0);
    engine.processOpenContract(sold);
    expect(engine.updateTotals).toHaveBeenCalledTimes(1);
});

it('records an early Matching Pair settlement once and stops at the loss limit', async () => {
    let confirm;
    const send = jest.fn(() => new Promise(resolve => { confirm = resolve; }));
    const Engine = Purchase(OpenContract(class {})), engine = new Engine();
    engine.store = { getState: () => ({ scope: BEFORE_PURCHASE }), dispatch: jest.fn() };
    engine.tradeOptions = { symbol: 'JD10', currency: 'USD', amount: 0.35, duration: 1, duration_unit: 't', basis: 'stake' };
    engine.options = { timeMachineEnabled: false, contractTypes: ['DIGITOVER', 'DIGITUNDER'] };
    engine.data = { contract: {} }; engine.sessionProfit = 0;
    engine.configureMatchingOverUnderRisk(0.35, true, 2, 0.35);
    engine.updateTotals = jest.fn();
    engine.handlePurchaseSuccess = jest.fn(response => { engine.last_buy = response.buy; engine.contractId = response.buy.contract_id; });
    api_base.api = { send }; api_base.account_info = { loginid: 'VRTC-TEST' };
    const pending = engine.purchaseMatchingOverUnder('DIGITOVER');
    const sold = { contract_id: 7, is_sold: 1, transaction_ids: { sell: 3 }, buy_price: 0.35, sell_price: 0 };
    engine.processOpenContract(sold);
    expect(engine.matchingOverUnderRisk.realizedProfit).toBe(0);
    confirm({ buy: { contract_id: 7, buy_price: 0.35 } });
    await pending;
    expect(engine.matchingOverUnderRisk.realizedProfit).toBe(-0.35);
    expect(engine.matchingOverUnderMayContinue()).toBe(false);
    engine.processOpenContract(sold);
    expect(engine.matchingOverUnderRisk.realizedProfit).toBe(-0.35);
});

it.each([
    ['disconnection', () => Promise.reject({ error: { code: 'DisconnectError', message: 'connection lost' } })],
    ['rejected response', () => Promise.resolve({ error: { code: 'RateLimit', message: 'rejected' } })],
    ['missing confirmation', () => Promise.resolve({})],
    ['synchronous failure', () => { throw new Error('socket unavailable'); }],
])('fails closed without a retry on %s', async (_label, sendImpl) => {
    const send = jest.fn(sendImpl), engine = setup(send);
    await expect(engine.purchase('DIGITODD', true)).rejects.toMatchObject({ code: 'ContractCreationFailure',
        message: expect.stringContaining('check the account') });
    expect(send).toHaveBeenCalledTimes(1);
    expect(engine.is_purchase_attempt_in_progress).toBe(false);
    expect(engine.singleAttemptPending).toBe(false);
    expect(engine.earlySingleAttemptUpdates.size).toBe(0);
    expect(engine.handlePurchaseSuccess).not.toHaveBeenCalled();
});

it('retains the existing retry path for ordinary purchase blocks', async () => {
    const send = jest.fn(async () => ({ buy: { contract_id: 7 } })), engine = setup(send);
    helpers.doUntilDone.mockClear();
    await engine.purchase('DIGITEVEN');
    expect(helpers.doUntilDone).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
});

it('keeps the single-attempt policy even when time machine is enabled', async () => {
    const send = jest.fn(() => Promise.reject({ error: { code: 'DisconnectError', message: 'connection lost' } }));
    const engine = setup(send);
    engine.options.timeMachineEnabled = true;
    await expect(engine.purchase('DIGITEVEN', true)).rejects.toMatchObject({ code: 'ContractCreationFailure' });
    expect(send).toHaveBeenCalledTimes(1);
});
