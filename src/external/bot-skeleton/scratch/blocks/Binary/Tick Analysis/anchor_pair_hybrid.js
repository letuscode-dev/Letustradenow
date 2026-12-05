import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.anchor_pair_hybrid_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Anchor Pair Hybrid (demo only, all Volatility markets and digits 0-9) stake %1'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Scans active Volatility markets offering Even and Odd, regardless of the market selected above. Checks all digits independently and uses one demo contract at a time with a fixed stake.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.anchor_pair_hybrid_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const stake = generator.valueToCode(block, 'STAKE', generator.ORDER_NONE) || 'null';
    return `Bot.runAnchorPairHybrid(${stake});\n`;
};
