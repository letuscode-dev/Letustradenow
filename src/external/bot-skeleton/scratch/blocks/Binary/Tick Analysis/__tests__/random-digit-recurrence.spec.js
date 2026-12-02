it('generates the runtime call with the selected live-mode input', () => {
    const inputs = { STAKE: 'stake', PAYOUT: 'payout', MAX_CONTRACTS: 'max', TP: 'tp', SL: 'sl', MAX_LOSSES: 'losses', LIVE: 'live' };
    const generator = { forBlock: {}, valueToCode: (_block, name) => inputs[name], ORDER_NONE: 0 };
    window.Blockly = { Blocks: {}, JavaScript: { javascriptGenerator: generator } };
    require('../random_digit_recurrence');
    expect(generator.forBlock.random_digit_recurrence_run({})).toBe('Bot.runRandomDigitRecurrence(stake, payout, max, tp, sl, losses, live);\n');
});
