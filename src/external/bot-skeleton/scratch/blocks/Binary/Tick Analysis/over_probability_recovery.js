import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.over_probability_recovery_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Over Probability Recovery stake %1 tick window %2 Over 2 minimum percent %3 Over 4 recovery minimum percent %4 estimated recovery net payout percent %5'),
            args0: [
                { type: 'input_value', name: 'STAKE', check: 'Number' },
                { type: 'input_value', name: 'WINDOW', check: 'Number' },
                { type: 'input_value', name: 'ENTRY_THRESHOLD', check: 'Number' },
                { type: 'input_value', name: 'RECOVERY_THRESHOLD', check: 'Number' },
                { type: 'input_value', name: 'PAYOUT', check: 'Number' },
            ],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades Over 2 at the entry threshold; after losses, trades Over 4 at the recovery threshold using a stake sized from the estimated net profit payout percentage. A 100 percent net payout means profit equal to the stake, excluding returned stake. The estimate may differ from the actual payout. Recovery continues until confirmed profit covers the outstanding loss.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.over_probability_recovery_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runOverProbabilityRecovery(${read('STAKE', 'null')}, ${read('WINDOW', '15')}, ${read('ENTRY_THRESHOLD', '60')}, ${read('RECOVERY_THRESHOLD', '50')}, ${read('PAYOUT', '100')});\n`;
};
