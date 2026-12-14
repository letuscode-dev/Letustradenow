import { createInterpreter } from '../interpreter';

const mockRunners = {
    runThirdTickAnchorDiffers: jest.fn(),
    runAnchorTransitionMatrix: jest.fn(),
    runAnchorTransitionMatrixLeast: jest.fn(),
    runAnchorTransitionMatrixOver2: jest.fn(),
    runFrequencyGroupDiffers: jest.fn(),
    runSuddenSurgeDiffers: jest.fn(),
    runDigitFrequencyRiseOver: jest.fn(),
    runTickExhaustionReset: jest.fn(),
    runAdaptiveResetProbability: jest.fn(),
    runDominantDigitMomentum: jest.fn(),
    runDualDigitMomentum: jest.fn(),
    runUnchangedPercentageDiffers: jest.fn(),
    runAdaptiveConditionalDigitAvoidance: jest.fn(),
    runSixContractLoop: jest.fn(),
    runLastTwoHighUnderEight: jest.fn(),
    runThreeReferenceOver: jest.fn(),
    runVirtualLossOver: jest.fn(),
};

jest.mock('../../Interface', () => ({ __esModule: true, default: () => ({
    tradeEngine: {},
    getInterface: () => ({
        ...mockRunners,
        getTicksInterface: {}, console: {}, alert: () => {}, prompt: () => {}, sleep: async () => {},
        getPurchaseReference: () => {}, start: () => {}, purchase: async () => {},
        purchaseOverrideContractType: async () => {}, configureRiseFallHedgeEntry: async () => {},
        analyzeLastTickDigit: async () => {}, purchaseLastTickDigitDiffer: async () => {}, lastTickDigitResult: async () => {},
        analyzeFirstDecimalDigit: async () => {}, purchaseFirstDecimalDigitDiffer: async () => {}, firstDecimalDigitResult: async () => {},
        readyRiseFallHedge: async () => {}, purchaseRiseFallHedge: async () => {}, settleRiseFallHedge: async () => {}, sellAtMarket: async () => {},
    }),
}) }));
jest.mock('../cliTools', () => ({ createScope: () => ({ stopped: false, observer: { register: jest.fn(), emit: jest.fn() } }) }));
jest.mock('../../../api/api-base', () => ({ api_base: {} }));

it.each([
    ['runThirdTickAnchorDiffers', [1, 10, 5, 2]],
    ['runAnchorTransitionMatrix', [2, 1000, 10, 5, 2]],
    ['runAnchorTransitionMatrixLeast', [2, 250, 10, 5, 2]],
    ['runAnchorTransitionMatrixOver2', [2, 500, 10, 5, 2, 80]],
    ['runFrequencyGroupDiffers', [2, 1000, 10, 5, 2, '1HZ75V']],
    ['runSuddenSurgeDiffers', [2, 10, 10, 5, 2, 3]],
    ['runDigitFrequencyRiseOver', [2, 1000, 10, 5, 63]],
    ['runTickExhaustionReset', [2, 5, 10, 5, 2, true]],
    ['runAdaptiveResetProbability', [1, 10000, 5, 75, 100, 2, 10, 5, 2, true]],
    ['runDominantDigitMomentum', [1, 100, 20, 2, 80, 0, 10, 5, 2, true]],
    ['runDualDigitMomentum', [1, 100, 20, 0, 10, 5, 2, true]],
    ['runDualDigitMomentum', [1, 100, 20, 0, 10, 5, 2, true, 'UNDER']],
    ['runUnchangedPercentageDiffers', [1, 100, 10, 5, 2, true]],
    ['runAdaptiveConditionalDigitAvoidance', [1, 1000, 95, 100, 2, 10, 5, 2, true]],
    ['runSixContractLoop', [2, 3, 10, 5, 2, 'ODD']],
    ['runLastTwoHighUnderEight', [1, 3, 8, 10, 5, 2]],
    ['runThreeReferenceOver', [1, 5, 50, 2, 3, 4, 6, 2]],
    ['runVirtualLossOver', [1, 0.5, 0.75, 0, 1, 1, 2, 3, 1, 2, 2, 'BOTH', 5, 4, 3, 10, 'VIRTUAL', 1, 2]],
])('awaits the %s runner and passes its arguments through the interpreter', async (name, args) => {
    let finish;
    mockRunners[name].mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const interpreter = createInterpreter();
    let completed = false;
    const running = interpreter.run(`Bot.${name}(${args.map(value => JSON.stringify(value)).join(', ')}); 42;`).then(result => { completed = true; return result; });
    expect(mockRunners[name]).toHaveBeenCalledWith(...args);
    await Promise.resolve();
    expect(completed).toBe(false);
    finish();
    await expect(running).resolves.toBe(42);
});
