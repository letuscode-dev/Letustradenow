import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

const inputs = [
    ['STAKE', 'Number', '1'], ['ENABLED', 'Number', '1'], ['PAYOUT', 'Number', '63'],
    ['SIDE', 'String', "'OVER'"], ['PREDICTION', 'Number', '3'], ['CONDITION_SIDE', 'String', "'BELOW'"],
    ['CONDITION_DIGIT', 'Number', '5'], ['CONDITION_COUNT', 'Number', '2'], ['DURATION', 'Number', '1'],
    ['MAX_STAKE', 'Number', '0'], ['MAX_LOSSES', 'Number', '0'], ['STOP_LOSS', 'Number', '0'], ['TAKE_PROFIT', 'Number', '0'],
];

window.Blockly.Blocks.digit_recurrence_countdown_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Digit Recurrence Countdown stake %1 recovery enabled (1 or 0) %2 recovery payout profit %3 % side (OVER or UNDER) %4 prediction %5 condition (BELOW or ABOVE) %6 digit %7 consecutive ticks %8 recovery duration (ticks) %9 maximum stake (0 disables) %10 maximum consecutive losses (0 disables) %11 stop loss (0 disables) %12 take profit (0 disables) %13'),
            args0: inputs.map(([name, check]) => ({ type: 'input_value', name, check })),
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Tracks each digit countdown. On a Differs loss, recover using the configured condition and Over/Under contract; recovery losses retry immediately. One contract at a time.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.digit_recurrence_countdown_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const args = inputs.map(([name, _check, fallback]) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback);
    return `Bot.runDigitRecurrenceCountdown(${args.join(', ')});\n`;
};
