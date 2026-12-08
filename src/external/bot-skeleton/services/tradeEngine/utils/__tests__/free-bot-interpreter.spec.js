import { createInterpreter } from '../interpreter';

const mockRunners = {
    runThirdTickAnchorDiffers: jest.fn(),
    runLastTwoHighUnderEight: jest.fn(),
    runThreeReferenceOver: jest.fn(),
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
    ['runThirdTickAnchorDiffers', [1]],
    ['runLastTwoHighUnderEight', [1, 3, 8]],
    ['runThreeReferenceOver', [1, 5, 50, 2, 3, 4, 6]],
])('awaits the %s runner and passes its arguments through the interpreter', async (name, args) => {
    let finish;
    mockRunners[name].mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const interpreter = createInterpreter();
    let completed = false;
    const running = interpreter.run(`Bot.${name}(${args.join(', ')}); 42;`).then(result => { completed = true; return result; });
    expect(mockRunners[name]).toHaveBeenCalledWith(...args);
    await Promise.resolve();
    expect(completed).toBe(false);
    finish();
    await expect(running).resolves.toBe(42);
});
