import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.adaptive_conditional_digit_avoidance_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return { message0: localize('run Adaptive Conditional Digit Avoidance stake %1 history ticks %2 minimum probability %3 minimum observations %4 margin above break-even %5 take profit %6 stop loss %7 martingale multiplier %8 enable martingale %9'),
            args0: ['STAKE', 'HISTORY', 'PROBABILITY', 'OBSERVATIONS', 'MARGIN', 'TAKE_PROFIT', 'STOP_LOSS', 'MARTINGALE'].map(name => ({ type: 'input_value', name, check: 'Number' })).concat([{ type: 'input_value', name: 'MARTINGALE_ENABLED', check: 'Boolean' }]),
            previousStatement: null, colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary, colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades Digit Differs against a randomly selected least frequent successor when its conditional probability and current proposal meet the configured thresholds. For durations above one tick, this next-tick estimate does not model the expiry digit.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); }, restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.adaptive_conditional_digit_avoidance_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runAdaptiveConditionalDigitAvoidance(${read('STAKE', 'null')}, ${read('HISTORY', '1000')}, ${read('PROBABILITY', '95')}, ${read('OBSERVATIONS', '100')}, ${read('MARGIN', '2')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '2')}, ${read('MARTINGALE_ENABLED', 'true')});\n`;
};
