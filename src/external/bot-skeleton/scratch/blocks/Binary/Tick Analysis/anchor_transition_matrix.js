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
            tooltip: localize('When the current digit is an anchor’s most frequent successor, trade Differs on that anchor. Set the duration and the 2 to 1,000 tick window before starting.'),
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
            tooltip: localize('When the current digit is an anchor’s least frequent successor, including zero occurrences, trade Differs on that anchor.'),
        };
    },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.anchor_transition_matrix_least_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    return `Bot.runAnchorTransitionMatrixLeast(${generator.valueToCode(block, 'STAKE', generator.ORDER_NONE) || 'null'}, ${generator.valueToCode(block, 'WINDOW', generator.ORDER_NONE) || '1000'});\n`;
};

window.Blockly.Blocks.anchor_transition_matrix_over2_run = {
    ...window.Blockly.Blocks.anchor_transition_matrix_run,
    definition() {
        return {
            ...window.Blockly.Blocks.anchor_transition_matrix_run.definition(),
            message0: localize('run Anchor Transition Matrix most frequent successor Over 2 stake %1 tick window %2'),
            tooltip: localize('When the current digit’s most frequent successor is above the selected prediction, trade Digit Over.'),
        };
    },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.anchor_transition_matrix_over2_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    return `Bot.runAnchorTransitionMatrixOver2(${generator.valueToCode(block, 'STAKE', generator.ORDER_NONE) || 'null'}, ${generator.valueToCode(block, 'WINDOW', generator.ORDER_NONE) || '1000'});\n`;
};
