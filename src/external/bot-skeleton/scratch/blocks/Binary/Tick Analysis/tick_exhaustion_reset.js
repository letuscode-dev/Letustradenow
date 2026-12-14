import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.tick_exhaustion_reset_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Tick Exhaustion Reset stake %1 consecutive movements %2 take profit %3 stop loss %4 martingale multiplier %5 enable martingale %6'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }, { type: 'input_value', name: 'MOVEMENTS', check: 'Number' },
                { type: 'input_value', name: 'TAKE_PROFIT', check: 'Number' }, { type: 'input_value', name: 'STOP_LOSS', check: 'Number' },
                { type: 'input_value', name: 'MARTINGALE', check: 'Number' }, { type: 'input_value', name: 'MARTINGALE_ENABLED', check: 'Boolean' }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour, colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary, category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('After consecutive falling prices buy Reset Call; after consecutive rising prices buy Reset Put. Select market and duration in Trade parameters. The market must support both contracts and the selected duration.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.tick_exhaustion_reset_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runTickExhaustionReset(${read('STAKE', 'null')}, ${read('MOVEMENTS', '5')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '2')}, ${read('MARTINGALE_ENABLED', 'true')});\n`;
};
