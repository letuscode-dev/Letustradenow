import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.odd_digit_over_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Odd Digit Over 2 stake %1 take profit %2 stop loss %3 enable Martingale %4 multiplier %5 maximum steps %6 maximum stake %7'),
            args0: ['STAKE', 'TAKE_PROFIT', 'STOP_LOSS'].map(name => ({ type: 'input_value', name, check: 'Number' })).concat([
                { type: 'input_value', name: 'ENABLED', check: 'Boolean' },
                ...['MULTIPLIER', 'MAX_STEPS', 'MAX_STAKE'].map(name => ({ type: 'input_value', name, check: 'Number' })),
            ]),
            previousStatement: null, colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary, colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Buy Digit Over 2 after an odd live digit when no contract is active. Set market and tick duration in Trade parameters.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); }, restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.odd_digit_over_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runOddDigitOver(${read('STAKE', '0.5')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('ENABLED', 'false')}, ${read('MULTIPLIER', '2')}, ${read('MAX_STEPS', '5')}, ${read('MAX_STAKE', '16')});\n`;
};
