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
const makePurchase = extra => makeBlock('swift_odd_over_under_run', {
    isDescendantOf: type => type === 'before_purchase', ...extra,
});

describe('Swift bot purchase validation', () => {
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
    it('allows an enabled Swift runner when another purchase alternative is disabled', () => {
        const runner = makePurchase();
        const disabledPurchase = makeBlock('purchase', { disabled: true, isDescendantOf: type => type === 'before_purchase' });
        const before = makeBlock('before_purchase', { childBlocks_: [runner, disabledPurchase] });
        const workspace = { getAllBlocks: () => [makeBlock('trade_definition_tradeoptions'), makeBlock('trade_definition'), before, runner, disabledPurchase] };
        window.Blockly = { derivWorkspace: workspace };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
        expect(observer.emit).not.toHaveBeenCalledWith('ui.log.error', expect.anything());
    });
    it('checks disabled blocks in the workspace being validated', () => {
        const workspace = makeWorkspace(makePurchase());
        window.Blockly = { derivWorkspace: makeWorkspace(makePurchase({ disabled: true })) };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
    });
    it('rejects a missing or misplaced runner', () => {
        for (const block of [null, makePurchase({ isDescendantOf: () => false })]) {
            const workspace = makeWorkspace(block);
            window.Blockly = { derivWorkspace: workspace };
            expect(isAllRequiredBlocksEnabled(workspace)).toBe(false);
        }
    });
});

it('loads the Swift purchase stack into a real Blockly workspace and passes required-block validation', () => {
    const Blockly = require('blockly');
    const { SWIFT_ODD_OVER_UNDER_XML } = require('../../../../../pages/free-bots/bots/swift-odd-over-under');
    const previous = window.Blockly;
    const previousBefore = Blockly.Blocks.before_purchase;
    const previousRunner = Blockly.Blocks.swift_odd_over_under_run;
    const previousTrade = Blockly.Blocks.trade_definition;
    const previousOptions = Blockly.Blocks.trade_definition_tradeoptions;
    const workspace = new Blockly.Workspace();
    const generator = { forBlock: {}, ORDER_NONE: 0 };
    window.Blockly = { ...Blockly, derivWorkspace: workspace, Blocks: Blockly.Blocks,
        JavaScript: { javascriptGenerator: generator },
        Colours: { Special1: { colour: 100, colourSecondary: 100, colourTertiary: 100 } },
        Categories: { Before_Purchase: 'before_purchase' } };
    Blockly.Blocks.before_purchase = { init() { this.appendStatementInput('BEFOREPURCHASE_STACK').setCheck('Purchase'); } };
    Blockly.Blocks.trade_definition = { init() { this.appendDummyInput(); } };
    Blockly.Blocks.trade_definition_tradeoptions = { init() { this.appendDummyInput(); } };
    try {
        jest.isolateModules(() => require('../../blocks/Binary/Tick Analysis/swift_odd_over_under'));
        const template = Blockly.utils.xml.textToDom(SWIFT_ODD_OVER_UNDER_XML);
        const purchase = template.querySelector('block[type="before_purchase"]');
        const xml = Blockly.utils.xml.textToDom('<xml></xml>');
        xml.appendChild(purchase.cloneNode(true));
        Blockly.Xml.domToWorkspace(xml, workspace);
        const runner = workspace.getAllBlocks().find(block => block.type === 'swift_odd_over_under_run');
        expect(runner.getParent()?.type).toBe('before_purchase');
        workspace.newBlock('trade_definition');
        workspace.newBlock('trade_definition_tradeoptions');
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
    } finally {
        workspace.dispose();
        if (previousBefore) Blockly.Blocks.before_purchase = previousBefore;
        else delete Blockly.Blocks.before_purchase;
        if (previousRunner) Blockly.Blocks.swift_odd_over_under_run = previousRunner;
        else delete Blockly.Blocks.swift_odd_over_under_run;
        if (previousTrade) Blockly.Blocks.trade_definition = previousTrade;
        else delete Blockly.Blocks.trade_definition;
        if (previousOptions) Blockly.Blocks.trade_definition_tradeoptions = previousOptions;
        else delete Blockly.Blocks.trade_definition_tradeoptions;
        window.Blockly = previous;
    }
});
