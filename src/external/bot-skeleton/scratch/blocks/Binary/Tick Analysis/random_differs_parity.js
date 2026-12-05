import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.random_differs_parity_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Random Differs Parity Recovery stake %1 recovery payout profit %2 % max consecutive losses %3 take profit %4'),
            args0: ['STAKE', 'PAYOUT', 'LOSSES', 'TARGET'].map(name => ({ type: 'input_value', name, check: 'Number' })),
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Trades a random Digit Differs on the selected market. After a loss, trades the latest digit parity on Volatility 10 Index until the loss is recovered. One contract at a time.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.random_differs_parity_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const args = ['STAKE', 'PAYOUT', 'LOSSES', 'TARGET']
        .map(name => generator.valueToCode(block, name, generator.ORDER_NONE) || 'null');
    return `Bot.runRandomDiffersParity(${args.join(', ')});\n`;
};
