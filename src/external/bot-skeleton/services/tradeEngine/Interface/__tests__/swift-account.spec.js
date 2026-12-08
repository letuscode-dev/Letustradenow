import { api_base } from '../../../api/api-base';
import { createMirrorBotSession } from '../../utils/mirror-bot-session';
import getBotInterface from '../BotInterface';

jest.mock('../../../api/api-base', () => ({ api_base: {} }));
jest.mock('../../utils/mirror-bot-session', () => ({ createMirrorBotSession: jest.fn() }));
jest.mock('../../../../utils/observer', () => ({ observer: { emit: jest.fn(), register: jest.fn(), unregister: jest.fn(), isRegistered: jest.fn() } }));

beforeEach(() => {
    jest.clearAllMocks();
    api_base.account_info = { loginid: 'A', currency: 'USD' };
    api_base.account_id = 'A';
});
afterEach(() => {
    for (const [options] of createMirrorBotSession.mock.calls) options.onCleanup?.();
});

it('does not start another bot on an account while a stopped session still monitors its contract', async () => {
    api_base.api = { send: jest.fn() };
    let finish;
    const finished = new Promise(resolve => { finish = resolve; });
    const oldSession = { attach: jest.fn().mockResolvedValue(), finished };
    createMirrorBotSession.mockReturnValue(oldSession);
    const first = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } });
    const running = first.runDigitRecurrenceCountdown(1);
    finish();
    await running;
    const restarted = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(restarted.runDigitRecurrenceCountdown(1)).rejects.toThrow('previous bot');
    expect(createMirrorBotSession).toHaveBeenCalledTimes(1);
    createMirrorBotSession.mock.calls[0][0].onCleanup();
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await expect(restarted.runDigitRecurrenceCountdown(1)).resolves.toBeUndefined();
    expect(createMirrorBotSession).toHaveBeenCalledTimes(2);
});

it('keeps the session guard separate for real and demo accounts', async () => {
    api_base.api = { send: jest.fn() };
    let finish;
    const finished = new Promise(resolve => { finish = resolve; });
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished });
    api_base.account_info = { loginid: 'VRTC123', currency: 'USD' };
    api_base.account_id = 'VRTC123';
    const first = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } });
    const running = first.runDigitRecurrenceCountdown(1);
    finish();
    await running;
    api_base.account_info = { loginid: 'CR123', currency: 'USD' };
    api_base.account_id = 'CR123';
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const second = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(second.runDigitRecurrenceCountdown(1)).resolves.toBeUndefined();
    expect(createMirrorBotSession).toHaveBeenCalledTimes(2);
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

it('passes the configurable countdown recovery settings to the selected-market strategy', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } })
        .runDigitRecurrenceCountdown(2, 1, 40, 'UNDER', 7, 'ABOVE', 5, 3, 2, 20, 4, 30, 15);
    const { strategy, settings } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toEqual({ stake: 2, symbols: ['1HZ25V'] });
    const risk = strategy.createRisk(settings);
    const detector = strategy.createDetector();
    strategy.applySettlement(risk, { result: 'lost', profit: -2, signal: { contractType: 'DIGITDIFF' } }, value => value);
    for (const digit of [6, 7]) expect(strategy.evaluate(detector, digit, risk, '1HZ25V')).toEqual([]);
    expect(strategy.evaluate(detector, 8, risk, '1HZ25V')[0]).toMatchObject({
        contractType: 'DIGITUNDER', barrier: 7, duration: 2,
    });
    expect(risk.stake).toBe(5);
});

it.each([['CR123', undefined], ['UNKNOWN', undefined], ['VRTC123', 0]])(
    'refuses the demo-only hybrid for account %s with virtual flag %s', async (account, is_virtual) => {
        api_base.account_info = { loginid: account, currency: 'USD', is_virtual };
        api_base.account_id = account;
        api_base.api = { send: jest.fn() };
        await expect(getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } })
            .runAnchorPairHybrid(1)).rejects.toThrow('demo account');
        expect(createMirrorBotSession).not.toHaveBeenCalled();
    }
);

it('starts the hybrid on all discovered parity Volatility markets on a demo account', async () => {
    api_base.account_info = { loginid: 'VRTC123', currency: 'USD', is_virtual: 1 };
    api_base.account_id = 'VRTC123';
    api_base.api = { send: jest.fn().mockResolvedValue({ active_symbols: [
        { underlying_symbol: '1HZ10V' }, { underlying_symbol: '1HZ25V' }, { underlying_symbol: 'R_100' },
    ] }) };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } }).runAnchorPairHybrid(2);
    expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({
        account: 'VRTC123', settings: { stake: 2, symbols: ['1HZ10V', '1HZ25V', 'R_100'] }, strategy: expect.objectContaining({ demoOnly: true }),
    }));
    expect(api_base.api.send).toHaveBeenCalledTimes(2);
});

it.each([['VRTC123', 1], ['CR123', 0], ['MF123', 0]])(
    'starts Boundary Bounce for authenticated account %s', async (account, is_virtual) => {
        api_base.account_info = { loginid: account, currency: 'USD', is_virtual };
        api_base.account_id = account;
        api_base.api = { send: jest.fn() };
        createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
        await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: 'R_10' } }).runBoundaryBounce(2);
        expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({ account,
            settings: { stake: 2, symbols: ['R_10'] }, strategy: expect.objectContaining({ multiMarket: true }) }));
        expect(createMirrorBotSession.mock.calls[0][0].strategy.demoOnly).not.toBe(true);
    }
);

it('requires an authenticated account for Boundary Bounce', async () => {
    api_base.account_info = { currency: 'USD' };
    api_base.account_id = '';
    api_base.api = { send: jest.fn() };
    await expect(getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: 'R_10' } })
        .runBoundaryBounce(1)).rejects.toThrow('authenticated account');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it.each(['VRTC123', 'CR123'])('starts Third Tick Anchor Differs on the selected market for %s', async account => {
    api_base.account_info = { loginid: account, currency: 'USD', is_virtual: account.startsWith('VRTC') ? 1 : 0 };
    api_base.account_id = account;
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: 'R_25' } }).runThirdTickAnchorDiffers(2);
    expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({ account,
        settings: { stake: 2, symbols: ['R_25'] }, strategy: expect.objectContaining({ multiMarket: true }) }));
    expect(createMirrorBotSession.mock.calls[0][0].strategy.demoOnly).not.toBe(true);
});

it.each(['VRTC123', 'CR123'])('starts Three Reference Over on the selected market for %s', async account => {
    api_base.account_info = { loginid: account, currency: 'USD', is_virtual: account.startsWith('VRTC') ? 1 : 0 };
    api_base.account_id = account;
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER', 'DIGITUNDER'] },
        tradeOptions: { symbol: 'R_25', amount: 2, duration_unit: 't', basis: 'stake' } }).runThreeReferenceOver(1);
    expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({ account,
        settings: { stake: 2, symbols: ['R_25'] }, strategy: expect.objectContaining({ multiMarket: true }) }));
});

it('starts Three Reference Over with its Over-only workspace', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: 'R_25' } }).runThreeReferenceOver(1);
    expect(createMirrorBotSession).toHaveBeenCalled();
});

it('passes the configured recovery barrier, payout, take profit and stop loss to Three Reference Over', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: 'R_25' } }).runThreeReferenceOver(1, 5, 50, 2, 3);
    const { strategy, settings } = createMirrorBotSession.mock.calls[0][0];
    const risk = strategy.createRisk(settings);
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, value => value);
    expect(risk).toMatchObject({ recovery: true, stake: 3, stopped: false });
    const detector = strategy.createDetector();
    detector.cycles[4] = { phase: 'third', firstDigits: [7, 2, 6], secondDigits: [6, 8, 7] };
    expect(strategy.evaluate(detector, 4, risk, 'R_25')).toMatchObject({ barrier: 5, recovery: true });
    strategy.applySettlement(risk, { result: 'lost', profit: -2 }, value => value);
    expect(risk).toMatchObject({ stopped: true, stopReason: 'Stop loss reached' });
});

it('rejects an incompatible Three Reference Over contract configuration', async () => {
    await expect(getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] },
        tradeOptions: { symbol: 'R_25' } }).runThreeReferenceOver(1)).rejects.toThrow('requires Digit Over');
    await expect(getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITUNDER'] },
        tradeOptions: { symbol: 'R_25' } }).runThreeReferenceOver(1)).rejects.toThrow('requires Digit Over');
    await expect(getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: 'R_25', duration: 1 } }).runThreeReferenceOver(1)).rejects.toThrow('requires a duration of 3 ticks');
});

it('passes the selected market and configured probability thresholds into the Over bot', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: 'R_25' } })
        .runOverProbabilityRecovery(2, 4, 75, 50, 50, 5, 4, 3, 1, 6);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toEqual({ stake: 2, symbols: ['R_25'] });
    const detector = strategy.createDetector();
    const risk = strategy.createRisk(settings);
    [0, 3, 4].forEach(digit => expect(strategy.evaluate(detector, digit, risk, 'R_25')).toBeNull());
    expect(strategy.evaluate(detector, 5, risk, 'R_25')).toMatchObject({ barrier: 1, duration: 3, threshold: 75 });
    strategy.applySettlement(risk, { result: 'lost', profit: -2 }, value => value);
    expect(risk.stake).toBe(6);
    expect(strategy.evaluate(detector, 7, risk, 'R_25')).toBeNull();
    expect(strategy.evaluate(detector, 8, risk, 'R_25')).toMatchObject({ barrier: 6, duration: 3, threshold: 50 });
    strategy.applySettlement(risk, { result: 'lost', profit: -3 }, value => value);
    expect(risk).toMatchObject({ stopped: true, stopReason: 'Stop loss reached' });
});

it('starts the Over bot with the requested default thresholds, barriers and payout', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] }, tradeOptions: { symbol: 'R_25' } })
        .runOverProbabilityRecovery(1);
    const { strategy } = createMirrorBotSession.mock.calls[0][0];
    const risk = strategy.createRisk({ stake: 1 });
    const detector = strategy.createDetector();
    for (const digit of [0, 0, 0, 4, 4, 4, 4, 4, 4]) {
        expect(strategy.evaluate(detector, digit, risk, 'R_25')).toBeNull();
    }
    expect(strategy.evaluate(detector, 4, risk, 'R_25')).toMatchObject({ barrier: 2, threshold: 70 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, value => Math.round(value * 100) / 100);
    expect(risk.stake).toBe(3.5);
    expect(strategy.evaluate(detector, 4, risk, 'R_25')).toMatchObject({ barrier: 2, threshold: 70, recovery: true });
});

it('uses the visible trade options for stake, duration and entry barrier', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const tradeOptions = { symbol: 'R_25', amount: 3, duration: 5, duration_unit: 't', prediction: 1, basis: 'stake' };
    await getBotInterface({ $scope: { stopped: false }, tradeOptions })
        .runOverProbabilityRecovery(1, 4, 75, 50, 95, 0, 0, 3, 2, 6);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toEqual({ stake: 3, symbols: ['R_25'] });
    const detector = strategy.createDetector();
    const risk = strategy.createRisk(settings);
    [0, 2, 3].forEach(digit => strategy.evaluate(detector, digit, risk, 'R_25'));
    expect(strategy.evaluate(detector, 4, risk, 'R_25')).toMatchObject({ barrier: 1, duration: 5 });
});

it.each([
    [{ duration_unit: 'm' }, 'duration must be specified in ticks'],
    [{ basis: 'payout' }, 'requires stake as the trade basis'],
])('rejects incompatible trade options %j', async (options, message) => {
    api_base.api = { send: jest.fn() };
    const bot = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: 'R_25', ...options } });
    await expect(bot.runOverProbabilityRecovery(1)).rejects.toThrow(message);
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it.each([['DIGITUNDER'], ['DIGITOVER', 'DIGITUNDER'], ['DIGITDIFF'], []].map(types => [types]))(
    'rejects a trade type that is not exclusively Digit Over: %j', async contractTypes => {
        api_base.api = { send: jest.fn() };
        const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes }, tradeOptions: { symbol: 'R_25' } });
        await expect(bot.runOverProbabilityRecovery(1)).rejects.toThrow('requires Digit Over');
        expect(createMirrorBotSession).not.toHaveBeenCalled();
    }
);

it('accepts Digit Over in the selected contract parameters', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] }, tradeOptions: { symbol: 'R_25' } });
    await expect(bot.runOverProbabilityRecovery(1)).resolves.toBeUndefined();
    expect(createMirrorBotSession).toHaveBeenCalledTimes(1);
});

it.each([['VRTC123', 1], ['CR123', 0]])(
    'starts Two High Digits Under 8 across every active supported Volatility market for %s',
    async (account, is_virtual) => {
        api_base.account_info = { loginid: account, currency: 'USD', is_virtual };
        api_base.account_id = account;
        api_base.api = { send: jest.fn().mockResolvedValue({ active_symbols: [
            { underlying_symbol: '1HZ10V' },
            { underlying_symbol: 'R_100' },
            { underlying_symbol: 'frxEURUSD' },
        ] }) };
        createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });

        await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } })
            .runLastTwoHighUnderEight(2, 3, 5);

        expect(api_base.api.send).toHaveBeenCalledWith({ active_symbols: 'brief', contract_type: ['DIGITUNDER'] });
        expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({
            account,
            settings: { stake: 2, symbols: ['1HZ10V', 'R_100'] },
            strategy: expect.objectContaining({ multiMarket: true }),
        }));
        expect(createMirrorBotSession.mock.calls[0][0].strategy.demoOnly).not.toBe(true);
        const strategy = createMirrorBotSession.mock.calls[0][0].strategy;
        const detector = strategy.createDetector();
        expect(strategy.evaluate(detector, 8, {}, 'R_100')).toBeNull();
        expect(strategy.evaluate(detector, 9, {}, 'R_100')).toBeNull();
        expect(strategy.evaluate(detector, 8, {}, 'R_100')).toMatchObject({ barrier: 5, duration: 1 });
    }
);

it('does not start the hybrid if stopped during market discovery', async () => {
    api_base.account_info = { loginid: 'VRTC123', currency: 'USD', is_virtual: 1 };
    api_base.account_id = 'VRTC123';
    let finishDiscovery;
    const response = new Promise(resolve => { finishDiscovery = resolve; });
    api_base.api = { send: jest.fn(() => response) };
    const scope = { stopped: false };
    const running = getBotInterface({ $scope: scope, tradeOptions: { symbol: '1HZ25V' } }).runAnchorPairHybrid(1);
    scope.stopped = true;
    finishDiscovery({ active_symbols: [{ underlying_symbol: '1HZ10V' }] });
    await running;
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it('does not start the hybrid after an account switch during market discovery', async () => {
    api_base.account_info = { loginid: 'VRTC123', currency: 'USD', is_virtual: 1 };
    api_base.account_id = 'VRTC123';
    let finishDiscovery;
    const response = new Promise(resolve => { finishDiscovery = resolve; });
    api_base.api = { send: jest.fn(() => response) };
    const running = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } }).runAnchorPairHybrid(1);
    api_base.account_info = { loginid: 'VRTC456', currency: 'USD', is_virtual: 1 };
    finishDiscovery({ active_symbols: [{ underlying_symbol: '1HZ10V' }] });
    await expect(running).rejects.toThrow('account or connection changed');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});
