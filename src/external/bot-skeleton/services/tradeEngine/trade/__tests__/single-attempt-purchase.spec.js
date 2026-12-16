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
    engine.handlePurchaseSuccess = jest.fn();
    engine.resetPurchaseAttemptOnError = jest.fn(error => { engine.resetPurchaseAttempt(); throw error; });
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
