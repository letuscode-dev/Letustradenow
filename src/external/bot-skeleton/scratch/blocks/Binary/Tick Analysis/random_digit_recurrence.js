import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.random_digit_recurrence_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Random Digit Recurrence stake %1 max contracts %2 take profit (0 disables) %3 stop loss (0 disables) %4 max consecutive losses (0 disables) %5'),
            args0: ['STAKE', 'MAX_CONTRACTS', 'TP', 'SL', 'MAX_LOSSES'].map(name => ({ type: 'input_value', name, check: 'Number' })),
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades Digit Differs on the selected demo or real account.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.random_digit_recurrence_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const args = ['STAKE', 'MAX_CONTRACTS', 'TP', 'SL', 'MAX_LOSSES']
        .map(name => generator.valueToCode(block, name, generator.ORDER_NONE) || 'null');
    return `Bot.runRandomDigitRecurrence(${args[0]}, 0, ${args.slice(1).join(', ')}, 1);\n`;
};
