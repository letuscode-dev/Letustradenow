import getBotInterface from '../BotInterface';
import { api_base } from '../../../api/api-base';
import { createMirrorBotSession } from '../../utils/mirror-bot-session';

jest.mock('../../../api/api-base', () => ({ api_base: {} }));
jest.mock('../../utils/mirror-bot-session', () => ({ createMirrorBotSession: jest.fn() }));
jest.mock('../../../../utils/observer', () => ({ observer: { emit: jest.fn(), register: jest.fn(), unregister: jest.fn(), isRegistered: jest.fn() } }));

beforeEach(() => {
    jest.clearAllMocks();
    api_base.account_info = { loginid: 'A', currency: 'USD' }; api_base.account_id = 'A';
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
});
const run = engine => getBotInterface(engine).runEvenOddMultiple(2, 2, 100, 500, 20, 70, 8, 2, 1);

it('discovers only active markets from the supplied strategy in its original order', async () => {
    api_base.api = { send: jest.fn().mockResolvedValue({ active_symbols: [
        { underlying_symbol: 'R_10' }, { symbol: '1HZ100V' }, { symbol: '1HZ10V', is_trading_suspended: 1 }, { symbol: 'frxEURUSD' },
    ] }) };
    await run({ $scope: { stopped: false } });
    expect(api_base.api.send).toHaveBeenCalledWith({ active_symbols: 'brief', contract_type: ['DIGITEVEN', 'DIGITODD'] });
    const options = createMirrorBotSession.mock.calls[0][0];
    expect(options.settings.symbols).toEqual(['1HZ100V', 'R_10']);
    expect(options.strategy.initialHistoryTicks).toBe(20);
});

it('does not start after a stop or an account change during discovery', async () => {
    let resolve;
    api_base.api = { send: jest.fn(() => new Promise(done => { resolve = done; })) };
    const engine = { $scope: { stopped: false } };
    const pending = run(engine);
    engine.$scope.stopped = true;
    resolve({ active_symbols: [{ symbol: '1HZ10V' }] });
    await pending;
    expect(createMirrorBotSession).not.toHaveBeenCalled();
    engine.$scope.stopped = false;
    const pending2 = run(engine);
    api_base.account_info.loginid = 'B';
    resolve({ active_symbols: [{ symbol: '1HZ10V' }] });
    await expect(pending2).rejects.toThrow('account or connection changed');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it('fails safely when no intended markets are available', async () => {
    api_base.api = { send: jest.fn().mockResolvedValue({ active_symbols: [] }) };
    await expect(run({ $scope: { stopped: false } })).rejects.toThrow('No supported Even/Odd');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});
