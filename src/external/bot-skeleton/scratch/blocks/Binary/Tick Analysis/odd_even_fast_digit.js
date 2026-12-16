import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.odd_even_fast_digit = {
    init() { this.jsonInit(this.definition()); },
    definition() {
        return { message0: localize('Latest cached digit'), output: 'Number',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND, colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary, colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            category: window.Blockly.Categories.Tick_Analysis,
            tooltip: localize('Reads the latest displayed digit from the live tick cache; returns -1 when it is unavailable.') };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.odd_even_fast_digit = () =>
    ['Bot.getCachedLastDigit()', window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC];
