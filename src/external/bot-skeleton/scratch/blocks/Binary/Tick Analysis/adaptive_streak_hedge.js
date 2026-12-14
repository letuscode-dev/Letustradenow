import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.adaptive_streak_hedge_run = {
    init() { this.jsonInit(this.definition()); this.setNextStatement(false); },
    definition() {
        return {
            message0: localize('run Adaptive Streak Reversal and Continuation Hedge total stake %1 primary allocation %2 streak length %3 minimum virtual signals %4 take profit %5 stop loss %6 consecutive loss limit %7 martingale multiplier %8 enable martingale %9'),
            args0: ['TOTAL_STAKE', 'ALLOCATION', 'STREAK_LENGTH', 'MINIMUM_SIGNALS', 'TAKE_PROFIT', 'STOP_LOSS', 'CONSECUTIVE_LOSSES', 'MARTINGALE'].map(name => ({ type: 'input_value', name, check: 'Number' }))
                .concat([{ type: 'input_value', name: 'MARTINGALE_ENABLED', check: 'Boolean' }]),
            previousStatement: null, colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary, colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            category: window.Blockly.Categories.Before_Purchase,
            tooltip: localize('After a lower- or upper-zone streak, virtually tracks reversal and continuation hedges. It only buys Under 4 and Over 5 when at least 100 virtual signals validate a positive expected value and both current proposals qualify.'),
        };
    },
    customContextMenu(menu) { modifyContextMenu(menu); }, restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.adaptive_streak_hedge_run = block => {
    const generator = window.Blockly.JavaScript.javascriptGenerator;
    const read = (name, fallback) => generator.valueToCode(block, name, generator.ORDER_NONE) || fallback;
    return `Bot.runAdaptiveStreakHedge(${read('TOTAL_STAKE', 'null')}, ${read('ALLOCATION', '70')}, ${read('STREAK_LENGTH', '4')}, ${read('MINIMUM_SIGNALS', '100')}, ${read('TAKE_PROFIT', '0')}, ${read('STOP_LOSS', '0')}, ${read('CONSECUTIVE_LOSSES', '0')}, ${read('MARTINGALE', '2')}, ${read('MARTINGALE_ENABLED', 'false')});\n`;
};
