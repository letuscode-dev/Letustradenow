import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.third_tick_anchor_differs_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Third Tick Anchor Differs fixed stake %1'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Tracks all digits as anchors on the selected market. Records the third subsequent digit and trades Differs for the configured duration when that anchor appears again. Uses one contract at a time.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.third_tick_anchor_differs_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const stake = generator.valueToCode(block, 'STAKE', generator.ORDER_NONE) || 'null';
    return `Bot.runThirdTickAnchorDiffers(${stake});\n`;
};
