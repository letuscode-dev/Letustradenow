it('loads the runner in Blockly and generates the runtime call', () => {
    const Blockly = require('blockly');
    const previous = window.Blockly;
    const previousRunner = Blockly.Blocks.random_differs_parity_run;
    const previousBefore = Blockly.Blocks.before_purchase;
    const generator = { forBlock: {}, valueToCode: (_block, name) => name.toLowerCase(), ORDER_NONE: 0 };
    window.Blockly = { Blocks: Blockly.Blocks, JavaScript: { javascriptGenerator: generator },
        Colours: { Special1: { colour: 100, colourSecondary: 100, colourTertiary: 100 } },
        Categories: { Before_Purchase: 'before_purchase' } };
    const workspace = new Blockly.Workspace();
    Blockly.Blocks.before_purchase = { init() { this.appendStatementInput('BEFOREPURCHASE_STACK').setCheck('Purchase'); } };
    try {
        jest.isolateModules(() => require('../random_differs_parity'));
        const xml = Blockly.utils.xml.textToDom('<xml><block type="before_purchase"><statement name="BEFOREPURCHASE_STACK"><block type="random_differs_parity_run"></block></statement></block></xml>');
        Blockly.Xml.domToWorkspace(xml, workspace);
        const block = workspace.getAllBlocks().find(item => item.type === 'random_differs_parity_run');
        expect(block.getParent()?.type).toBe('before_purchase');
        expect(generator.forBlock.random_differs_parity_run({})).toBe('Bot.runRandomDiffersParity(stake, payout, losses, target);\n');
    } finally {
        workspace.dispose();
        if (previousRunner) Blockly.Blocks.random_differs_parity_run = previousRunner;
        else delete Blockly.Blocks.random_differs_parity_run;
        if (previousBefore) Blockly.Blocks.before_purchase = previousBefore;
        else delete Blockly.Blocks.before_purchase;
        window.Blockly = previous;
    }
});
