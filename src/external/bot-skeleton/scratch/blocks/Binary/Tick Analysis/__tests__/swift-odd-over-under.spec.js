it('loads the block in Blockly and generates the configured runtime call', () => {
    const Blockly = require('blockly');
    const previous = window.Blockly;
    const previousDefinition = Blockly.Blocks.swift_odd_over_under_run;
    const generator = { forBlock: {}, valueToCode: (_block, name) => name.toLowerCase(), ORDER_NONE: 0 };
    window.Blockly = { Blocks: Blockly.Blocks, JavaScript: { javascriptGenerator: generator },
        Colours: { Special1: { colour: 100, colourSecondary: 100, colourTertiary: 100 } },
        Categories: { Before_Purchase: 'before_purchase' } };
    const workspace = new Blockly.Workspace();
    try {
        jest.isolateModules(() => require('../swift_odd_over_under'));
        const xml = Blockly.utils.xml.textToDom('<xml><block type="swift_odd_over_under_run"></block></xml>');
        Blockly.Xml.domToWorkspace(xml, workspace);
        expect(workspace.getTopBlocks()[0].getInput('SIDE')).toBeTruthy();
        expect(generator.forBlock.swift_odd_over_under_run({})).toBe('Bot.runSwiftOddOverUnder(stake, side, prediction, payout, losses, target);\n');
    } finally {
        workspace.dispose();
        if (previousDefinition) Blockly.Blocks.swift_odd_over_under_run = previousDefinition;
        else delete Blockly.Blocks.swift_odd_over_under_run;
        window.Blockly = previous;
    }
});
