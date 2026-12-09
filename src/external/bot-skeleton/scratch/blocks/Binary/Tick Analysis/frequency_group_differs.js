import { localize } from '@deriv-com/translations';
import { api_base } from '../../../../services/api/api-base';
import { modifyContextMenu } from '../../../utils';

const marketOptions = (...selected) => {
    const choices = new Map([
        ['1HZ75V', 'Volatility 75 (1s) Index'],
        ['1HZ25V', 'Volatility 25 (1s) Index'],
        ['1HZ50V', 'Volatility 50 (1s) Index'],
    ]);
    if (Array.isArray(api_base.active_symbols)) api_base.active_symbols.forEach(item => {
        const code = item?.underlying_symbol || item?.symbol;
        if (typeof code === 'string' && code) choices.set(code, item.display_name || code);
    });
    selected.filter(Boolean).forEach(code => { if (!choices.has(code)) choices.set(code, code); });
    return [...choices].map(([code, name]) => [name, code]);
};

window.Blockly.Blocks.frequency_group_differs_run = {
    init() {
        this.jsonInit(this.definition());
        // Keep the old input for saved workspaces, but the new rule uses no history window.
        if (this.workspace.rendered) this.getInput('WINDOW').setVisible(false);
        const market = this.getField('SIGNAL_MARKET');
        market.menuGenerator_ = () => marketOptions(this.savedSignalMarket, market.getValue());
        this.setNextStatement(false);
    },
    definition() {
        return {
            message0: localize('run Cross-Market Same Digit Differs stake %1 legacy window %2 take profit %3 stop loss %4 martingale multiplier %5 Market A (signal) %6'),
            message1: localize('Market B (execution): select in Trade parameters'),
            args0: [{ type: 'input_value', name: 'STAKE', check: 'Number' }, { type: 'input_value', name: 'WINDOW', check: 'Number' },
                { type: 'input_value', name: 'TAKE_PROFIT', check: 'Number' }, { type: 'input_value', name: 'STOP_LOSS', check: 'Number' },
                { type: 'input_value', name: 'MARTINGALE', check: 'Number' },
                { type: 'field_dropdown', name: 'SIGNAL_MARKET', options: marketOptions() }],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Each fresh digit on Market A triggers a Digit Differs trade on Market B using that same digit. Choose Market B in Trade parameters. Take profit and stop loss use session net profit; 0 disables a limit. A martingale multiplier of 1 disables martingale.'),
        };
    },
    mutationToDom() {
        const mutation = window.Blockly.utils.xml.createElement('mutation');
        mutation.setAttribute('signal_market', this.getFieldValue('SIGNAL_MARKET') || '1HZ75V');
        return mutation;
    },
    domToMutation(mutation) { this.savedSignalMarket = mutation.getAttribute('signal_market') || ''; },
    customContextMenu(menu) { modifyContextMenu(menu); },
    restricted_parents: ['before_purchase'],
};
window.Blockly.JavaScript.javascriptGenerator.forBlock.frequency_group_differs_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    const signalMarket = block.getFieldValue('SIGNAL_MARKET') || '1HZ75V';
    return `Bot.runFrequencyGroupDiffers(${read('STAKE', 'null')}, ${read('WINDOW', '1000')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('MARTINGALE', '1')}, ${JSON.stringify(signalMarket)});\n`;
};
