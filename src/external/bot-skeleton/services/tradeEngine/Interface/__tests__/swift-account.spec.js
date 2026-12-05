import getBotInterface from '../BotInterface';
import { api_base } from '../../../api/api-base';
import { createMirrorBotSession } from '../../utils/mirror-bot-session';

jest.mock('../../../api/api-base', () => ({ api_base: {} }));
jest.mock('../../utils/mirror-bot-session', () => ({ createMirrorBotSession: jest.fn() }));
jest.mock('../../../../utils/observer', () => ({ observer: { emit: jest.fn(), register: jest.fn(), unregister: jest.fn(), isRegistered: jest.fn() } }));

beforeEach(() => {
    jest.clearAllMocks();
    api_base.account_info = { loginid: 'A', currency: 'USD' };
    api_base.account_id = 'A';
});
it.each(['VRTC123', 'CR123'])('starts the Swift bot for authenticated account %s', async account => {
    api_base.account_info = { loginid: account, currency: 'USD' };
    api_base.account_id = account;
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ75V' } })
        .runSwiftOddOverUnder(1, 'OVER', 2, 40, 2, 10);
    expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({
        account, currency: 'USD', settings: { stake: 1, maxLosses: 2, profitThreshold: 10, symbols: ['1HZ75V'] },
        strategy: expect.objectContaining({ multiMarket: true }),
    }));
});

it('finishes the runner if the bot stops while attachment is still pending', async () => {
    api_base.api = { send: jest.fn() };
    let finish;
    const finished = new Promise(resolve => { finish = resolve; });
    createMirrorBotSession.mockReturnValue({ attach: jest.fn(() => new Promise(() => {})), finished });
    const bot = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ75V' } });
    const running = bot.runSwiftOddOverUnder(1, 'OVER', 2, 40, 5, 10);
    finish();
    await expect(running).resolves.toBeUndefined();
});

it.each([['1HZ75V', ['1HZ75V', 'R_10']], ['R_10', ['R_10']]])(
    'starts random Differs on %s with a distinct R_10 recovery stream',
    async (symbol, symbols) => {
        api_base.api = { send: jest.fn() };
        createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
        await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol } })
            .runRandomDiffersParity(1, 90, 5, 10);
        expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({
            settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols },
            strategy: expect.objectContaining({ multiMarket: true }),
        }));
    }
);

it.each(['VRTC123', 'CR123'])('starts Even/Odd Recovery on the selected market for %s', async account => {
    api_base.account_info = { loginid: account, currency: 'USD' };
    api_base.account_id = account;
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } })
        .runEvenOddRecovery(1, 90, 5, 10);
    expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({
        account, settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ25V'] },
    }));
});

it.each(['VRTC123', 'CR123'])('starts Digit Recurrence Countdown on the selected market for %s', async account => {
    api_base.account_info = { loginid: account, currency: 'USD' };
    api_base.account_id = account;
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } })
        .runDigitRecurrenceCountdown(1);
    expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({
        account, settings: { stake: 1, symbols: ['1HZ25V'] },
    }));
});
