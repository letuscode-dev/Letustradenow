import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.three_reference_over_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Three Reference Over initial stake %1 recovery Over barrier %2 estimated recovery net payout percent %3 take profit %4 stop loss %5 entry duration in ticks %6 recovery duration in ticks %7 martingale multiplier %8'),
            args0: [
                { type: 'input_value', name: 'STAKE', check: 'Number' },
                { type: 'input_value', name: 'RECOVERY_BARRIER', check: 'Number' },
                { type: 'input_value', name: 'PAYOUT', check: 'Number' },
                { type: 'input_value', name: 'TAKE_PROFIT', check: 'Number' },
                { type: 'input_value', name: 'STOP_LOSS', check: 'Number' },
                { type: 'input_value', name: 'ENTRY_DURATION', check: 'Number' },
                { type: 'input_value', name: 'RECOVERY_DURATION', check: 'Number' },
                { type: 'input_value', name: 'MARTINGALE', check: 'Number' },
            ],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Tracks digits 0–9 as references. Entry and recovery use their configured durations. Take profit and stop loss are session net amounts; 0 disables a limit. A martingale multiplier above 1 replaces the recovery stake calculation.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.three_reference_over_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runThreeReferenceOver(${read('STAKE', 'null')}, ${read('RECOVERY_BARRIER', '3')}, ${read('PAYOUT', '63')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('ENTRY_DURATION', '3')}, ${read('RECOVERY_DURATION', '3')}, ${read('MARTINGALE', '1')});\n`;
};
