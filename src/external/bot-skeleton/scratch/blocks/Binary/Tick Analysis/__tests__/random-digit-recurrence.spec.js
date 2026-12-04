it('generates a live runtime call without requesting a mode or virtual payout', () => {
    const inputs = { STAKE: 'stake', MAX_CONTRACTS: 'max', TP: 'tp', SL: 'sl', MAX_LOSSES: 'losses', DURATION: 'duration', OBSERVATIONS: 'observations', RECOVERY_PAYOUT: 'payoutPercent' };
    const generator = { forBlock: {}, valueToCode: (_block, name) => inputs[name], ORDER_NONE: 0 };
    window.Blockly = { Blocks: {}, JavaScript: { javascriptGenerator: generator } };
    require('../random_digit_recurrence');
    expect(generator.forBlock.random_digit_recurrence_run({})).toBe('Bot.runRandomDigitRecurrence(stake, 0, max, tp, sl, losses, 1, duration, observations, payoutPercent);\n');
    delete inputs.RECOVERY_PAYOUT;
    expect(generator.forBlock.random_digit_recurrence_run({})).toBe('Bot.runRandomDigitRecurrence(stake, 0, max, tp, sl, losses, 1, duration, observations, null);\n');
});
