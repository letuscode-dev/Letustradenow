import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.dominant_digit_momentum_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return { message0: localize('run Dominant Digit Anchor Momentum Over 2 stake %1 long ticks %2 short ticks %3 trigger digits %4 minimum Over 2 percentage %5 minimum momentum %6 take profit %7 stop loss %8 martingale multiplier %9 enable martingale %10'),
            args0: ['STAKE', 'LONG', 'SHORT', 'COUNT', 'OVER', 'MINIMUM', 'TAKE_PROFIT', 'STOP_LOSS', 'MARTINGALE'].map(name => ({ type: 'input_value', name, check: 'Number' })).concat([{ type: 'input_value', name: 'MARTINGALE_ENABLED', check: 'Boolean' }]),
            previousStatement: null, colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary, colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase, tooltip: localize('Trades Over 2 on a fresh selected positive-momentum digit.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); }, restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.dominant_digit_momentum_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runDominantDigitMomentum(${read('STAKE', 'null')}, ${read('LONG', '100')}, ${read('SHORT', '20')}, ${read('COUNT', '2')}, ${read('OVER', '80')}, ${read('MINIMUM', '0')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '2')}, ${read('MARTINGALE_ENABLED', 'true')});\n`;
};
