import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.virtual_loss_over_run = {
    init() {
        this.jsonInit(this.definition());
        // Preserve the dropdown value from previously saved bots when no new input is connected.
        this.appendDummyInput('LEGACY_THRESHOLD').appendField(new window.Blockly.FieldNumber(4, 1, Number.MAX_SAFE_INTEGER, 1), 'THRESHOLD_2').setVisible(false);
        this.setNextStatement(false);
    },
    definition() {
        return {
            message0: localize('run Virtual Loss Over 2 on all 1-second Volatility markets shared stake %1 Over 2 stake %2 stake mode %3 Over 2 %4 Over 2 loss threshold %5 virtual duration ticks %6 actual duration ticks %7 max simultaneous contracts %8 take profit %9 stop loss %10 max consecutive actual losses %11 max actual trades %12 trading mode %13 automatic reconnection %14'),
            args0: [
                { type: 'input_value', name: 'SHARED_STAKE', check: 'Number' },
                { type: 'input_value', name: 'STAKE_2', check: 'Number' },
                { type: 'field_dropdown', name: 'STAKE_MODE', options: [[localize('Shared'), '1'], [localize('Independent'), '0']] },
                { type: 'field_dropdown', name: 'ENABLE_OVER2', options: [[localize('Enabled'), '1'], [localize('Disabled'), '0']] },
                { type: 'input_value', name: 'THRESHOLD_2_VALUE', check: 'Number' },
                { type: 'input_value', name: 'VIRTUAL_DURATION', check: 'Number' }, { type: 'input_value', name: 'ACTUAL_DURATION', check: 'Number' },
                { type: 'input_value', name: 'MAX_CONTRACTS', check: 'Number' },
                { type: 'input_value', name: 'TAKE_PROFIT', check: 'Number' }, { type: 'input_value', name: 'STOP_LOSS', check: 'Number' },
                { type: 'input_value', name: 'MAX_LOSSES', check: 'Number' }, { type: 'input_value', name: 'MAX_TRADES', check: 'Number' },
                { type: 'field_dropdown', name: 'MODE', options: [[localize('Live trading'), 'LIVE'], [localize('Virtual only'), 'VIRTUAL']] },
                { type: 'field_dropdown', name: 'AUTO_RECONNECT', options: [[localize('Enabled'), '1'], [localize('Disabled'), '0']] },
            ],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Scans all active 1-second Volatility markets offering Digit Over; the selected market does not limit the scan. Simulates Over 2 contracts per market and buys Over 2 at the selected virtual loss threshold. Fixed stakes and session limits apply across the scanner. Durations are 1–3 ticks; 0 disables session limits. Shared stake and actual duration use Trade Options.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.virtual_loss_over_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    const field = (name, fallback) => block.getFieldValue(name) || fallback;
    return `Bot.runVirtualLossOver(${read('SHARED_STAKE', 'null')}, 1, ${read('STAKE_2', 'null')}, ${field('STAKE_MODE', '1')}, 0, ${field('ENABLE_OVER2', '1')}, 2, ${read('THRESHOLD_2_VALUE', field('THRESHOLD_2', '4'))}, ${read('VIRTUAL_DURATION', '1')}, ${read('ACTUAL_DURATION', '1')}, ${read('MAX_CONTRACTS', '1')}, 'OVER2', ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MAX_LOSSES', '0')}, ${read('MAX_TRADES', '0')}, '${field('MODE', 'LIVE')}', ${field('AUTO_RECONNECT', '1')});\n`;
};
