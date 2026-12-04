import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.random_digit_recurrence_run = {
    init() {
        this.jsonInit(this.definition());
        // Headless Blockly connections do not support setVisible; retain the input
        // so older saved workspaces can still load it, but ignore it at runtime.
        if (this.workspace.rendered) this.getInput('OBSERVATIONS').setVisible(false);
        this.setNextStatement(false);
    },
    definition() {
        return {
            message0: localize('run Random Digit Recurrence stake %1 max contracts %2 take profit (0 disables) %3 stop loss (0 disables) %4 max consecutive losses (0 disables) %5 duration (ticks) %6 legacy observation input %7 recovery profit payout (%) %8'),
            args0: ['STAKE', 'MAX_CONTRACTS', 'TP', 'SL', 'MAX_LOSSES', 'DURATION', 'OBSERVATIONS', 'RECOVERY_PAYOUT'].map(name => ({ type: 'input_value', name, check: 'Number' })),
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('For each digit, trades Differs against the next digit when the reference recurs. After a loss, Under 7 waits for two even digits on Volatility 75 (1s). Recovery uses the estimated net profit percentage (default 40%). Set maximum simultaneous contracts to 1.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.random_digit_recurrence_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const args = ['STAKE', 'MAX_CONTRACTS', 'TP', 'SL', 'MAX_LOSSES', 'DURATION', 'RECOVERY_PAYOUT']
        .map(name => generator.valueToCode(block, name, generator.ORDER_NONE) || 'null');
    return `Bot.runRandomDigitRecurrence(${args[0]}, 0, ${args.slice(1, 5).join(', ')}, 1, ${args[5]}, null, ${args[6]});\n`;
};
