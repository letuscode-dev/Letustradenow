import { api_base } from '../../../api/api-base';
import { createMirrorBotSession } from '../../utils/mirror-bot-session';
import getBotInterface from '../BotInterface';
import { observer } from '../../../../utils/observer';

jest.mock('../../../api/api-base', () => ({ api_base: {} }));
jest.mock('../../utils/mirror-bot-session', () => ({ createMirrorBotSession: jest.fn() }));
jest.mock('../../../../utils/observer', () => ({ observer: { emit: jest.fn(), register: jest.fn(), unregister: jest.fn(), isRegistered: jest.fn() } }));

beforeEach(() => {
    jest.clearAllMocks();
    api_base.account_info = { loginid: 'A', currency: 'USD' };
    api_base.account_id = 'A';
});

it.each([true, false])('starts Adaptive Conditional Digit Avoidance with configured risk and martingale enabled=%s', async enabled => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] },
        tradeOptions: { symbol: '1HZ25V', amount: 3, duration: 2, duration_unit: 't', basis: 'stake' } });
    await bot.runAdaptiveConditionalDigitAvoidance(1, 1000, 95, 100, 2, 15, 8, 2, enabled);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toMatchObject({ stake: 3, symbols: ['1HZ25V'], takeProfit: 15, stopLoss: 8, martingale: enabled ? 2 : 1 });
    expect(strategy.initialHistoryTicks).toBe(1000);
    createMirrorBotSession.mock.calls[0][0].onCleanup();
});

it('rejects wrong contract type and invalid martingale selection for Adaptive Conditional Digit Avoidance', async () => {
    const wrongType = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(wrongType.runAdaptiveConditionalDigitAvoidance(1)).rejects.toThrow('requires Digit Differs');
    const wrongFlag = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(wrongFlag.runAdaptiveConditionalDigitAvoidance(1, 1000, 95, 100, 2, 0, 0, 2, 'false')).rejects.toThrow('true or false');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it.each([true, false])('starts Unchanged Percentage Differs with configured risk and martingale enabled=%s', async enabled => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] },
        tradeOptions: { symbol: '1HZ25V', amount: 3, duration: 2, duration_unit: 't', basis: 'stake' } });
    await bot.runUnchangedPercentageDiffers(1, 100, 15, 8, 2, enabled);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toMatchObject({ stake: 3, symbols: ['1HZ25V'], takeProfit: 15, stopLoss: 8, martingale: enabled ? 2 : 1 });
    expect(strategy.initialHistoryTicks).toBe(100);
    createMirrorBotSession.mock.calls[0][0].onCleanup();
});

it('rejects incompatible trade types and non-boolean martingale selection for Unchanged Percentage Differs', async () => {
    const wrongType = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(wrongType.runUnchangedPercentageDiffers(1)).rejects.toThrow('requires Digit Differs');
    const invalidFlag = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(invalidFlag.runUnchangedPercentageDiffers(1, 100, 0, 0, 2, 'false')).rejects.toThrow('true or false');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it.each([true, false])('starts Dual Digit Momentum with selected risk settings and martingale enabled=%s', async enabled => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER', 'DIGITUNDER'] },
        tradeOptions: { symbol: '1HZ25V', amount: 3, duration: 2, duration_unit: 't', basis: 'stake' } });
    await bot.runDualDigitMomentum(1, 100, 20, 0, 15, 8, 2, enabled);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toMatchObject({ stake: 3, symbols: ['1HZ25V'], takeProfit: 15, stopLoss: 8, martingale: enabled ? 2 : 1 });
    expect(strategy.initialHistoryTicks).toBe(100);
});

it('rejects a single contract type when both trade directions are selected', async () => {
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(bot.runDualDigitMomentum(1)).rejects.toThrow('Trade parameters must include');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it.each([['OVER', 'DIGITOVER'], ['UNDER', 'DIGITUNDER']])('starts %s mode with its matching selected contract type', async (mode, type) => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: [type] },
        tradeOptions: { symbol: '1HZ25V', amount: 1, duration: 1, duration_unit: 't', basis: 'stake' } });
    // Legacy short-window and minimum inputs must not filter the new strategy.
    await bot.runDualDigitMomentum(1, 10, 4, 99, 0, 0, 2, true, mode);
    const { strategy } = createMirrorBotSession.mock.calls[0][0], state = strategy.createDetector(), risk = strategy.createRisk({ stake: 1 });
    Array(10).fill(4).forEach((digit, i) => strategy.evaluate(state, digit, risk, '1HZ25V', i + 1, false, true));
    expect(strategy.evaluate(state, 5, risk, '1HZ25V', 11, true, true)).toBeNull();
    expect(strategy.evaluate(state, mode === 'OVER' ? 8 : 1, risk, '1HZ25V', 12, true, true)).toMatchObject({ contractType: type });
    createMirrorBotSession.mock.calls[0][0].onCleanup();
});

it.each([['OVER', 'DIGITUNDER'], ['UNDER', 'DIGITOVER']])('rejects %s mode when the selected contract type is %s', async (mode, type) => {
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: [type] }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(bot.runDualDigitMomentum(1, 100, 20, 0, 0, 0, 2, true, mode)).rejects.toThrow('Trade parameters must include');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it.each([true, false])('starts Dominant Digit Momentum with configured risk and martingale enabled=%s', async enabled => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: '1HZ25V', amount: 3, duration: 2, duration_unit: 't', basis: 'stake', prediction: 2 } });
    await bot.runDominantDigitMomentum(1, 100, 20, 2, 80, 0, 15, 8, 2, enabled);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toMatchObject({ stake: 3, symbols: ['1HZ25V'], takeProfit: 15, stopLoss: 8, martingale: enabled ? 2 : 1 });
    expect(strategy.initialHistoryTicks).toBe(100);
});

it('coalesces momentum dashboard updates and cancels pending updates on cleanup', async () => {
    jest.useFakeTimers();
    try {
        api_base.api = { send: jest.fn() };
        createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
        const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
            tradeOptions: { symbol: '1HZ25V', amount: 1, duration: 1, duration_unit: 't', basis: 'stake', prediction: 2 } });
        await bot.runDominantDigitMomentum(1);
        const callbacks = createMirrorBotSession.mock.calls[0][0];
        callbacks.journal({ type: 'matrix_progress', statistics: { overPercent: 65 } });
        callbacks.journal({ type: 'matrix_progress', statistics: { overPercent: 70 } });
        expect(observer.emit).not.toHaveBeenCalledWith('dominant_momentum.dashboard', expect.anything());
        jest.runOnlyPendingTimers();
        expect(observer.emit).toHaveBeenCalledTimes(1);
        expect(observer.emit).toHaveBeenCalledWith('dominant_momentum.dashboard', expect.objectContaining({ overPercent: 70 }));
        callbacks.journal({ type: 'matrix_progress', statistics: { overPercent: 75 } });
        callbacks.onCleanup();
        jest.runOnlyPendingTimers();
        expect(observer.emit).toHaveBeenCalledTimes(1);
    } finally { jest.useRealTimers(); }
});

it('builds dual momentum dashboard data only for the latest queued update and cancels on cleanup', async () => {
    jest.useFakeTimers();
    try {
        api_base.api = { send: jest.fn() };
        createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
        const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER', 'DIGITUNDER'] },
            tradeOptions: { symbol: '1HZ25V', amount: 1, duration: 1, duration_unit: 't', basis: 'stake' } });
        await bot.runDualDigitMomentum(1);
        const callbacks = createMirrorBotSession.mock.calls[0][0], getFirst = jest.fn(() => ({ reason: 'old', profit: 0 })),
            getLast = jest.fn(() => ({ reason: 'latest', profit: 2 }));
        callbacks.journal({ type: 'matrix_progress', get statistics() { return getFirst(); } });
        callbacks.journal({ type: 'matrix_progress', get statistics() { return getLast(); } });
        expect(getFirst).not.toHaveBeenCalled(); expect(getLast).not.toHaveBeenCalled();
        jest.runOnlyPendingTimers();
        expect(getFirst).not.toHaveBeenCalled(); expect(getLast).toHaveBeenCalledTimes(1);
        expect(observer.emit).toHaveBeenCalledWith('dual_digit_momentum.dashboard', expect.objectContaining({ reason: 'latest', profit: 2 }));
        callbacks.journal({ type: 'matrix_progress', get statistics() { return getFirst(); } });
        callbacks.onCleanup(); jest.runOnlyPendingTimers();
        expect(getFirst).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
});

it('validates and starts Adaptive Reset Probability Matrix with the configured settings', async () => {
    const available = ['RESETCALL', 'RESETPUT'].map(contract_type => ({ contract_type, min_contract_duration: '20s', max_contract_duration: '2h', expiry_type: 'intraday' }));
    api_base.api = { send: jest.fn().mockResolvedValue({ contracts_for: { available } }) };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['RESETCALL', 'RESETPUT'] },
        tradeOptions: { symbol: '1HZ75V', amount: 2, duration: 2, duration_unit: 'm', basis: 'stake' } });
    await bot.runAdaptiveResetProbability(1, 10000, 5, 75, 100, 2, 15, 8, 2, false);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(api_base.api.send).toHaveBeenCalledWith({ contracts_for: '1HZ75V' });
    expect(settings).toMatchObject({ stake: 2, takeProfit: 15, stopLoss: 8, martingale: 1 });
    expect(strategy).toMatchObject({ initialHistoryTicks: 10000, historyPageSize: 2000, abortOnHistoryFailure: true });
});

it.each([true, false])('validates Reset contract availability and starts with martingale enabled=%s', async enabled => {
    const available = ['RESETCALL', 'RESETPUT'].map(contract_type => ({ contract_type, min_contract_duration: '1m', max_contract_duration: '1h', expiry_type: 'intraday' }));
    api_base.api = { send: jest.fn().mockResolvedValue({ contracts_for: { available } }) };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['RESETCALL', 'RESETPUT'] },
        tradeOptions: { symbol: '1HZ75V', amount: 3, duration: 2, duration_unit: 'm', basis: 'stake' } });
    await bot.runTickExhaustionReset(1, 5, 15, 8, enabled ? 2 : 0, enabled);
    expect(api_base.api.send).toHaveBeenCalledWith({ contracts_for: '1HZ75V' });
    expect(createMirrorBotSession.mock.calls[0][0].settings).toMatchObject({ stake: 3, symbols: ['1HZ75V'], takeProfit: 15, stopLoss: 8, martingale: enabled ? 2 : 1 });
});

it('does not start Reset bot when one required contract or its duration is unavailable', async () => {
    api_base.api = { send: jest.fn().mockResolvedValue({ contracts_for: { available: [
        { contract_type: 'RESETCALL', min_contract_duration: '1m', max_contract_duration: '1h', expiry_type: 'intraday' },
    ] } }) };
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['RESETCALL', 'RESETPUT'] },
        tradeOptions: { symbol: '1HZ75V', duration: 2, duration_unit: 'm' } });
    await expect(bot.runTickExhaustionReset(1)).rejects.toThrow('RESETPUT');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it('does not start Reset bot if the account changes while contract availability is checked', async () => {
    let resolveContracts;
    api_base.api = { send: jest.fn(() => new Promise(resolve => { resolveContracts = resolve; })) };
    const bot = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ75V', duration: 2, duration_unit: 'm' } });
    const pending = bot.runTickExhaustionReset(1);
    api_base.account_info = { loginid: 'OTHER', currency: 'USD' };
    resolveContracts({ contracts_for: { available: [] } });
    await expect(pending).rejects.toThrow('account or connection changed');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it('does not start Reset bot if the user stops while contract availability is checked', async () => {
    let resolveContracts;
    api_base.api = { send: jest.fn(() => new Promise(resolve => { resolveContracts = resolve; })) };
    const scope = { stopped: false };
    const bot = getBotInterface({ $scope: scope, tradeOptions: { symbol: '1HZ75V', duration: 2, duration_unit: 'm' } });
    const pending = bot.runTickExhaustionReset(1);
    scope.stopped = true;
    resolveContracts({ contracts_for: { available: [] } });
    await expect(pending).resolves.toBeUndefined();
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it('starts Digit Frequency Rise Over 2 with the selected duration and configured controls', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: '1HZ25V', amount: 3, duration: 2, duration_unit: 't', basis: 'stake', prediction: 2 } });
    await bot.runDigitFrequencyRiseOver(1, 250, 15, 8, 80);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toMatchObject({ stake: 3, symbols: ['1HZ25V'], takeProfit: 15, stopLoss: 8, martingale: 1 });
    expect(strategy.initialHistoryTicks).toBe(250);
    const risk = strategy.createRisk(settings);
    strategy.applySettlement(risk, { result: 'lost', profit: -3 }, value => value);
    expect(risk.stake).toBe(3.75);
});

it('rejects the wrong contract or prediction for Digit Frequency Rise Over 2', async () => {
    const makeBot = (contractTypes, prediction) => getBotInterface({ $scope: { stopped: false }, options: { contractTypes },
        tradeOptions: { symbol: '1HZ25V', prediction } });
    await expect(makeBot(['DIGITDIFF'], 2).runDigitFrequencyRiseOver(1)).rejects.toThrow('requires Digit Over');
    await expect(makeBot(['DIGITOVER'], 3).runDigitFrequencyRiseOver(1)).rejects.toThrow('requires prediction 2');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it('starts Sudden Surge Differs with the selected market, duration and controls', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] },
        tradeOptions: { symbol: '1HZ25V', amount: 2, duration: 4, duration_unit: 't', basis: 'stake' } });
    await bot.runSuddenSurgeDiffers(1, 7, 15, 8, 2, 3);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toEqual({ stake: 2, symbols: ['1HZ25V'], takeProfit: 15, stopLoss: 8, martingale: 2 });
    expect(strategy.initialHistoryTicks).toBe(14);
    const state = strategy.createDetector();
    [0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 3].forEach((digit, i) => strategy.evaluate(state, digit, {}, '1HZ25V', i + 1, false, true));
    expect(strategy.evaluate(state, 3, {}, '1HZ25V', 15, true, true)).toMatchObject({ barrier: 3, duration: 4 });
});

it('starts Six-Contract Loop with the selected market and configured controls', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] },
        tradeOptions: { symbol: '1HZ25V', amount: 2, duration: 4, duration_unit: 't', basis: 'stake' } });
    await bot.runSixContractLoop(1, 2, 15, 8, 2.5, 'ODD');
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toEqual({ stake: 2, symbols: ['1HZ25V'], takeProfit: 15, stopLoss: 8, martingale: 2.5 });
    const risk = strategy.createRisk(settings);
    const detector = strategy.createDetector();
    expect(strategy.evaluate(detector, 4, risk, '1HZ25V', 1, true, true))
        .toMatchObject({ contractType: 'DIGITDIFF', barrier: 9, duration: 4 });
    risk.mode = 'recovery';
    risk.recoverySince = 0;
    expect(strategy.evaluate(detector, 3, risk, '1HZ25V', 2, true, true)).toBeNull();
    expect(strategy.evaluate(detector, 5, risk, '1HZ25V', 3, true, true))
        .toMatchObject({ contractType: 'DIGITODD', duration: 4 });
});

it('rejects incompatible Six-Contract Loop settings before starting a session', async () => {
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(bot.runSixContractLoop(1)).rejects.toThrow('requires Digit Differs');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it('rejects incompatible Sudden Surge contracts before starting a session', async () => {
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(bot.runSuddenSurgeDiffers(1)).rejects.toThrow('requires Digit Differs');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});
afterEach(() => {
    for (const [options] of createMirrorBotSession.mock.calls) options.onCleanup?.();
});

it('starts the frequency-group bot with the selected market, duration, window, stake and risk controls', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] },
        tradeOptions: { symbol: '1HZ25V', amount: 2, duration: 3, duration_unit: 't', basis: 'stake' } });
    await bot.runFrequencyGroupDiffers(1, 10, 15, 7, 2);
    const { strategy, settings } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toEqual({ stake: 2, symbols: ['1HZ75V', '1HZ25V'], takeProfit: 15, stopLoss: 7, martingale: 2 });
    expect(strategy.initialHistoryTicks).toBeUndefined();
    const detector = strategy.createDetector();
    for (let digit = 0; digit < 10; digit++) {
        strategy.evaluate(detector, digit, {}, '1HZ75V', digit + 1, false, true);
        strategy.evaluate(detector, digit, {}, '1HZ25V', digit + 1, false, true);
    }
    expect(strategy.evaluate(detector, 0, {}, '1HZ25V', 11, true, true)).toBeNull();
    expect(strategy.evaluate(detector, 0, {}, '1HZ75V', 11, true, true))
        .toMatchObject({ trigger: 0, barrier: 0, symbol: '1HZ25V', contractType: 'DIGITDIFF', duration: 3 });
});

it('rejects incompatible contract settings before starting the frequency-group bot', async () => {
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(bot.runFrequencyGroupDiffers(1)).rejects.toThrow('requires Digit Differs');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it('deduplicates the subscription when both frequency-group markets are the same', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] },
        tradeOptions: { symbol: '1HZ25V', amount: 1, duration: 1, duration_unit: 't', basis: 'stake' } });
    await bot.runFrequencyGroupDiffers(1, 10, 0, 0, 1, '1HZ25V');
    expect(createMirrorBotSession.mock.calls[0][0].settings.symbols).toEqual(['1HZ25V']);
});

it('passes a custom signal market and a different execution market to the frequency-group session', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] },
        tradeOptions: { symbol: '1HZ50V', amount: 1, duration: 1, duration_unit: 't', basis: 'stake' } });
    await bot.runFrequencyGroupDiffers(1, 10, 0, 0, 1, 'R_100');
    expect(createMirrorBotSession.mock.calls[0][0].settings.symbols).toEqual(['R_100', '1HZ50V']);
});

it.each(['runAnchorTransitionMatrix', 'runAnchorTransitionMatrixLeast', 'runAnchorTransitionMatrixOver2'])(
    'passes configured trading controls to %s', async runner => {
        api_base.api = { send: jest.fn() };
        createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
        const over = runner === 'runAnchorTransitionMatrixOver2';
        const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: [over ? 'DIGITOVER' : 'DIGITDIFF'] },
            tradeOptions: { symbol: '1HZ75V', amount: 2, duration: 1, duration_unit: 't', basis: 'stake' } });
        await bot[runner](2, 4, 15, 7, 2.5);
        expect(createMirrorBotSession.mock.calls[0][0].settings).toMatchObject({ stake: 2, takeProfit: 15, stopLoss: 7, martingale: 2.5 });
    }
);

it.each([100, 250, 500, 750, 1000])('starts the Over 2 strategy with the configured %i-tick window and stake', async windowSize => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: '1HZ75V', amount: 2, duration: 1, duration_unit: 't', basis: 'stake' } });
    await bot.runAnchorTransitionMatrixOver2(1, windowSize);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toEqual({ stake: 2, symbols: ['1HZ75V'], takeProfit: 0, stopLoss: 0, martingale: 1 });
    expect(strategy.initialHistoryTicks).toBe(windowSize);
    const detector = strategy.createDetector();
    for (let i = 0; i < windowSize; i++) strategy.evaluate(detector, i % 2 ? 8 : 4, {}, '1HZ75V', i + 1, false, true);
    expect(strategy.evaluate(detector, 4, {}, '1HZ75V', windowSize + 1, true, true))
        .toMatchObject({ anchor: 4, probability: 100, barrier: 2, contractType: 'DIGITOVER', duration: 1 });
});

it.each([[75, true], [76, false]])('passes configured probability %i%% into the Over strategy', async (minimumProbability, shouldTrade) => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: '1HZ75V', amount: 2, duration: 1, duration_unit: 't', basis: 'stake' } });
    await bot.runAnchorTransitionMatrixOver2(2, 4, 10, 5, 2, minimumProbability);
    const { strategy, settings } = createMirrorBotSession.mock.calls[0][0];
    expect(settings).toMatchObject({ stake: 2, takeProfit: 10, stopLoss: 5, martingale: 2 });
    const detector = strategy.createDetector();
    detector.digits = [0, 1, 9];
    detector.matrix[4] = [1, 0, 0, 1, 1, 1, 0, 0, 0, 0];
    const signal = strategy.evaluate(detector, 4, {}, '1HZ75V', 1, true, true);
    if (shouldTrade) expect(signal).toMatchObject({ anchor: 4, probability: 75, barrier: 2 });
    else expect(signal).toBeNull();
});

it('rejects incompatible Over 2 contract settings', async () => {
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] },
        tradeOptions: { symbol: '1HZ75V' } });
    await expect(bot.runAnchorTransitionMatrixOver2(1)).rejects.toThrow('requires Digit Over');
});

it('uses the selected Over 2 contract duration', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: '1HZ75V', amount: 2, duration: 5, duration_unit: 't', basis: 'stake', prediction: 4 } });
    await bot.runAnchorTransitionMatrixOver2(2, 4);
    const { strategy } = createMirrorBotSession.mock.calls[0][0];
    const detector = strategy.createDetector();
    [4, 8, 4, 8].forEach((digit, i) => strategy.evaluate(detector, digit, {}, '1HZ75V', i + 1, false, true));
    expect(strategy.evaluate(detector, 4, {}, '1HZ75V', 5, true, true)).toMatchObject({ barrier: 4, duration: 5 });
});

it('uses the selected duration and stake for Third Tick Anchor Differs', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false },
        tradeOptions: { symbol: '1HZ25V', amount: 2, duration: 5, duration_unit: 't' } });
    await bot.runThirdTickAnchorDiffers(1);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(settings.stake).toBe(2);
    const detector = strategy.createDetector();
    const signals = [4, 8, 9, 7, 4].map((digit, i) => strategy.evaluate(detector, digit, {}, '1HZ25V', i));
    expect(signals[4]).toMatchObject({ barrier: 7, duration: 5 });
});

it.each([['runAnchorTransitionMatrix', 'most'], ['runAnchorTransitionMatrixLeast', 'least']])(
    'uses the selected Differs duration for %s', async (runner, mode) => {
        api_base.api = { send: jest.fn() };
        createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
        const bot = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITDIFF'] },
            tradeOptions: { symbol: '1HZ75V', amount: 2, duration: 3, duration_unit: 't', basis: 'stake' } });
        await bot[runner](2, 4);
        const { strategy } = createMirrorBotSession.mock.calls[0][0];
        const detector = strategy.createDetector();
        [4, 8, 4, 8].forEach((digit, i) => strategy.evaluate(detector, digit, {}, '1HZ75V', i + 1, false, true));
        const trigger = mode === 'least' ? 0 : 4;
        expect(strategy.evaluate(detector, trigger, {}, '1HZ75V', 5, true, true))
            .toMatchObject({ contractType: 'DIGITDIFF', duration: 3 });
    }
);

it.each([100, 250, 500, 750, 1000])('passes the configured %i-tick window into the session', async windowSize => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ75V', amount: 2, duration: 1, duration_unit: 't', basis: 'stake' } });
    await bot.runAnchorTransitionMatrix(1, windowSize);
    const options = createMirrorBotSession.mock.calls[0][0];
    expect(options.settings).toEqual({ stake: 2, symbols: ['1HZ75V'], takeProfit: 0, stopLoss: 0, martingale: 1 });
    expect(options.strategy.initialHistoryTicks).toBe(windowSize);
    const detector = options.strategy.createDetector();
    for (let index = 0; index < windowSize + 1; index++) {
        options.strategy.evaluate(detector, index % 10, {}, '1HZ75V', index + 1, false, true);
    }
    expect(detector.digits).toHaveLength(windowSize);
});

it.each([100, 250, 500, 750, 1000])('starts the least-successor strategy with a %i-tick window', async windowSize => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const bot = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ75V', amount: 2, duration: 1, duration_unit: 't', basis: 'stake' } });
    await bot.runAnchorTransitionMatrixLeast(1, windowSize);
    const options = createMirrorBotSession.mock.calls[0][0];
    expect(options.settings).toEqual({ stake: 2, symbols: ['1HZ75V'], takeProfit: 0, stopLoss: 0, martingale: 1 });
    expect(options.strategy.initialHistoryTicks).toBe(windowSize);
    const detector = options.strategy.createDetector();
    for (let index = 0; index < windowSize; index++) options.strategy.evaluate(detector, index % 2, {}, '1HZ75V', index + 1, false, true);
    expect(detector.digits).toHaveLength(windowSize);
    expect(options.strategy.evaluate(detector, 8, {}, '1HZ75V', windowSize + 1, true, true))
        .toMatchObject({ anchor: 0, trigger: 8, barrier: 0, contractType: 'DIGITDIFF', duration: 1 });
});

it('does not start another bot on an account while a stopped session still monitors its contract', async () => {
    api_base.api = { send: jest.fn() };
    let finish;
    const finished = new Promise(resolve => { finish = resolve; });
    const oldSession = { attach: jest.fn().mockResolvedValue(), finished };
    createMirrorBotSession.mockReturnValue(oldSession);
    const first = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } });
    const running = first.runThirdTickAnchorDiffers(1);
    finish();
    await running;
    const restarted = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(restarted.runThirdTickAnchorDiffers(1)).rejects.toThrow('previous bot');
    expect(createMirrorBotSession).toHaveBeenCalledTimes(1);
    createMirrorBotSession.mock.calls[0][0].onCleanup();
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await expect(restarted.runThirdTickAnchorDiffers(1)).resolves.toBeUndefined();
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
    const running = first.runThirdTickAnchorDiffers(1);
    finish();
    await running;
    api_base.account_info = { loginid: 'CR123', currency: 'USD' };
    api_base.account_id = 'CR123';
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    const second = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } });
    await expect(second.runThirdTickAnchorDiffers(1)).resolves.toBeUndefined();
    expect(createMirrorBotSession).toHaveBeenCalledTimes(2);
});
it('finishes the runner if the bot stops while attachment is still pending', async () => {
    api_base.api = { send: jest.fn() };
    let finish;
    const finished = new Promise(resolve => { finish = resolve; });
    createMirrorBotSession.mockReturnValue({ attach: jest.fn(() => new Promise(() => {})), finished });
    const bot = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ75V' } });
    const running = bot.runThirdTickAnchorDiffers(1);
    finish();
    await expect(running).resolves.toBeUndefined();
});

it.each(['VRTC123', 'CR123'])('starts Third Tick Anchor Differs on the selected market for %s', async account => {
    api_base.account_info = { loginid: account, currency: 'USD', is_virtual: account.startsWith('VRTC') ? 1 : 0 };
    api_base.account_id = account;
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: 'R_25' } }).runThirdTickAnchorDiffers(2);
    expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({ account,
        settings: expect.objectContaining({ stake: 2, symbols: ['R_25'] }), strategy: expect.objectContaining({ multiMarket: true }) }));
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
        settings: expect.objectContaining({ stake: 2, symbols: ['R_25'] }), strategy: expect.objectContaining({ multiMarket: true }) }));
});

it('starts Three Reference Over with its Over-only workspace', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: 'R_25' } }).runThreeReferenceOver(1);
    expect(createMirrorBotSession).toHaveBeenCalled();
});

it('discovers all active 1-second Volatility markets for Virtual Loss Over and passes its settings', async () => {
    api_base.api = { send: jest.fn().mockResolvedValue({ active_symbols: [
        { symbol: '1HZ10V' }, { symbol: 'R_25' }, { symbol: '1HZ100V' }, { symbol: '1HZ50V', is_trading_suspended: 1 },
    ] }) };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: 'R_25', amount: 2, duration: 2, duration_unit: 't', basis: 'stake' } })
        .runVirtualLossOver(1, 0.35, 0.7, 0, 1, 1, 3, 7, 3, 1, 2, 'BOTH', 10, 5, 3, 20, 'VIRTUAL', 0);
    const { settings, strategy } = createMirrorBotSession.mock.calls[0][0];
    expect(api_base.api.send).toHaveBeenCalledWith({ active_symbols: 'brief', contract_type: ['DIGITOVER'] });
    expect(settings).toEqual({ symbols: ['1HZ10V', '1HZ100V'] });
    expect(strategy.config).toMatchObject({ symbols: ['1HZ10V', '1HZ100V'], sharedStake: 2, stake2: 0.7,
        useSharedStake: false, threshold2: 7, virtualDuration: 3, actualDuration: 2,
        maxContracts: 2, takeProfit: 10, stopLoss: 5, maxLosses: 3, maxTrades: 20,
        mode: 'VIRTUAL', autoReconnect: false });
});

it('rejects Virtual Loss Over discovery when no 1-second markets are available', async () => {
    api_base.api = { send: jest.fn().mockResolvedValue({ active_symbols: [{ symbol: 'R_25' }] }) };
    await expect(getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: 'R_25' } }).runVirtualLossOver(1, 1, 1)).rejects.toThrow('No active 1-second Volatility markets');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it('does not start Virtual Loss Over after an account change during market discovery', async () => {
    let resolveDiscovery;
    api_base.api = { send: jest.fn(() => new Promise(resolve => { resolveDiscovery = resolve; })) };
    const running = getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: 'R_25' } }).runVirtualLossOver(1, 1, 1);
    api_base.account_info = { loginid: 'OTHER', currency: 'USD' };
    resolveDiscovery({ active_symbols: [{ symbol: '1HZ25V' }] });
    await expect(running).rejects.toThrow('account or connection changed');
    expect(createMirrorBotSession).not.toHaveBeenCalled();
});

it('does not start Virtual Loss Over if stopped during market discovery', async () => {
    let resolveDiscovery;
    api_base.api = { send: jest.fn(() => new Promise(resolve => { resolveDiscovery = resolve; })) };
    const scope = { stopped: false };
    const running = getBotInterface({ $scope: scope, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: 'R_25' } }).runVirtualLossOver(1, 1, 1);
    scope.stopped = true;
    resolveDiscovery({ active_symbols: [{ symbol: '1HZ25V' }] });
    await expect(running).resolves.toBeUndefined();
    expect(createMirrorBotSession).not.toHaveBeenCalled();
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
        tradeOptions: { symbol: 'R_25', duration: 11 } }).runThreeReferenceOver(1)).rejects.toThrow('Entry duration in ticks');
    await expect(getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: 'R_25', duration_unit: 'm' } }).runThreeReferenceOver(1)).rejects.toThrow('duration must be specified in ticks');
});

it('uses the visible entry duration and the configured recovery duration', async () => {
    api_base.api = { send: jest.fn() };
    createMirrorBotSession.mockReturnValue({ attach: jest.fn().mockResolvedValue(), finished: Promise.resolve() });
    await getBotInterface({ $scope: { stopped: false }, options: { contractTypes: ['DIGITOVER'] },
        tradeOptions: { symbol: 'R_25', duration: 5, duration_unit: 't' } }).runThreeReferenceOver(1, 3, 63, 0, 0, 2, 7);
    const { strategy, settings } = createMirrorBotSession.mock.calls[0][0];
    const risk = strategy.createRisk(settings);
    const detector = strategy.createDetector();
    detector.cycles[4] = { phase: 'third', firstDigits: [7, 2, 6], secondDigits: [6, 8, 7] };
    expect(strategy.evaluate(detector, 4, risk, 'R_25')).toMatchObject({ barrier: 2, duration: 5 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, value => value);
    detector.cycles[4] = { phase: 'third', firstDigits: [7, 2, 6], secondDigits: [6, 8, 7] };
    expect(strategy.evaluate(detector, 4, risk, 'R_25')).toMatchObject({ barrier: 3, duration: 7, recovery: true });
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

        await getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V', duration: 4, duration_unit: 't', amount: 2 } })
            .runLastTwoHighUnderEight(2, 3, 5);

        expect(api_base.api.send).toHaveBeenCalledWith({ active_symbols: 'brief', contract_type: ['DIGITUNDER'] });
        expect(createMirrorBotSession).toHaveBeenCalledWith(expect.objectContaining({
            account,
            settings: expect.objectContaining({ stake: 2, symbols: ['1HZ10V', 'R_100'] }),
            strategy: expect.objectContaining({ multiMarket: true }),
        }));
        expect(createMirrorBotSession.mock.calls[0][0].strategy.demoOnly).not.toBe(true);
        const strategy = createMirrorBotSession.mock.calls[0][0].strategy;
        const detector = strategy.createDetector();
        expect(strategy.evaluate(detector, 8, {}, 'R_100')).toBeNull();
        expect(strategy.evaluate(detector, 9, {}, 'R_100')).toBeNull();
        expect(strategy.evaluate(detector, 8, {}, 'R_100')).toMatchObject({ barrier: 5, duration: 4 });
    }
);
