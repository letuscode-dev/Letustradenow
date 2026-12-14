import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.unchanged_percentage_differs_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return { message0: localize('run Unchanged Percentage Digit Differs stake %1 historical window %2 take profit %3 stop loss %4 martingale multiplier %5 enable martingale %6'),
            args0: ['STAKE', 'WINDOW', 'TAKE_PROFIT', 'STOP_LOSS', 'MARTINGALE'].map(name => ({ type: 'input_value', name, check: 'Number' })).concat([{ type: 'input_value', name: 'MARTINGALE_ENABLED', check: 'Boolean' }]),
            previousStatement: null, colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary, colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades Digit Differs against the incoming digit when its exact occurrence count is unchanged after updating the rolling window.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); }, restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.unchanged_percentage_differs_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runUnchangedPercentageDiffers(${read('STAKE', 'null')}, ${read('WINDOW', '100')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '2')}, ${read('MARTINGALE_ENABLED', 'true')});\n`;
};
