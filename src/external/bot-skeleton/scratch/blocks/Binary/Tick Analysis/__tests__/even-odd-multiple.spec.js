it('generates an async runtime call with every configurable input', () => {
    const values = { STAKE: 'stake', MULTIPLIER: 'multiplier', TP: 'tp', SL: 'sl', LOOKBACK: 'lookback', THRESHOLD: 'threshold', STEPS: 'steps', SAME: 'same', SCAN: 'scan' };
    const generator = { forBlock: {}, valueToCode: (_block, name) => values[name], ORDER_NONE: 0 };
    window.Blockly = { Blocks: {}, JavaScript: { javascriptGenerator: generator } };
    require('../even_odd_multiple');
    expect(generator.forBlock.even_odd_multiple_run({})).toBe('Bot.runEvenOddMultiple(stake, multiplier, tp, sl, lookback, threshold, steps, same, scan);\n');
});
