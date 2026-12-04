it('generates a live runtime call without requesting a mode or virtual payout', () => {
    const inputs = { STAKE: 'stake', MAX_CONTRACTS: 'max', TP: 'tp', SL: 'sl', MAX_LOSSES: 'losses', DURATION: 'duration', OBSERVATIONS: 'observations', RECOVERY_PAYOUT: 'payoutPercent' };
    const generator = { forBlock: {}, valueToCode: (_block, name) => inputs[name], ORDER_NONE: 0 };
    window.Blockly = { Blocks: {}, JavaScript: { javascriptGenerator: generator } };
    require('../random_digit_recurrence');
    expect(generator.forBlock.random_digit_recurrence_run({})).toBe('Bot.runRandomDigitRecurrence(stake, 0, max, tp, sl, losses, 1, duration, null, payoutPercent);\n');
    delete inputs.RECOVERY_PAYOUT;
    expect(generator.forBlock.random_digit_recurrence_run({})).toBe('Bot.runRandomDigitRecurrence(stake, 0, max, tp, sl, losses, 1, duration, null, null);\n');
});


it('hides the legacy observation input while keeping it available for older workspaces', () => {
    const setVisible = jest.fn();
    const context = { workspace: { rendered: true }, definition: () => ({}), jsonInit: jest.fn(), getInput: jest.fn(() => ({ setVisible })), setNextStatement: jest.fn() };
    window.Blockly.Blocks.random_digit_recurrence_run.init.call(context);
    expect(context.getInput).toHaveBeenCalledWith('OBSERVATIONS');
    expect(setVisible).toHaveBeenCalledWith(false);
});


it('loads a saved legacy observation input in a real headless Blockly workspace', () => {
    const Blockly = require('blockly');
    const previous = window.Blockly;
    const previousDefinition = Blockly.Blocks.random_digit_recurrence_run;
    window.Blockly = { Blocks: Blockly.Blocks, JavaScript: { javascriptGenerator: { forBlock: {} } },
        Colours: { Special1: { colour: 100, colourSecondary: 100, colourTertiary: 100 } },
        Categories: { Before_Purchase: 'before_purchase' } };
    const workspace = new Blockly.Workspace();
    try {
        jest.isolateModules(() => require('../random_digit_recurrence'));
        const xml = Blockly.utils.xml.textToDom('<xml><block type="random_digit_recurrence_run"><value name="OBSERVATIONS"><block type="math_number"><field name="NUM">3</field></block></value></block></xml>');
        Blockly.Xml.domToWorkspace(xml, workspace);
        expect(workspace.getTopBlocks()[0].getInputTargetBlock('OBSERVATIONS')).not.toBeNull();
    } finally {
        workspace.dispose();
        Blockly.Blocks.random_digit_recurrence_run = previousDefinition;
        window.Blockly = previous;
    }
});
