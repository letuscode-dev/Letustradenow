import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.anchor_transition_matrix_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Anchor Transition Matrix stake %1 tick window %2'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }, { type: 'input_value', name: 'WINDOW', check: 'Number' }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades one-tick Differs against the most frequent successor in a rolling window of 2 to 1,000 ticks. Set the window before starting the bot.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.anchor_transition_matrix_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    return `Bot.runAnchorTransitionMatrix(${generator.valueToCode(block, 'STAKE', generator.ORDER_NONE) || 'null'}, ${generator.valueToCode(block, 'WINDOW', generator.ORDER_NONE) || '1000'});\n`;
};

window.Blockly.Blocks.anchor_transition_matrix_least_run = {
    ...window.Blockly.Blocks.anchor_transition_matrix_run,
    definition() {
        return {
            ...window.Blockly.Blocks.anchor_transition_matrix_run.definition(),
            message0: localize('run Anchor Transition Matrix least frequent successor stake %1 tick window %2'),
            tooltip: localize('Trades one-tick Differs against the least frequent successor, including digits with zero occurrences, in a rolling window of 2 to 1,000 ticks.'),
        };
    },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.anchor_transition_matrix_least_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    return `Bot.runAnchorTransitionMatrixLeast(${generator.valueToCode(block, 'STAKE', generator.ORDER_NONE) || 'null'}, ${generator.valueToCode(block, 'WINDOW', generator.ORDER_NONE) || '1000'});\n`;
};
