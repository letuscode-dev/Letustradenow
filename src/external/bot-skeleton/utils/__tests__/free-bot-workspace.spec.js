import { hasAllRequiredBlocks } from '../workspace';

jest.mock('../../constants/config', () => ({
    config: () => ({ mandatoryMainBlocks: ['trade_definition', 'before_purchase', 'purchase'] }),
}));

describe('Free bot workspace', () => {
    const originalBlockly = window.Blockly;
    afterEach(() => { window.Blockly = originalBlockly; });

    it('recognizes the reference bot only inside purchase conditions', () => {
        const blocks = [
            { type: 'trade_definition_tradeoptions' }, { type: 'trade_definition' }, { type: 'before_purchase' },
            { type: 'three_reference_over_run', isDescendantOf: type => type === 'before_purchase' },
        ];
        window.Blockly = { derivWorkspace: { getAllBlocks: () => blocks } };
        expect(hasAllRequiredBlocks()).toBe(true);
        blocks[3].isDescendantOf = () => false;
        expect(hasAllRequiredBlocks()).toBe(false);
    });
});
