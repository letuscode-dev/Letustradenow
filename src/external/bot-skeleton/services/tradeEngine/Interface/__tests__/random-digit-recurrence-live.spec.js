import getBotInterface from '../BotInterface';
import { api_base } from '../../../api/api-base';
import { createRdrsSession } from '../../utils/random-digit-recurrence-session';

jest.mock('../../../api/api-base', () => ({ api_base: {} }));
jest.mock('../../utils/random-digit-recurrence-session', () => ({ createRdrsSession: jest.fn() }));
jest.mock('../../../../utils/observer', () => ({ observer: { emit: jest.fn(), register: jest.fn(), unregister: jest.fn(), isRegistered: jest.fn() } }));

it.each(['VRTC123', 'CR123'])('uses the selected account %s even when a saved workspace passes virtual mode', async account => {
    api_base.api = {};
    api_base.account_info = { loginid: account, currency: 'USD' };
    api_base.account_id = account;
    const session = { engine: { references: [0,1,2,3,4,5,6,7,8,9] }, attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() };
    createRdrsSession.mockReturnValue(session);
    const bot = getBotInterface({ tradeOptions: { symbol: '1HZ75V' }, $scope: { stopped: false } });
    await bot.runRandomDigitRecurrence(1, 1.1, 2, 0, 0, 0, 0);
    expect(createRdrsSession).toHaveBeenCalledWith(expect.objectContaining({ account, currency: 'USD', symbol: '1HZ75V',
        settings: { stake: 1, maxContracts: 2, duration: 3, observationTicks: 3, recoveryPayoutPercent: 40, recovery: true, takeProfit: null, stopLoss: null, maxConsecutiveLosses: null } }));
    expect(session.attach).toHaveBeenCalled();
});


it('returns after stop even if the startup request remains unresolved', async () => {
    api_base.api = {};
    api_base.account_info = { loginid: 'VRTC123', currency: 'USD' };
    api_base.account_id = 'VRTC123';
    let finish;
    const session = { engine: { references: [0,1,2,3,4,5,6,7,8,9] },
        attach: jest.fn(() => new Promise(() => {})), finished: new Promise(resolve => { finish = resolve; }) };
    createRdrsSession.mockReturnValue(session);
    const bot = getBotInterface({ tradeOptions: { symbol: '1HZ75V' }, $scope: { stopped: false } });
    const running = bot.runRandomDigitRecurrence(1, 0, 1, 0, 0, 2, 1, 3, 3);
    finish();
    await expect(running).resolves.toBeUndefined();
});


it('forwards the user-selected recovery payout percentage', async () => {
    api_base.api = {};
    api_base.account_info = { loginid: 'VRTC123', currency: 'USD' };
    const session = { engine: { references: [0] }, attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() };
    createRdrsSession.mockReturnValue(session);
    const bot = getBotInterface({ tradeOptions: { symbol: '1HZ75V' }, $scope: { stopped: false } });
    await bot.runRandomDigitRecurrence(1, 0, 1, 0, 0, 2, 1, 3, 3, 25);
    expect(createRdrsSession).toHaveBeenCalledWith(expect.objectContaining({ settings: expect.objectContaining({ recoveryPayoutPercent: 25 }) }));
});

it('defaults an unconnected recovery payout input to 40%', async () => {
    api_base.api = {};
    api_base.account_info = { loginid: 'VRTC123', currency: 'USD' };
    const session = { engine: { references: [0] }, attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() };
    createRdrsSession.mockReturnValue(session);
    const bot = getBotInterface({ tradeOptions: { symbol: '1HZ75V' }, $scope: { stopped: false } });
    await bot.runRandomDigitRecurrence(1, 0, 1, 0, 0, 2, 1, 3, 3, null);
    expect(createRdrsSession).toHaveBeenCalledWith(expect.objectContaining({ settings: expect.objectContaining({ recoveryPayoutPercent: 40 }) }));
});
