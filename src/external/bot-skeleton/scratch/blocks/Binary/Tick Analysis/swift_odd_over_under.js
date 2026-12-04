import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.swift_odd_over_under_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Swift Odd Over/Under stake %1 side (OVER or UNDER) %2 prediction %3 recovery payout profit %4 % max consecutive losses %5 take profit %6'),
            args0: [
                { type: 'input_value', name: 'STAKE', check: 'Number' },
                { type: 'input_value', name: 'SIDE', check: 'String' },
                ...['PREDICTION', 'PAYOUT', 'LOSSES', 'TARGET'].map(name => ({ type: 'input_value', name, check: 'Number' })),
            ],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades a one-tick Over or Under contract when the latest digit is odd. Waits for settlement before sizing the next trade. Recovery uses the estimated net profit payout percentage.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.swift_odd_over_under_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const args = ['STAKE', 'SIDE', 'PREDICTION', 'PAYOUT', 'LOSSES', 'TARGET']
        .map(name => generator.valueToCode(block, name, generator.ORDER_NONE) || 'null');
    return `Bot.runSwiftOddOverUnder(${args.join(', ')});\n`;
};
