import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.virtual_loss_over_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Virtual Loss Over on all 1-second Volatility markets shared stake %1 Over 1 stake %2 Over 2 stake %3 stake mode %4 Over 1 %5 Over 2 %6 Over 1 loss threshold %7 Over 2 loss threshold %8 virtual duration ticks %9 actual duration ticks %10 max simultaneous contracts %11 simultaneous signals %12 take profit %13 stop loss %14 max consecutive actual losses %15 max actual trades %16 trading mode %17 automatic reconnection %18'),
            args0: [
                { type: 'input_value', name: 'SHARED_STAKE', check: 'Number' },
                { type: 'input_value', name: 'STAKE_1', check: 'Number' }, { type: 'input_value', name: 'STAKE_2', check: 'Number' },
                { type: 'field_dropdown', name: 'STAKE_MODE', options: [[localize('Shared'), '1'], [localize('Independent'), '0']] },
                { type: 'field_dropdown', name: 'ENABLE_OVER1', options: [[localize('Enabled'), '1'], [localize('Disabled'), '0']] },
                { type: 'field_dropdown', name: 'ENABLE_OVER2', options: [[localize('Enabled'), '1'], [localize('Disabled'), '0']] },
                { type: 'field_dropdown', name: 'THRESHOLD_1', options: [['2', '2'], ['3', '3']] },
                { type: 'field_dropdown', name: 'THRESHOLD_2', options: [['3', '3'], ['2', '2']] },
                { type: 'input_value', name: 'VIRTUAL_DURATION', check: 'Number' }, { type: 'input_value', name: 'ACTUAL_DURATION', check: 'Number' },
                { type: 'input_value', name: 'MAX_CONTRACTS', check: 'Number' },
                { type: 'field_dropdown', name: 'PRIORITY', options: [[localize('Over 1 priority'), 'OVER1'], [localize('Over 2 priority'), 'OVER2'], [localize('Alternate priority'), 'ALTERNATE'], [localize('Execute both when permitted'), 'BOTH']] },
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
            tooltip: localize('Scans all active 1-second Volatility markets offering Digit Over; the selected market does not limit the scan. Simulates separate Over 1 and Over 2 contracts per market and buys at the selected virtual loss threshold. Fixed stakes and session limits apply across the scanner. Durations are 1–3 ticks; 0 disables session limits. Shared stake and actual duration use Trade Options.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.virtual_loss_over_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    const field = (name, fallback) => block.getFieldValue(name) || fallback;
    return `Bot.runVirtualLossOver(${read('SHARED_STAKE', 'null')}, ${read('STAKE_1', 'null')}, ${read('STAKE_2', 'null')}, ${field('STAKE_MODE', '1')}, ${field('ENABLE_OVER1', '1')}, ${field('ENABLE_OVER2', '1')}, ${field('THRESHOLD_1', '2')}, ${field('THRESHOLD_2', '3')}, ${read('VIRTUAL_DURATION', '1')}, ${read('ACTUAL_DURATION', '1')}, ${read('MAX_CONTRACTS', '1')}, '${field('PRIORITY', 'OVER1')}', ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MAX_LOSSES', '0')}, ${read('MAX_TRADES', '0')}, '${field('MODE', 'LIVE')}', ${field('AUTO_RECONNECT', '1')});\n`;
};
