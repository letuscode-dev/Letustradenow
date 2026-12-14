import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.adaptive_reset_probability_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return { message0: localize('run Adaptive Reset Probability Matrix stake %1 history ticks %2 pattern movements %3 minimum probability %4 minimum observations %5 margin above break-even %6 take profit %7 stop loss %8 martingale multiplier %9 enable martingale %10'),
            args0: ['STAKE', 'HISTORY', 'PATTERN', 'PROBABILITY', 'OBSERVATIONS', 'MARGIN', 'TAKE_PROFIT', 'STOP_LOSS', 'MARTINGALE'].map(name => ({ type: 'input_value', name, check: 'Number' })).concat([{ type: 'input_value', name: 'MARTINGALE_ENABLED', check: 'Boolean' }]),
            previousStatement: null, colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary, colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Simulates Reset contracts from historical prices using an approximate immediate server-processing time and the next tick as entry. Trades only on fresh proposals meeting probability and expected-return requirements.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); }, restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.adaptive_reset_probability_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runAdaptiveResetProbability(${read('STAKE', 'null')}, ${read('HISTORY', '10000')}, ${read('PATTERN', '5')}, ${read('PROBABILITY', '75')}, ${read('OBSERVATIONS', '100')}, ${read('MARGIN', '2')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '2')}, ${read('MARTINGALE_ENABLED', 'true')});\n`;
};
