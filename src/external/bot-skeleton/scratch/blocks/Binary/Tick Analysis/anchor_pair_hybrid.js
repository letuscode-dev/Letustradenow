import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.anchor_pair_hybrid_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Anchor Pair Hybrid (demo only) stake %1 anchor digit %2'),
            args0: ['STAKE', 'ANCHOR'].map(name => ({ type: 'input_value', name, check: 'Number' })),
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('On a demo account, trades Even or Odd when the anchor follow-through and two-pair reversal agree. Uses one contract at a time and a fixed stake.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.anchor_pair_hybrid_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const args = ['STAKE', 'ANCHOR'].map(name => generator.valueToCode(block, name, generator.ORDER_NONE) || 'null');
    return `Bot.runAnchorPairHybrid(${args.join(', ')});\n`;
};
