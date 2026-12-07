import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.last_two_high_under_eight_run = {
    init() {
        this.jsonInit(this.definition());
        this.setNextStatement(false);
    },
    definition() {
        return {
            message0: localize('run Two High Digits Under 8 on all Volatility markets, fixed stake %1'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Scans every active Volatility market that offers Digit Under. When the latest two digits are both 8 or 9, buys Under 8 for one tick on that market. Uses one contract at a time.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.last_two_high_under_eight_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const stake = generator.valueToCode(block, 'STAKE', generator.ORDER_NONE) || 'null';
    return `Bot.runLastTwoHighUnderEight(${stake});\n`;
};
