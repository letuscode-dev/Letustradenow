import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.over_probability_recovery_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Over Probability Recovery stake %1 tick window %2 Over 2 minimum percent %3 Over 4 recovery minimum percent %4'),
            args0: [
                { type: 'input_value', name: 'STAKE', check: 'Number' },
                { type: 'input_value', name: 'WINDOW', check: 'Number' },
                { type: 'input_value', name: 'ENTRY_THRESHOLD', check: 'Number' },
                { type: 'input_value', name: 'RECOVERY_THRESHOLD', check: 'Number' },
            ],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('On the selected market, uses a full rolling window of last digits. Trades one-tick Over 2 at the entry threshold; after any loss waits for the Over 4 recovery threshold. A win returns to entry. Both modes use the fixed stake.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.over_probability_recovery_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runOverProbabilityRecovery(${read('STAKE', 'null')}, ${read('WINDOW', '15')}, ${read('ENTRY_THRESHOLD', '60')}, ${read('RECOVERY_THRESHOLD', '50')});\n`;
};
