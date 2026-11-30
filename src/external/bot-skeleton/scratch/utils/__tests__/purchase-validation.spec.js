import { isAllRequiredBlocksEnabled } from '../index';
import { observer } from '../../../utils/observer';

jest.mock('../../../constants/config', () => ({
    config: () => ({ mandatoryMainBlocks: ['trade_definition', 'before_purchase', 'purchase'], workspaces: { previewWorkspaceStartScale: 1 } }),
}));
jest.mock('../../../utils/observer', () => ({ observer: { emit: jest.fn() } }));

const makeBlock = (type, extra = {}) => ({ type, childBlocks_: [], parentBlock_: null, ...extra });
const makeWorkspace = block => {
    const blocks = [makeBlock('trade_definition_tradeoptions'), makeBlock('trade_definition'),
        makeBlock('before_purchase'), ...(block ? [block] : [])];
    return { getAllBlocks: () => blocks };
};
const makePurchase = extra => makeBlock('even_odd_multiple_run', {
    isDescendantOf: type => type === 'before_purchase', ...extra,
});

describe('Even/Odd bot purchase validation', () => {
    const originalBlockly = window.Blockly;
    afterEach(() => { window.Blockly = originalBlockly; jest.clearAllMocks(); });
    it('allows the enabled runner in purchase conditions to start', () => {
        const workspace = makeWorkspace(makePurchase());
        window.Blockly = { derivWorkspace: workspace };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
        expect(observer.emit).not.toHaveBeenCalledWith('ui.log.error', expect.anything());
    });
    it('rejects the disabled runner with a purchase error', () => {
        const workspace = makeWorkspace(makePurchase({ disabled: true }));
        window.Blockly = { derivWorkspace: workspace };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(false);
        expect(observer.emit).toHaveBeenCalledWith('ui.log.error', expect.stringContaining('mandatory'));
    });
    it('rejects a missing or misplaced runner', () => {
        for (const block of [null, makePurchase({ isDescendantOf: () => false })]) {
            const workspace = makeWorkspace(block);
            window.Blockly = { derivWorkspace: workspace };
            expect(isAllRequiredBlocksEnabled(workspace)).toBe(false);
        }
    });
});
