import { observer } from '../../../utils/observer';
import { isAllRequiredBlocksEnabled } from '../index';

jest.mock('../../../constants/config', () => ({
    config: () => ({ mandatoryMainBlocks: ['trade_definition', 'before_purchase', 'purchase'], workspaces: { previewWorkspaceStartScale: 1 } }),
}));
jest.mock('../../../utils/observer', () => ({ observer: { emit: jest.fn() } }));

const makeBlock = (type, extra = {}) => ({ type, childBlocks_: [], parentBlock_: null, ...extra });
const makeWorkspace = block => {
    const blocks = [makeBlock('trade_definition_tradeoptions'), makeBlock('trade_definition'),
        makeBlock('before_purchase'), ...(block ? [block] : [])];
    return { getAllBlocks: () => blocks };
};
const makePurchase = extra => makeBlock('third_tick_anchor_differs_run', {
    isDescendantOf: type => type === 'before_purchase', ...extra,
});

describe('Free bot purchase validation', () => {
    const originalBlockly = window.Blockly;
    afterEach(() => { window.Blockly = originalBlockly; jest.clearAllMocks(); });
    it('allows the enabled runner in purchase conditions to start', () => {
        const workspace = makeWorkspace(makePurchase());
        window.Blockly = { derivWorkspace: workspace };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
        expect(observer.emit).not.toHaveBeenCalledWith('ui.log.error', expect.anything());
    });
    it('rejects the disabled runner with a purchase error', () => {
        const workspace = makeWorkspace(makePurchase({ disabled: true }));
        window.Blockly = { derivWorkspace: workspace };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(false);
        expect(observer.emit).toHaveBeenCalledWith('ui.log.error', expect.stringContaining('mandatory'));
    });
    it('allows an enabled runner when another purchase alternative is disabled', () => {
        const runner = makePurchase();
        const disabledPurchase = makeBlock('purchase', { disabled: true, isDescendantOf: type => type === 'before_purchase' });
        const before = makeBlock('before_purchase', { childBlocks_: [runner, disabledPurchase] });
        const workspace = { getAllBlocks: () => [makeBlock('trade_definition_tradeoptions'), makeBlock('trade_definition'), before, runner, disabledPurchase] };
        window.Blockly = { derivWorkspace: workspace };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
        expect(observer.emit).not.toHaveBeenCalledWith('ui.log.error', expect.anything());
    });
    it('checks disabled blocks in the workspace being validated', () => {
        const workspace = makeWorkspace(makePurchase());
        window.Blockly = { derivWorkspace: makeWorkspace(makePurchase({ disabled: true })) };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
    });
    it('rejects a missing or misplaced runner', () => {
        for (const block of [null, makePurchase({ isDescendantOf: () => false })]) {
            const workspace = makeWorkspace(block);
            window.Blockly = { derivWorkspace: workspace };
            expect(isAllRequiredBlocksEnabled(workspace)).toBe(false);
        }
    });
    it('requires the odd-digit runner to be enabled inside purchase conditions', () => {
        const runner = makeBlock('odd_digit_over_run', { isDescendantOf: type => type === 'before_purchase' });
        const workspace = makeWorkspace(runner);
        window.Blockly = { derivWorkspace: workspace };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
        runner.disabled = true;
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(false);
        runner.disabled = false;
        runner.isDescendantOf = () => false;
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(false);
    });
    it('recognizes the Odd Even bot single-attempt purchase in purchase conditions', () => {
        const block = makeBlock('odd_even_single_purchase', { isDescendantOf: type => type === 'before_purchase' });
        const workspace = makeWorkspace(block);
        window.Blockly = { derivWorkspace: workspace };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
        block.disabled = true;
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(false);
    });
    it('recognizes the Matching Pair Over Under purchase in purchase conditions', () => {
        const block = makeBlock('matching_over_under_purchase', { isDescendantOf: type => type === 'before_purchase' });
        const workspace = makeWorkspace(block);
        window.Blockly = { derivWorkspace: workspace };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
        block.disabled = true;
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(false);
    });
});

it('accepts the new runner as a purchase block only inside purchase conditions', () => {
    const previous = window.Blockly;
    try {
        const runner = makeBlock('three_reference_over_run', { isDescendantOf: type => type === 'before_purchase' });
        const workspace = makeWorkspace(runner);
        window.Blockly = { derivWorkspace: workspace };
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
        runner.isDescendantOf = () => false;
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(false);
    } finally {
        window.Blockly = previous;
    }
});

it.each([
    ['Third Tick Anchor Differs', 'third_tick_anchor_differs_run'],
    ['Three Reference Over', 'three_reference_over_run'],
    ['High Digits Under', 'last_two_high_under_eight_run'],
    ['Virtual Loss Over', 'virtual_loss_over_run'],
    ['Anchor Transition Matrix Most', 'anchor_transition_matrix_run'],
    ['Anchor Transition Matrix Least', 'anchor_transition_matrix_least_run'],
    ['Anchor Transition Matrix Over 2', 'anchor_transition_matrix_over2_run'],
    ['Digit Frequency Group Pairs', 'frequency_group_differs_run'],
    ['Sudden Surge Differs', 'sudden_surge_differs_run'],
    ['Digit Frequency Rise Over 2', 'digit_frequency_rise_over_run'],
    ['Odd Digit Over 2', 'odd_digit_over_run'],
    ['Tick Exhaustion Reset', 'tick_exhaustion_reset_run'],
    ['Adaptive Reset Probability Matrix', 'adaptive_reset_probability_run'],
    ['Dominant Digit Anchor Momentum', 'dominant_digit_momentum_run'],
    ['Dual Digit Momentum', 'dual_digit_momentum_run'],
    ['Unchanged Percentage Digit Differs', 'unchanged_percentage_differs_run'],
    ['Adaptive Conditional Digit Avoidance', 'adaptive_conditional_digit_avoidance_run'],
    ['Six-Contract Loop', 'six_contract_loop_run'],
])('loads the %s purchase stack in Blockly and passes required-block validation', (_label, runnerType) => {
    const Blockly = require('blockly');
    const templateXml = runnerType === 'odd_digit_over_run'
        ? require('../../../../../pages/free-bots/bots/odd-digit-over').ODD_DIGIT_OVER_XML
        : runnerType === 'third_tick_anchor_differs_run'
        ? require('../../../../../pages/free-bots/bots/third-tick-anchor-differs').THIRD_TICK_ANCHOR_DIFFERS_XML
        : runnerType === 'three_reference_over_run'
            ? require('../../../../../pages/free-bots/bots/three-reference-over').THREE_REFERENCE_OVER_XML
            : runnerType === 'last_two_high_under_eight_run'
                ? require('../../../../../pages/free-bots/bots/two-high-digits-under-eight').TWO_HIGH_DIGITS_UNDER_EIGHT_XML
                : runnerType === 'six_contract_loop_run'
                    ? require('../../../../../pages/free-bots/bots/six-contract-loop').SIX_CONTRACT_LOOP_XML
                : runnerType === 'sudden_surge_differs_run'
                    ? require('../../../../../pages/free-bots/bots/sudden-surge-differs').SUDDEN_SURGE_DIFFERS_XML
                : runnerType === 'digit_frequency_rise_over_run'
                    ? require('../../../../../pages/free-bots/bots/digit-frequency-rise-over').DIGIT_FREQUENCY_RISE_OVER_XML
                : runnerType === 'tick_exhaustion_reset_run'
                    ? require('../../../../../pages/free-bots/bots/tick-exhaustion-reset').TICK_EXHAUSTION_RESET_XML
                : runnerType === 'adaptive_reset_probability_run'
                    ? require('../../../../../pages/free-bots/bots/adaptive-reset-probability').ADAPTIVE_RESET_PROBABILITY_XML
                : runnerType === 'dominant_digit_momentum_run'
                    ? require('../../../../../pages/free-bots/bots/dominant-digit-momentum').DOMINANT_DIGIT_MOMENTUM_XML
                : runnerType === 'dual_digit_momentum_run'
                    ? require('../../../../../pages/free-bots/bots/dual-digit-momentum').DUAL_DIGIT_MOMENTUM_XML
                : runnerType === 'unchanged_percentage_differs_run'
                    ? require('../../../../../pages/free-bots/bots/unchanged-percentage-differs').UNCHANGED_PERCENTAGE_DIFFERS_XML
                : runnerType === 'adaptive_conditional_digit_avoidance_run'
                    ? require('../../../../../pages/free-bots/bots/adaptive-conditional-digit-avoidance').ADAPTIVE_CONDITIONAL_DIGIT_AVOIDANCE_XML
                : runnerType === 'frequency_group_differs_run'
                    ? require('../../../../../pages/free-bots/bots/frequency-group-differs').FREQUENCY_GROUP_DIFFERS_XML
                : runnerType === 'anchor_transition_matrix_over2_run'
                    ? require('../../../../../pages/free-bots/bots/anchor-transition-matrix-over2').ANCHOR_TRANSITION_MATRIX_OVER2_XML
                : runnerType === 'anchor_transition_matrix_least_run'
                    ? require('../../../../../pages/free-bots/bots/anchor-transition-matrix-least').ANCHOR_TRANSITION_MATRIX_LEAST_XML
                    : runnerType === 'anchor_transition_matrix_run'
                        ? require('../../../../../pages/free-bots/bots/anchor-transition-matrix').ANCHOR_TRANSITION_MATRIX_XML
                        : require('../../../../../pages/free-bots/bots/virtual-loss-over').VIRTUAL_LOSS_OVER_XML;
    const previous = window.Blockly;
    const previousBefore = Blockly.Blocks.before_purchase;
    const previousRunner = Blockly.Blocks[runnerType];
    const previousAnchorRunner = Blockly.Blocks.anchor_transition_matrix_run;
    const previousLeastRunner = Blockly.Blocks.anchor_transition_matrix_least_run;
    const previousOver2Runner = Blockly.Blocks.anchor_transition_matrix_over2_run;
    const previousTrade = Blockly.Blocks.trade_definition;
    const previousOptions = Blockly.Blocks.trade_definition_tradeoptions;
    const workspace = new Blockly.Workspace();
    const generator = { forBlock: {}, ORDER_NONE: 0 };
    window.Blockly = { ...Blockly, derivWorkspace: workspace, Blocks: Blockly.Blocks,
        JavaScript: { javascriptGenerator: generator },
        Colours: { Special1: { colour: 100, colourSecondary: 100, colourTertiary: 100 } },
        Categories: { Before_Purchase: 'before_purchase' } };
    Blockly.Blocks.before_purchase = { init() { this.appendStatementInput('BEFOREPURCHASE_STACK').setCheck('Purchase'); } };
    Blockly.Blocks.trade_definition = { init() { this.appendDummyInput(); } };
    Blockly.Blocks.trade_definition_tradeoptions = { init() { this.appendDummyInput(); } };
    let isolatedApiBase;
    try {
        jest.isolateModules(() => {
            if (runnerType === 'odd_digit_over_run') require('../../blocks/Binary/Tick Analysis/odd_digit_over');
            else if (runnerType === 'third_tick_anchor_differs_run') require('../../blocks/Binary/Tick Analysis/third_tick_anchor_differs');
            else if (runnerType === 'three_reference_over_run') require('../../blocks/Binary/Tick Analysis/three_reference_over');
            else if (runnerType === 'last_two_high_under_eight_run') require('../../blocks/Binary/Tick Analysis/last_two_high_under_eight');
            else if (runnerType === 'six_contract_loop_run') require('../../blocks/Binary/Tick Analysis/six_contract_loop');
            else if (runnerType === 'sudden_surge_differs_run') require('../../blocks/Binary/Tick Analysis/sudden_surge_differs');
            else if (runnerType === 'digit_frequency_rise_over_run') require('../../blocks/Binary/Tick Analysis/digit_frequency_rise_over');
            else if (runnerType === 'tick_exhaustion_reset_run') require('../../blocks/Binary/Tick Analysis/tick_exhaustion_reset');
            else if (runnerType === 'adaptive_reset_probability_run') require('../../blocks/Binary/Tick Analysis/adaptive_reset_probability');
            else if (runnerType === 'dominant_digit_momentum_run') require('../../blocks/Binary/Tick Analysis/dominant_digit_momentum');
            else if (runnerType === 'dual_digit_momentum_run') require('../../blocks/Binary/Tick Analysis/dual_digit_momentum');
            else if (runnerType === 'unchanged_percentage_differs_run') require('../../blocks/Binary/Tick Analysis/unchanged_percentage_differs');
            else if (runnerType === 'adaptive_conditional_digit_avoidance_run') require('../../blocks/Binary/Tick Analysis/adaptive_conditional_digit_avoidance');
            else if (runnerType === 'frequency_group_differs_run') {
                isolatedApiBase = require('../../../services/api/api-base').api_base;
                require('../../blocks/Binary/Tick Analysis/frequency_group_differs');
            }
            else if (['anchor_transition_matrix_run', 'anchor_transition_matrix_least_run', 'anchor_transition_matrix_over2_run'].includes(runnerType)) require('../../blocks/Binary/Tick Analysis/anchor_transition_matrix');
            else require('../../blocks/Binary/Tick Analysis/virtual_loss_over');
        });
        const template = Blockly.utils.xml.textToDom(templateXml);
        const purchase = template.querySelector('block[type="before_purchase"]');
        const xml = Blockly.utils.xml.textToDom('<xml></xml>');
        xml.appendChild(purchase.cloneNode(true));
        Blockly.Xml.domToWorkspace(xml, workspace);
        const runner = workspace.getAllBlocks().find(block => block.type === runnerType);
        expect(runner.getParent()?.type).toBe('before_purchase');
        if (['anchor_transition_matrix_run', 'anchor_transition_matrix_least_run', 'anchor_transition_matrix_over2_run',
            'third_tick_anchor_differs_run', 'last_two_high_under_eight_run', 'frequency_group_differs_run'].includes(runnerType)) {
            const oldXml = Blockly.utils.xml.textToDom('<xml></xml>');
            const oldPurchase = purchase.cloneNode(true);
            ['TAKE_PROFIT', 'STOP_LOSS', 'MARTINGALE', 'MIN_PROBABILITY'].forEach(name => oldPurchase.querySelector(`block[type="${runnerType}"] > value[name="${name}"]`)?.remove());
            oldXml.appendChild(oldPurchase);
            const oldWorkspace = new Blockly.Workspace();
            try {
                Blockly.Xml.domToWorkspace(oldXml, oldWorkspace);
                const oldRunner = oldWorkspace.getAllBlocks().find(block => block.type === runnerType);
                generator.valueToCode = (block, name) => block.getInputTargetBlock(name) ? name.toLowerCase() : '';
                const suffix = runnerType === 'anchor_transition_matrix_over2_run' ? /, 0, 0, 1, 75\);\n$/
                    : runnerType === 'frequency_group_differs_run' ? /, 0, 0, 1, "1HZ75V"\);\n$/ : /, 0, 0, 1\);\n$/;
                expect(generator.forBlock[runnerType](oldRunner)).toMatch(suffix);
            } finally { oldWorkspace.dispose(); }
        }
        if (runnerType === 'anchor_transition_matrix_over2_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runAnchorTransitionMatrixOver2(stake, window, take_profit, stop_loss, martingale, min_probability);\n');
        }
        if (runnerType === 'sudden_surge_differs_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runSuddenSurgeDiffers(stake, window, take_profit, stop_loss, martingale, min_occurrences);\n');
        }
        if (runnerType === 'digit_frequency_rise_over_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runDigitFrequencyRiseOver(stake, window, take_profit, stop_loss, payout_percent);\n');
        }
        if (runnerType === 'tick_exhaustion_reset_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runTickExhaustionReset(stake, movements, take_profit, stop_loss, martingale, martingale_enabled);\n');
        }
        if (runnerType === 'adaptive_reset_probability_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runAdaptiveResetProbability(stake, history, pattern, probability, observations, margin, take_profit, stop_loss, martingale, martingale_enabled);\n');
        }
        if (runnerType === 'dominant_digit_momentum_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runDominantDigitMomentum(stake, long, short, count, over, minimum, take_profit, stop_loss, martingale, martingale_enabled);\n');
            generator.valueToCode = () => '';
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runDominantDigitMomentum(null, 100, 20, 2, 70, 0, 0, 0, 2, true);\n');
        }
        if (runnerType === 'dual_digit_momentum_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runDualDigitMomentum(stake, long, null, null, take_profit, stop_loss, martingale, martingale_enabled, direction);\n');
            generator.valueToCode = () => '';
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runDualDigitMomentum(null, 100, null, null, 0, 0, 2, true, "BOTH");\n');
            expect(runner.getInput('SHORT')).toBeNull();
            expect(runner.getInput('MINIMUM')).toBeNull();
            const selector = workspace.newBlock('dual_digit_momentum_direction');
            expect(selector.getFieldValue('DIRECTION')).toBe('BOTH');
            for (const choice of ['BOTH', 'OVER', 'UNDER']) {
                selector.setFieldValue(choice, 'DIRECTION');
                expect(generator.forBlock.dual_digit_momentum_direction(selector)[0]).toBe(JSON.stringify(choice));
            }
            const legacy = Blockly.utils.xml.textToDom('<xml></xml>'), oldPurchase = purchase.cloneNode(true);
            oldPurchase.querySelector('block[type="dual_digit_momentum_run"] > value[name="DIRECTION"]')?.remove();
            legacy.appendChild(oldPurchase);
            const oldWorkspace = new Blockly.Workspace();
            try {
                Blockly.Xml.domToWorkspace(legacy, oldWorkspace);
                const oldRunner = oldWorkspace.getAllBlocks().find(block => block.type === runnerType);
                generator.valueToCode = (block, name) => block.getInputTargetBlock(name) ? name.toLowerCase() : '';
                expect(generator.forBlock[runnerType](oldRunner)).toContain(', "BOTH");');
                expect(generator.forBlock[runnerType](oldRunner)).toContain('stake, long, null, null,');
            } finally { oldWorkspace.dispose(); }
        }
        if (runnerType === 'unchanged_percentage_differs_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runUnchangedPercentageDiffers(stake, window, take_profit, stop_loss, martingale, martingale_enabled);\n');
            generator.valueToCode = () => '';
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runUnchangedPercentageDiffers(null, 100, 0, 0, 2, true);\n');
        }
        if (runnerType === 'adaptive_conditional_digit_avoidance_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runAdaptiveConditionalDigitAvoidance(stake, history, probability, observations, margin, take_profit, stop_loss, martingale, martingale_enabled);\n');
            generator.valueToCode = () => '';
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runAdaptiveConditionalDigitAvoidance(null, 1000, 95, 100, 2, 0, 0, 2, true);\n');
        }
        if (runnerType === 'six_contract_loop_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runSixContractLoop(stake, confirmation, take_profit, stop_loss, martingale, recovery_choice);\n');
            const legacy = Blockly.utils.xml.textToDom('<xml></xml>');
            const oldPurchase = purchase.cloneNode(true);
            const oldRunner = oldPurchase.querySelector('block[type="six_contract_loop_run"]');
            oldRunner.querySelector('value[name="RECOVERY_CHOICE"]')?.remove();
            oldRunner.appendChild(Blockly.utils.xml.textToDom('<field name="RECOVERY_PARITY">ODD</field>'));
            legacy.appendChild(oldPurchase);
            const legacyWorkspace = new Blockly.Workspace();
            try {
                Blockly.Xml.domToWorkspace(legacy, legacyWorkspace);
                const legacyRunner = legacyWorkspace.getAllBlocks().find(block => block.type === runnerType);
                generator.valueToCode = (block, name) => block.getInputTargetBlock(name) ? name.toLowerCase() : '';
                expect(legacyRunner.getFieldValue('RECOVERY_PARITY')).toBe('ODD');
                expect(generator.forBlock[runnerType](legacyRunner)).toContain(', "ODD");');
            } finally { legacyWorkspace.dispose(); }
        }
        if (runnerType === 'frequency_group_differs_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runFrequencyGroupDiffers(stake, window, take_profit, stop_loss, martingale, "1HZ75V");\n');
            const legacyXml = Blockly.utils.xml.textToDom('<xml></xml>');
            const legacyPurchase = purchase.cloneNode(true);
            const legacyRunner = legacyPurchase.querySelector('block[type="frequency_group_differs_run"]');
            legacyRunner.insertBefore(Blockly.utils.xml.textToDom('<value name="WINDOW"><block type="math_number"><field name="NUM">250</field></block></value>'), legacyRunner.querySelector('value[name="TAKE_PROFIT"]'));
            legacyXml.appendChild(legacyPurchase);
            const legacyWorkspace = new Blockly.Workspace();
            try {
                Blockly.Xml.domToWorkspace(legacyXml, legacyWorkspace);
                const restoredRunner = legacyWorkspace.getAllBlocks().find(block => block.type === runnerType);
                for (const name of ['WINDOW', 'TAKE_PROFIT', 'STOP_LOSS', 'MARTINGALE']) expect(restoredRunner.getInputTargetBlock(name)).not.toBeNull();
            } finally { legacyWorkspace.dispose(); }
            const apiBase = isolatedApiBase;
            const previousSymbols = apiBase.active_symbols;
            try {
                apiBase.active_symbols = [{ symbol: 'R_100', display_name: 'Volatility 100 Index' }];
                const marketField = runner.getField('SIGNAL_MARKET');
                expect(marketField.getOptions(false)).toContainEqual(['Volatility 100 Index', 'R_100']);
                marketField.setValue('R_100');
                expect(generator.forBlock[runnerType](runner)).toContain('"R_100"');
                const persisted = Blockly.Xml.blockToDom(runner);
                expect(persisted.querySelector('mutation')?.getAttribute('signal_market')).toBe('R_100');
                apiBase.active_symbols = [];
                const restored = new Blockly.Workspace();
                try {
                    Blockly.Xml.domToBlock(persisted, restored);
                    expect(restored.getAllBlocks().find(block => block.type === runnerType).getFieldValue('SIGNAL_MARKET')).toBe('R_100');
                } finally { restored.dispose(); }
            } finally { apiBase.active_symbols = previousSymbols; }
        }
        if (runnerType === 'anchor_transition_matrix_least_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runAnchorTransitionMatrixLeast(stake, window, take_profit, stop_loss, martingale);\n');
        }
        if (runnerType === 'anchor_transition_matrix_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runAnchorTransitionMatrix(stake, window, take_profit, stop_loss, martingale);\n');
        }
        if (runnerType === 'third_tick_anchor_differs_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runThirdTickAnchorDiffers(stake, take_profit, stop_loss, martingale);\n');
        }
        if (runnerType === 'three_reference_over_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runThreeReferenceOver(stake, recovery_barrier, payout, take_profit, stop_loss, entry_duration, recovery_duration, martingale);\n');
            generator.valueToCode = (_block, name) => name === 'STAKE' ? 'stake' : '';
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runThreeReferenceOver(stake, 3, 63, 0, 0, 3, 3, 1);\n');
            const legacy = Blockly.utils.xml.textToDom('<xml></xml>');
            const oldPurchase = purchase.cloneNode(true);
            ['RECOVERY_BARRIER', 'PAYOUT', 'TAKE_PROFIT', 'STOP_LOSS', 'ENTRY_DURATION', 'RECOVERY_DURATION', 'MARTINGALE'].forEach(name =>
                oldPurchase.querySelector(`block[type="three_reference_over_run"] > value[name="${name}"]`)?.remove());
            legacy.appendChild(oldPurchase);
            const legacyWorkspace = new Blockly.Workspace();
            try {
                Blockly.Xml.domToWorkspace(legacy, legacyWorkspace);
                const oldRunner = legacyWorkspace.getAllBlocks().find(block => block.type === runnerType);
                expect(oldRunner.getInputTargetBlock('STAKE')).not.toBeNull();
                generator.valueToCode = (block, name) => block.getInputTargetBlock(name) ? name.toLowerCase() : '';
                expect(generator.forBlock[runnerType](oldRunner)).toBe('Bot.runThreeReferenceOver(stake, 3, 63, 0, 0, 3, 3, 1);\n');
            } finally {
                legacyWorkspace.dispose();
            }
        }
        if (runnerType === 'last_two_high_under_eight_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runLastTwoHighUnderEight(stake, count, barrier, take_profit, stop_loss, martingale);\n');
            generator.valueToCode = (_block, name) => name === 'STAKE' ? 'stake' : '';
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runLastTwoHighUnderEight(stake, 2, 8, 0, 0, 1);\n');
        }
        if (runnerType === 'virtual_loss_over_run') {
            expect(runner.getInputTargetBlock('THRESHOLD_2_VALUE')?.type).toBe('variables_get');
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe("Bot.runVirtualLossOver(shared_stake, 1, stake_2, 1, 0, 1, 2, threshold_2_value, virtual_duration, actual_duration, max_contracts, 'OVER2', take_profit, stop_loss, max_losses, max_trades, 'LIVE', 1, martingale);\n");
            const legacy = Blockly.utils.xml.textToDom('<xml></xml>');
            const oldPurchase = purchase.cloneNode(true);
            const oldRunnerXml = oldPurchase.querySelector('block[type="virtual_loss_over_run"]');
            oldRunnerXml.querySelector('value[name="THRESHOLD_2_VALUE"]').remove();
            oldRunnerXml.querySelector('value[name="MARTINGALE"]').remove();
            oldRunnerXml.appendChild(Blockly.utils.xml.textToDom('<field name="THRESHOLD_2">2</field>'));
            oldRunnerXml.querySelector('field[name="ENABLE_OVER2"]').textContent = '0';
            for (const [name, value] of [['ENABLE_OVER1', '1'], ['THRESHOLD_1', '2'], ['PRIORITY', 'OVER1']]) {
                const field = Blockly.utils.xml.textToDom(`<field name="${name}">${value}</field>`);
                oldRunnerXml.appendChild(field);
            }
            oldRunnerXml.appendChild(Blockly.utils.xml.textToDom('<value name="STAKE_1"><block type="math_number"><field name="NUM">1</field></block></value>'));
            legacy.appendChild(oldPurchase);
            const legacyWorkspace = new Blockly.Workspace();
            const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
            try {
                Blockly.Xml.domToWorkspace(legacy, legacyWorkspace);
                const oldRunner = legacyWorkspace.getAllBlocks().find(block => block.type === runnerType);
                expect(oldRunner.getFieldValue('THRESHOLD_2')).toBe(2);
                generator.valueToCode = (block, name) => block.getInputTargetBlock(name) ? name.toLowerCase() : '';
                expect(generator.forBlock[runnerType](oldRunner)).toBe("Bot.runVirtualLossOver(shared_stake, 1, stake_2, 1, 0, 0, 2, 2, virtual_duration, actual_duration, max_contracts, 'OVER2', take_profit, stop_loss, max_losses, max_trades, 'LIVE', 1, 1);\n");
            } finally {
                warning.mockRestore();
                legacyWorkspace.dispose();
            }
        }
        workspace.newBlock('trade_definition');
        workspace.newBlock('trade_definition_tradeoptions');
        expect(isAllRequiredBlocksEnabled(workspace)).toBe(true);
    } finally {
        workspace.dispose();
        if (previousBefore) Blockly.Blocks.before_purchase = previousBefore;
        else delete Blockly.Blocks.before_purchase;
        if (previousRunner) Blockly.Blocks[runnerType] = previousRunner;
        else delete Blockly.Blocks[runnerType];
        if (runnerType === 'anchor_transition_matrix_over2_run') {
            if (previousAnchorRunner) Blockly.Blocks.anchor_transition_matrix_run = previousAnchorRunner;
            else delete Blockly.Blocks.anchor_transition_matrix_run;
            if (previousLeastRunner) Blockly.Blocks.anchor_transition_matrix_least_run = previousLeastRunner;
            else delete Blockly.Blocks.anchor_transition_matrix_least_run;
        } else if (['anchor_transition_matrix_run', 'anchor_transition_matrix_least_run'].includes(runnerType)) {
            if (previousOver2Runner) Blockly.Blocks.anchor_transition_matrix_over2_run = previousOver2Runner;
            else delete Blockly.Blocks.anchor_transition_matrix_over2_run;
        }
        if (runnerType === 'anchor_transition_matrix_least_run') {
            if (previousAnchorRunner) Blockly.Blocks.anchor_transition_matrix_run = previousAnchorRunner;
            else delete Blockly.Blocks.anchor_transition_matrix_run;
        }
        if (runnerType === 'anchor_transition_matrix_run') {
            if (previousLeastRunner) Blockly.Blocks.anchor_transition_matrix_least_run = previousLeastRunner;
            else delete Blockly.Blocks.anchor_transition_matrix_least_run;
        }
        if (previousTrade) Blockly.Blocks.trade_definition = previousTrade;
        else delete Blockly.Blocks.trade_definition;
        if (previousOptions) Blockly.Blocks.trade_definition_tradeoptions = previousOptions;
        else delete Blockly.Blocks.trade_definition_tradeoptions;
        window.Blockly = previous;
    }
});
