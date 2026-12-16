import { localize } from '@deriv-com/translations';
import { excludeOptionFromContextMenu, modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.matching_over_under_purchase = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('Purchase {{ contract_type }}', { contract_type: '%1' }),
            args0: [{ type: 'field_dropdown', name: 'SIDE', options: [[localize('Digit Over 2'), 'OVER'], [localize('Digit Under 7'), 'UNDER']] }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize('Purchases the fixed contract and barrier once.'),
            category: window.Blockly.Categories.Before_Purchase,
        };
    },
    customContextMenu(menu) {
        excludeOptionFromContextMenu(menu, [localize('Enable Block'), localize('Disable Block')]);
        modifyContextMenu(menu);
    },
    restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.matching_over_under_purchase = block =>
    `Bot.purchaseMatchingOverUnder('${block.getFieldValue('SIDE') === 'UNDER' ? 'DIGITUNDER' : 'DIGITOVER'}');\n`;

window.Blockly.Blocks.matching_over_under_setup = {
    init() {
        this.jsonInit({ message0: localize('Matching Pair risk: stop loss %1 Martingale %2 multiplier %3 base stake %4 markets %5'),
            args0: [{ type: 'input_value', name: 'STOP', check: 'Number' },
                { type: 'input_value', name: 'MARTINGALE', check: 'Boolean' },
                { type: 'input_value', name: 'MULTIPLIER', check: 'Number' },
                { type: 'input_value', name: 'BASE', check: 'Number' },
                { type: 'input_value', name: 'MARKETS', check: 'String' }],
            previousStatement: null, nextStatement: null, colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary, colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Enter ALL, CURRENT, or comma-separated Volatility symbols. Zero disables stop loss; Martingale off retains the existing recovery formula.') });
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.matching_over_under_setup = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.configureMatchingOverUnderRisk(${read('STOP', '0')}, ${read('MARTINGALE', 'false')}, ${read('MULTIPLIER', '2')}, ${read('BASE', '0')});\nBot.startMatchingOverUnderScan(${read('MARKETS', "'ALL'")});\n`;
};

window.Blockly.Blocks.matching_over_under_continue = {
    init() {
        this.jsonInit({ message0: localize('Trade again if stop loss permits'), previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour, colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize('Stops after settlement when the session stop loss is reached.') });
    },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['after_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.matching_over_under_continue = () =>
    'if (Bot.matchingOverUnderMayContinue()) { Bot.isTradeAgain(true); return true; }\n';
