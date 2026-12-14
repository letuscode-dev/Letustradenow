import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.dual_digit_momentum_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return { message0: localize('run Dual Digit Momentum Over 2 and Under 7 stake %1 long ticks %2 short ticks %3 minimum momentum %4 take profit %5 stop loss %6 martingale multiplier %7 enable martingale %8 trade direction %9'),
            args0: ['STAKE', 'LONG', 'SHORT', 'MINIMUM', 'TAKE_PROFIT', 'STOP_LOSS', 'MARTINGALE'].map(name => ({ type: 'input_value', name, check: 'Number' })).concat([{ type: 'input_value', name: 'MARTINGALE_ENABLED', check: 'Boolean' }, { type: 'input_value', name: 'DIRECTION', check: 'String' }]),
            previousStatement: null, colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary, colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades Over 2 on digits 6–9 and Under 7 on digits 0–3 when their momentum qualifies. The contract barrier is selected automatically.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); }, restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.dual_digit_momentum_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runDualDigitMomentum(${read('STAKE', 'null')}, ${read('LONG', '100')}, ${read('SHORT', '20')}, ${read('MINIMUM', '0')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '2')}, ${read('MARTINGALE_ENABLED', 'true')}, ${read('DIRECTION', '"BOTH"')});\n`;
};

window.Blockly.Blocks.dual_digit_momentum_direction = {
    init() {
        this.jsonInit({ message0: '%1',
            args0: [{ type: 'field_dropdown', name: 'DIRECTION', options: [[localize('Both Over 2 and Under 7'), 'BOTH'], [localize('Over 2 only'), 'OVER'], [localize('Under 7 only'), 'UNDER']] }],
            output: 'String', colour: window.Blockly.Colours.Special1.colour,
            tooltip: localize('Choose which trade directions the bot may purchase.'),
        });
    },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.dual_digit_momentum_direction = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    return [JSON.stringify(block.getFieldValue('DIRECTION') || 'BOTH'), generator.ORDER_ATOMIC];
};
