import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.anchor_transition_matrix_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Anchor Transition Matrix stake %1 tick window %2 take profit %3 stop loss %4 martingale multiplier %5'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }, { type: 'input_value', name: 'WINDOW', check: 'Number' },
                { type: 'input_value', name: 'TAKE_PROFIT', check: 'Number' }, { type: 'input_value', name: 'STOP_LOSS', check: 'Number' },
                { type: 'input_value', name: 'MARTINGALE', check: 'Number' }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('When the current digit is an anchor’s most frequent successor, trade Differs on that anchor. Take profit and stop loss use session net profit; 0 disables a limit. A martingale multiplier of 1 disables martingale.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.anchor_transition_matrix_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runAnchorTransitionMatrix(${read('STAKE', 'null')}, ${read('WINDOW', '1000')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '1')});\n`;
};

window.Blockly.Blocks.anchor_transition_matrix_least_run = {
    ...window.Blockly.Blocks.anchor_transition_matrix_run,
    definition() {
        return {
            ...window.Blockly.Blocks.anchor_transition_matrix_run.definition(),
            message0: localize('run Anchor Transition Matrix least frequent successor stake %1 tick window %2 take profit %3 stop loss %4 martingale multiplier %5'),
            tooltip: localize('When the current digit is an anchor’s least frequent successor, including zero occurrences, trade Differs on that anchor. Take profit and stop loss use session net profit; 0 disables a limit. A martingale multiplier of 1 disables martingale.'),
        };
    },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.anchor_transition_matrix_least_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runAnchorTransitionMatrixLeast(${read('STAKE', 'null')}, ${read('WINDOW', '1000')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '1')});\n`;
};

window.Blockly.Blocks.anchor_transition_matrix_over2_run = {
    ...window.Blockly.Blocks.anchor_transition_matrix_run,
    definition() {
        return {
            ...window.Blockly.Blocks.anchor_transition_matrix_run.definition(),
            message0: localize('run Anchor Transition Matrix most frequent successor Over 2 stake %1 tick window %2 take profit %3 stop loss %4 martingale multiplier %5 minimum probability (%) %6'),
            args0: [...window.Blockly.Blocks.anchor_transition_matrix_run.definition().args0,
                { type: 'input_value', name: 'MIN_PROBABILITY', check: 'Number' }],
            tooltip: localize('Trade Digit Over when the percentage of observed successors above the selected prediction meets the minimum probability. Take profit and stop loss use session net profit; 0 disables a limit. A martingale multiplier of 1 disables martingale.'),
        };
    },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.anchor_transition_matrix_over2_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runAnchorTransitionMatrixOver2(${read('STAKE', 'null')}, ${read('WINDOW', '1000')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '1')}, ${read('MIN_PROBABILITY', '75')});\n`;
};
