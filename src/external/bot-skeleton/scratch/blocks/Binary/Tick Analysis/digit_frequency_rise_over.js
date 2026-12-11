import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.digit_frequency_rise_over_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Digit Frequency Rise Over 2 stake %1 tick window %2 take profit %3 stop loss %4 Over 3 recovery net payout (%) %5'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }, { type: 'input_value', name: 'WINDOW', check: 'Number' },
                { type: 'input_value', name: 'TAKE_PROFIT', check: 'Number' }, { type: 'input_value', name: 'STOP_LOSS', check: 'Number' },
                { type: 'input_value', name: 'PAYOUT_PERCENT', check: 'Number' }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades Digit Over 2 when the previous digit occurs less frequently than the current digit in the rolling window. After a loss, trades Over 3 using the same signal until a win. The recovery stake is accumulated losses divided by the configured Over 3 net payout rate, rounded up to currency precision. Take profit and stop loss use session net profit; 0 disables a limit.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.digit_frequency_rise_over_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runDigitFrequencyRiseOver(${read('STAKE', 'null')}, ${read('WINDOW', '1000')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('PAYOUT_PERCENT', '63')});\n`;
};
