import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.boundary_bounce_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Boundary Bounce fixed stake %1'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades 1-tick Over 2 or Under 7 on the selected market when the three-digit boundary pattern matches. Supports demo and real accounts; one contract at a time.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.boundary_bounce_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const stake = generator.valueToCode(block, 'STAKE', generator.ORDER_NONE) || 'null';
    return `Bot.runBoundaryBounce(${stake});\n`;
};
