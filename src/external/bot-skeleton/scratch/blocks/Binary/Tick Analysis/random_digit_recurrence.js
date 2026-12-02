import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.random_digit_recurrence_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Random Digit Recurrence stake %1 virtual payout %2 max contracts %3 take profit (0 disables) %4 stop loss (0 disables) %5 max consecutive losses (0 disables) %6 live mode (0 virtual, 1 live) %7'),
            args0: ['STAKE', 'PAYOUT', 'MAX_CONTRACTS', 'TP', 'SL', 'MAX_LOSSES', 'LIVE'].map(name => ({ type: 'input_value', name, check: 'Number' })),
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Choose live mode to trade on the selected demo or real account. Virtual payout is an estimate.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.random_digit_recurrence_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const args = ['STAKE', 'PAYOUT', 'MAX_CONTRACTS', 'TP', 'SL', 'MAX_LOSSES', 'LIVE']
        .map(name => generator.valueToCode(block, name, generator.ORDER_NONE) || 'null');
    return `Bot.runRandomDigitRecurrence(${args.join(', ')});\n`;
};
