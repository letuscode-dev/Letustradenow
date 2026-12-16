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

window.Blockly.Blocks.odd_even_streak = {
    init() { this.jsonInit(this.definition()); },
    definition() {
        return { message0: localize('Last %1 digits are %2'),
            args0: [{ type: 'input_value', name: 'COUNT', check: 'Number' },
                { type: 'field_dropdown', name: 'PARITY', options: [[localize('Even'), 'EVEN'], [localize('Odd'), 'ODD']] }],
            output: 'Boolean', outputShape: window.Blockly.OUTPUT_SHAPE_ROUND, colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary, colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            category: window.Blockly.Categories.Tick_Analysis,
            tooltip: localize('Matches 1 to 1000 consecutive digits using the market precision.') };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.odd_even_streak = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const count = generator.valueToCode(block, 'COUNT', generator.ORDER_NONE) || '0';
    return [`Bot.matchesOddEvenStreak(${block.getFieldValue('PARITY') === 'ODD' ? 1 : 0}, ${count})`, generator.ORDER_FUNCTION_CALL];
};

window.Blockly.Blocks.odd_even_transition = {
    init() { this.jsonInit(this.definition()); },
    definition() {
        return { message0: localize('Previous digit opposite, current digit %1'),
            args0: [{ type: 'field_dropdown', name: 'PARITY', options: [[localize('Even'), 'EVEN'], [localize('Odd'), 'ODD']] }],
            output: 'Boolean', outputShape: window.Blockly.OUTPUT_SHAPE_ROUND, colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary, colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            category: window.Blockly.Categories.Tick_Analysis,
            tooltip: localize('Checks the two newest market digits with known precision.') };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.odd_even_transition = block =>
    [`Bot.matchesOddEvenTransition(${block.getFieldValue('PARITY') === 'ODD' ? 1 : 0})`, window.Blockly.JavaScript.javascriptGenerator.ORDER_FUNCTION_CALL];

window.Blockly.Blocks.odd_even_selected_mode = {
    init() { this.jsonInit(this.definition()); },
    definition() {
        return { message0: localize('Selected Even/Odd side (both: %1)'),
            args0: [{ type: 'input_value', name: 'MODE', check: 'Number' }], output: 'Number',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND, colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary, colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            category: window.Blockly.Categories.Tick_Analysis,
            tooltip: localize('Uses the selected contract; when both are enabled, uses 0 for Even or 1 for Odd.') };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.odd_even_selected_mode = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const mode = generator.valueToCode(block, 'MODE', generator.ORDER_NONE) || '-1';
    return [`Bot.resolveOddEvenSelection(${mode})`, generator.ORDER_FUNCTION_CALL];
};

window.Blockly.Blocks.odd_even_matching_pair = {
    init() { this.jsonInit(this.definition()); },
    definition() {
        return { message0: localize('Identical two-digit pair'), output: 'Number',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND, colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary, colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            category: window.Blockly.Categories.Tick_Analysis,
            tooltip: localize('Returns 0 for an identical even pair, 1 for an identical odd pair, or -1 when there is no valid signal.') };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.odd_even_matching_pair = () =>
    ['Bot.getMatchingOddEvenPair()', window.Blockly.JavaScript.javascriptGenerator.ORDER_FUNCTION_CALL];

window.Blockly.Blocks.matching_over_under_pair = { ...window.Blockly.Blocks.odd_even_matching_pair };
window.Blockly.JavaScript.javascriptGenerator.forBlock.matching_over_under_pair = () =>
    ['Bot.getMatchingOverUnderPair()', window.Blockly.JavaScript.javascriptGenerator.ORDER_FUNCTION_CALL];
