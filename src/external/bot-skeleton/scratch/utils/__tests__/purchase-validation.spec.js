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
const makePurchase = extra => makeBlock('swift_odd_over_under_run', {
    isDescendantOf: type => type === 'before_purchase', ...extra,
});

describe('Swift bot purchase validation', () => {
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
    it('allows an enabled Swift runner when another purchase alternative is disabled', () => {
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
});

it('accepts the new runner as a purchase block only inside purchase conditions', () => {
    const previous = window.Blockly;
    try {
        const runner = makeBlock('random_differs_parity_run', { isDescendantOf: type => type === 'before_purchase' });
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
    ['Swift', 'swift_odd_over_under_run'],
    ['Random Differs Parity Recovery', 'random_differs_parity_run'],
    ['Even/Odd Recovery', 'even_odd_recovery_run'],
    ['Digit Recurrence Countdown', 'digit_recurrence_countdown_run'],
    ['Anchor Pair Hybrid', 'anchor_pair_hybrid_run'],
    ['Boundary Bounce', 'boundary_bounce_run'],
    ['Third Tick Anchor Differs', 'third_tick_anchor_differs_run'],
    ['Three Reference Over', 'three_reference_over_run'],
    ['Two High Digits Under 8', 'last_two_high_under_eight_run'],
    ['Over Probability Recovery', 'over_probability_recovery_run'],
])('loads the %s purchase stack in Blockly and passes required-block validation', (_label, runnerType) => {
    const Blockly = require('blockly');
    const templateXml = runnerType === 'swift_odd_over_under_run'
        ? require('../../../../../pages/free-bots/bots/swift-odd-over-under').SWIFT_ODD_OVER_UNDER_XML
        : runnerType === 'random_differs_parity_run'
            ? require('../../../../../pages/free-bots/bots/random-differs-parity').RANDOM_DIFFERS_PARITY_XML
            : runnerType === 'even_odd_recovery_run'
                ? require('../../../../../pages/free-bots/bots/even-odd-recovery').EVEN_ODD_RECOVERY_XML
                : runnerType === 'digit_recurrence_countdown_run'
                    ? require('../../../../../pages/free-bots/bots/digit-recurrence-countdown').DIGIT_RECURRENCE_COUNTDOWN_XML
                    : runnerType === 'anchor_pair_hybrid_run'
                        ? require('../../../../../pages/free-bots/bots/anchor-pair-hybrid').ANCHOR_PAIR_HYBRID_XML
                        : runnerType === 'boundary_bounce_run'
                            ? require('../../../../../pages/free-bots/bots/boundary-bounce').BOUNDARY_BOUNCE_XML
                            : runnerType === 'third_tick_anchor_differs_run'
                                ? require('../../../../../pages/free-bots/bots/third-tick-anchor-differs').THIRD_TICK_ANCHOR_DIFFERS_XML
                                : runnerType === 'three_reference_over_run'
                                    ? require('../../../../../pages/free-bots/bots/three-reference-over').THREE_REFERENCE_OVER_XML
                                : runnerType === 'last_two_high_under_eight_run'
                                    ? require('../../../../../pages/free-bots/bots/two-high-digits-under-eight').TWO_HIGH_DIGITS_UNDER_EIGHT_XML
                                    : require('../../../../../pages/free-bots/bots/over-probability-recovery').OVER_PROBABILITY_RECOVERY_XML;
    const previous = window.Blockly;
    const previousBefore = Blockly.Blocks.before_purchase;
    const previousRunner = Blockly.Blocks[runnerType];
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
    try {
        jest.isolateModules(() => {
            if (runnerType === 'swift_odd_over_under_run') require('../../blocks/Binary/Tick Analysis/swift_odd_over_under');
            else if (runnerType === 'random_differs_parity_run') require('../../blocks/Binary/Tick Analysis/random_differs_parity');
            else if (runnerType === 'even_odd_recovery_run') require('../../blocks/Binary/Tick Analysis/even_odd_recovery');
            else if (runnerType === 'digit_recurrence_countdown_run') require('../../blocks/Binary/Tick Analysis/digit_recurrence_countdown');
            else if (runnerType === 'anchor_pair_hybrid_run') require('../../blocks/Binary/Tick Analysis/anchor_pair_hybrid');
            else if (runnerType === 'boundary_bounce_run') require('../../blocks/Binary/Tick Analysis/boundary_bounce');
            else if (runnerType === 'third_tick_anchor_differs_run') require('../../blocks/Binary/Tick Analysis/third_tick_anchor_differs');
            else if (runnerType === 'three_reference_over_run') require('../../blocks/Binary/Tick Analysis/three_reference_over');
            else if (runnerType === 'last_two_high_under_eight_run') require('../../blocks/Binary/Tick Analysis/last_two_high_under_eight');
            else require('../../blocks/Binary/Tick Analysis/over_probability_recovery');
        });
        const template = Blockly.utils.xml.textToDom(templateXml);
        const purchase = template.querySelector('block[type="before_purchase"]');
        const xml = Blockly.utils.xml.textToDom('<xml></xml>');
        xml.appendChild(purchase.cloneNode(true));
        Blockly.Xml.domToWorkspace(xml, workspace);
        const runner = workspace.getAllBlocks().find(block => block.type === runnerType);
        expect(runner.getParent()?.type).toBe('before_purchase');
        if (runnerType === 'even_odd_recovery_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runEvenOddRecovery(stake, payout, losses, target);\n');
        }
        if (runnerType === 'digit_recurrence_countdown_run') {
            generator.valueToCode = (_block, name) => name === 'STAKE' ? 'stake' : '';
            expect(generator.forBlock[runnerType](runner)).toBe("Bot.runDigitRecurrenceCountdown(stake, 1, 63, 'OVER', 3, 'BELOW', 5, 2, 1, 0, 0, 0, 0);\n");
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runDigitRecurrenceCountdown(stake, enabled, payout, side, prediction, condition_side, condition_digit, condition_count, duration, max_stake, max_losses, stop_loss, take_profit);\n');
        }
        if (runnerType === 'anchor_pair_hybrid_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runAnchorPairHybrid(stake);\n');
            // Previously saved workspaces can still contain the removed input.
            const legacy = Blockly.utils.xml.textToDom('<xml></xml>');
            const oldPurchase = purchase.cloneNode(true);
            const oldAnchor = Blockly.utils.xml.textToDom('<value name="ANCHOR"><block type="math_number"><field name="NUM">4</field></block></value>');
            oldPurchase.querySelector('block[type="anchor_pair_hybrid_run"]').appendChild(oldAnchor);
            legacy.appendChild(oldPurchase);
            const legacyWorkspace = new Blockly.Workspace();
            const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
            try {
                Blockly.Xml.domToWorkspace(legacy, legacyWorkspace);
                const oldRunner = legacyWorkspace.getAllBlocks().find(block => block.type === runnerType);
                expect(oldRunner.getInputTargetBlock('STAKE')).not.toBeNull();
                expect(generator.forBlock[runnerType](oldRunner)).toBe('Bot.runAnchorPairHybrid(stake);\n');
            } finally {
                warning.mockRestore();
                legacyWorkspace.dispose();
            }
        }
        if (runnerType === 'boundary_bounce_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runBoundaryBounce(stake);\n');
        }
        if (runnerType === 'third_tick_anchor_differs_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runThirdTickAnchorDiffers(stake);\n');
        }
        if (runnerType === 'three_reference_over_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runThreeReferenceOver(stake, recovery_barrier, payout, take_profit, stop_loss);\n');
            generator.valueToCode = (_block, name) => name === 'STAKE' ? 'stake' : '';
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runThreeReferenceOver(stake, 3, 63, 0, 0);\n');
            const legacy = Blockly.utils.xml.textToDom('<xml></xml>');
            const oldPurchase = purchase.cloneNode(true);
            ['RECOVERY_BARRIER', 'PAYOUT', 'TAKE_PROFIT', 'STOP_LOSS'].forEach(name =>
                oldPurchase.querySelector(`block[type="three_reference_over_run"] > value[name="${name}"]`)?.remove());
            legacy.appendChild(oldPurchase);
            const legacyWorkspace = new Blockly.Workspace();
            try {
                Blockly.Xml.domToWorkspace(legacy, legacyWorkspace);
                const oldRunner = legacyWorkspace.getAllBlocks().find(block => block.type === runnerType);
                expect(oldRunner.getInputTargetBlock('STAKE')).not.toBeNull();
                generator.valueToCode = (block, name) => block.getInputTargetBlock(name) ? name.toLowerCase() : '';
                expect(generator.forBlock[runnerType](oldRunner)).toBe('Bot.runThreeReferenceOver(stake, 3, 63, 0, 0);\n');
            } finally {
                legacyWorkspace.dispose();
            }
        }
        if (runnerType === 'last_two_high_under_eight_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runLastTwoHighUnderEight(stake, count, barrier);\n');
            generator.valueToCode = (_block, name) => name === 'STAKE' ? 'stake' : '';
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runLastTwoHighUnderEight(stake, 2, 8);\n');
        }
        if (runnerType === 'over_probability_recovery_run') {
            generator.valueToCode = (_block, name) => name.toLowerCase();
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runOverProbabilityRecovery(stake, window, entry_threshold, recovery_threshold, payout, stop_loss, take_profit, duration, entry_barrier, recovery_barrier);\n');
            generator.valueToCode = (_block, name) => name === 'STAKE' ? 'stake' : '';
            expect(generator.forBlock[runnerType](runner)).toBe('Bot.runOverProbabilityRecovery(stake, 10, 70, 70, 40, 0, 0, 1, 2, 2);\n');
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
        if (previousTrade) Blockly.Blocks.trade_definition = previousTrade;
        else delete Blockly.Blocks.trade_definition;
        if (previousOptions) Blockly.Blocks.trade_definition_tradeoptions = previousOptions;
        else delete Blockly.Blocks.trade_definition_tradeoptions;
        window.Blockly = previous;
    }
});
