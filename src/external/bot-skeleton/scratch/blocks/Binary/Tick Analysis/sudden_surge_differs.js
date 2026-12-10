import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.sudden_surge_differs_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Sudden Surge Differs stake %1 ticks per window %2 take profit %3 stop loss %4 martingale multiplier %5 minimum occurrences %6'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }, { type: 'input_value', name: 'WINDOW', check: 'Number' },
                { type: 'input_value', name: 'TAKE_PROFIT', check: 'Number' }, { type: 'input_value', name: 'STOP_LOSS', check: 'Number' },
                { type: 'input_value', name: 'MARTINGALE', check: 'Number' }, { type: 'input_value', name: 'MIN_OCCURRENCES', check: 'Number' }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades Differs on the most frequent digit absent from the older window and present at least the specified number of times in the newer window. Select the market and duration in Trade parameters. Take profit and stop loss use session net profit; 0 disables a limit. A martingale multiplier of 1 disables martingale.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.sudden_surge_differs_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runSuddenSurgeDiffers(${read('STAKE', 'null')}, ${read('WINDOW', '10')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '1')}, ${read('MIN_OCCURRENCES', '3')});\n`;
};
