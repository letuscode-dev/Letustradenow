import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.adaptive_streak_hedge_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Adaptive Streak Reversal and Continuation Hedge total stake %1 primary allocation %2 streak length %3 strategy selection %4 initial automatic strategy %5 take profit %6 stop loss %7 consecutive loss limit %8 martingale multiplier %9 enable martingale %10'),
            args0: ['TOTAL_STAKE', 'ALLOCATION', 'STREAK_LENGTH'].map(name => ({ type: 'input_value', name, check: 'Number' })).concat([
                { type: 'field_dropdown', name: 'STRATEGY_MODE', options: [[localize('Automatic'), 'automatic'], [localize('Reversal'), 'reversal'], [localize('Continuation'), 'continuation']] },
                { type: 'field_dropdown', name: 'INITIAL_STRATEGY', options: [[localize('Continuation'), 'continuation'], [localize('Reversal'), 'reversal']] },
                ...['TAKE_PROFIT', 'STOP_LOSS', 'CONSECUTIVE_LOSSES', 'MARTINGALE'].map(name => ({ type: 'input_value', name, check: 'Number' })),
                { type: 'input_value', name: 'MARTINGALE_ENABLED', check: 'Boolean' },
            ]),
            previousStatement: null, colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary, colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('Buys a paired Under 4 and Over 5 one-tick hedge immediately after a qualifying lower- or upper-zone streak. Automatic mode uses only completed actual paired-hedge results; it starts with the selected initial strategy and never simulates trades.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); }, restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.adaptive_streak_hedge_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    const strategyMode = JSON.stringify(block.getFieldValue('STRATEGY_MODE') || 'automatic');
    const initialStrategy = JSON.stringify(block.getFieldValue('INITIAL_STRATEGY') || 'continuation');
    return `Bot.runAdaptiveStreakHedge(${read('TOTAL_STAKE', 'null')}, ${read('ALLOCATION', '70')}, ${read('STREAK_LENGTH', '4')}, ${strategyMode}, ${initialStrategy}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('CONSECUTIVE_LOSSES', '0')}, ${read('MARTINGALE', '2')}, ${read('MARTINGALE_ENABLED', 'false')});\n`;
};
