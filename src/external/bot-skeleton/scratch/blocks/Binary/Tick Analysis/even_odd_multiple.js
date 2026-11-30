import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.even_odd_multiple_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Even Odd Multiple stake %1 martingale %2 take profit %3 stop loss %4 lookback %5 threshold percentage %6 max martingale steps %7 max same combination losses %8 starting market count %9'),
            args0: ['STAKE', 'MULTIPLIER', 'TP', 'SL', 'LOOKBACK', 'THRESHOLD', 'STEPS', 'SAME', 'SCAN'].map(name => ({ type: 'input_value', name, check: 'Number' })),
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Scans the available XML markets and buys the opposite parity on the strongest eligible market.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.even_odd_multiple_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const args = ['STAKE', 'MULTIPLIER', 'TP', 'SL', 'LOOKBACK', 'THRESHOLD', 'STEPS', 'SAME', 'SCAN']
        .map(name => generator.valueToCode(block, name, generator.ORDER_NONE) || 'null');
    return `Bot.runEvenOddMultiple(${args.join(', ')});\n`;
};
