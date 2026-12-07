import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.last_two_high_under_eight_run = {
    init() {
        this.jsonInit(this.definition());
        this.setNextStatement(false);
    },
    definition() {
        return {
            message0: localize('run High Digits Under on all Volatility markets, fixed stake %1 consecutive digits over 7 %2 Under barrier %3'),
            args0: [
                { type: 'input_value', name: 'STAKE', check: 'Number' },
                { type: 'input_value', name: 'COUNT', check: 'Number' },
                { type: 'input_value', name: 'BARRIER', check: 'Number' },
            ],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Scans active Volatility markets. When the configured number of consecutive last digits are 8 or 9, buys Digit Under at the configured barrier for one tick. Uses one contract at a time.'),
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
    const count = generator.valueToCode(block, 'COUNT', generator.ORDER_NONE) || '2';
    const barrier = generator.valueToCode(block, 'BARRIER', generator.ORDER_NONE) || '8';
    return `Bot.runLastTwoHighUnderEight(${stake}, ${count}, ${barrier});\n`;
};
