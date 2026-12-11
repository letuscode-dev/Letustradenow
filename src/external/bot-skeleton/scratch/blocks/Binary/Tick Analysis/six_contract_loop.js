import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.six_contract_loop_run = {
    init() {
        this.jsonInit(this.definition());
        // Retain the old saved field as a fallback for workspaces that cannot be migrated.
        this.getField('RECOVERY_PARITY').setVisible(false);
        this.setNextStatement(false);
    },
    definition() {
        return {
            message0: localize('run Six-Contract Loop stake %1 consecutive parity ticks %2 take profit %3 stop loss %4 martingale multiplier %5 recovery contract %6'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }, { type: 'input_value', name: 'CONFIRMATION', check: 'Number' },
                { type: 'input_value', name: 'TAKE_PROFIT', check: 'Number' }, { type: 'input_value', name: 'STOP_LOSS', check: 'Number' },
                { type: 'input_value', name: 'MARTINGALE', check: 'Number' },
                { type: 'input_value', name: 'RECOVERY_CHOICE', check: 'String' }],
            message1: '%1',
            args1: [{ type: 'field_dropdown', name: 'RECOVERY_PARITY', options: [[localize('Even'), 'EVEN'], [localize('Odd'), 'ODD']] }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Progress through six Digit Differs, Under and Over contracts after wins. After a loss, trade the selected recovery parity when the configured number of consecutive digits of that parity arrives. Select the market and duration in Trade parameters. Take profit and stop loss use session profit; 0 disables a limit.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.six_contract_loop_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    const recoveryParity = block.getFieldValue('RECOVERY_PARITY') || 'EVEN';
    return `Bot.runSixContractLoop(${read('STAKE', 'null')}, ${read('CONFIRMATION', '2')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '2')}, ${read('RECOVERY_CHOICE', JSON.stringify(recoveryParity))});\n`;
};

window.Blockly.Blocks.six_contract_loop_recovery_parity = {
    init() {
        this.jsonInit({
            message0: '%1',
            args0: [{ type: 'field_dropdown', name: 'PARITY', options: [[localize('Even'), 'EVEN'], [localize('Odd'), 'ODD']] }],
            output: 'String',
            colour: window.Blockly.Colours.Special1.colour,
            tooltip: localize('Choose the Even or Odd contract used during recovery.'),
        });
    },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.six_contract_loop_recovery_parity = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    return [JSON.stringify(block.getFieldValue('PARITY') || 'EVEN'), generator.ORDER_ATOMIC];
};
