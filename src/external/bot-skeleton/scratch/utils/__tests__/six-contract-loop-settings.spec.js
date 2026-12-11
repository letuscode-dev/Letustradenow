import { SIX_CONTRACT_LOOP_XML } from '../../../../../pages/free-bots/bots/six-contract-loop';
import { migrateSixContractLoopSettings } from '../six-contract-loop-migration';

const legacyXml = parity => `<xml xmlns="https://developers.google.com/blockly/xml">
    <variables><variable id="stake">Stake</variable></variables>
    <block type="trade_definition"><statement name="INITIALIZATION"><block type="variables_set" id="old-setting">
      <field name="VAR" id="stake">Stake</field><value name="VALUE"><block type="math_number"><field name="NUM">1</field></block></value>
    </block></statement></block>
    <block type="before_purchase"><statement name="BEFOREPURCHASE_STACK"><block type="six_contract_loop_run">
      ${parity ? `<field name="RECOVERY_PARITY">${parity}</field>` : ''}
    </block></statement></block></xml>`;

it.each([['ODD', 'ODD'], ['EVEN', 'EVEN'], [null, 'EVEN']])('moves saved %p recovery into Run once', (previous, expected) => {
    const xml = new DOMParser().parseFromString(legacyXml(previous), 'text/xml').documentElement;
    migrateSixContractLoopSettings(xml);
    expect(xml.querySelector('statement[name="INITIALIZATION"] block[type="six_contract_loop_recovery_parity"] field[name="PARITY"]')?.textContent).toBe(expected);
    expect(xml.querySelector('statement[name="INITIALIZATION"] block[type="variables_set"] > next > block')?.getAttribute('id')).toBe('old-setting');
    expect(xml.querySelector('block[type="six_contract_loop_run"] value[name="RECOVERY_CHOICE"] field')?.getAttribute('id')).toBe('six_loop_recovery');
    expect(xml.querySelectorAll('variable[id="six_loop_recovery"]')).toHaveLength(1);
    migrateSixContractLoopSettings(xml);
    expect(xml.querySelectorAll('variable[id="six_loop_recovery"]')).toHaveLength(1);
    expect(xml.querySelectorAll('block[type="six_contract_loop_recovery_parity"]')).toHaveLength(1);
});

it('avoids replacing existing variables when migrating a saved bot', () => {
    const xml = new DOMParser().parseFromString(legacyXml('ODD'), 'text/xml').documentElement;
    const variable = xml.ownerDocument.createElementNS(xml.namespaceURI, 'variable');
    variable.setAttribute('id', 'six_loop_recovery');
    variable.textContent = 'Recovery contract (Even/Odd)';
    xml.querySelector('variables').appendChild(variable);
    migrateSixContractLoopSettings(xml);
    expect(xml.querySelector('block[type="six_contract_loop_run"] value[name="RECOVERY_CHOICE"] field')?.getAttribute('id')).toBe('six_loop_recovery_2');
    expect(xml.querySelector('variable[id="six_loop_recovery"]')?.textContent).toBe('Recovery contract (Even/Odd)');
    expect(xml.querySelector('variable[id="six_loop_recovery_2"]')?.textContent).toBe('Recovery contract (Even/Odd) 2');
});

it('adds the Run once selector even if a saved bot has no initialization blocks or variables', () => {
    const xml = new DOMParser().parseFromString(legacyXml('ODD'), 'text/xml').documentElement;
    xml.querySelector('variables').remove();
    xml.querySelector('statement[name="INITIALIZATION"]').remove();
    migrateSixContractLoopSettings(xml);
    expect(xml.querySelector('statement[name="INITIALIZATION"] block[type="six_contract_loop_recovery_parity"] field[name="PARITY"]')?.textContent).toBe('ODD');
    expect(xml.querySelector('variable[id="six_loop_recovery"]')?.textContent).toBe('Recovery contract (Even/Odd)');
    expect(xml.querySelector('block[type="six_contract_loop_run"] value[name="RECOVERY_CHOICE"] field')?.getAttribute('id')).toBe('six_loop_recovery');
});

it('does not modify a bot that already has the Run once selector', () => {
    const xml = new DOMParser().parseFromString(SIX_CONTRACT_LOOP_XML, 'text/xml').documentElement;
    const before = new XMLSerializer().serializeToString(xml);
    migrateSixContractLoopSettings(xml);
    expect(new XMLSerializer().serializeToString(xml)).toBe(before);
});

it.each([['EVEN', false], ['ODD', false], ['EVEN', true], ['ODD', true]])(
    'generates %s from the Run once dropdown into the bot runner (saved legacy: %s)', (parity, legacy) => {
    const Blockly = require('blockly');
    const { javascriptGenerator } = require('blockly/javascript');
    const previous = window.Blockly;
    const oldRunner = Blockly.Blocks.six_contract_loop_run;
    const oldChoice = Blockly.Blocks.six_contract_loop_recovery_parity;
    const previousRunnerGenerator = javascriptGenerator.forBlock.six_contract_loop_run;
    const previousChoiceGenerator = javascriptGenerator.forBlock.six_contract_loop_recovery_parity;
    window.Blockly = { ...Blockly, Blocks: Blockly.Blocks, JavaScript: { javascriptGenerator },
        Colours: { Special1: { colour: 100, colourSecondary: 100, colourTertiary: 100 } },
        Categories: { Before_Purchase: 'before_purchase' } };
    const workspace = new Blockly.Workspace();
    try {
        jest.isolateModules(() => require('../../blocks/Binary/Tick Analysis/six_contract_loop'));
        const template = Blockly.utils.xml.textToDom(SIX_CONTRACT_LOOP_XML);
        if (legacy) {
            const initial = template.querySelector('statement[name="INITIALIZATION"]');
            const setting = initial.querySelector('block[type="variables_set"]');
            const oldChain = setting.querySelector('next > block');
            initial.appendChild(oldChain);
            setting.remove();
            template.querySelector('variable[id="six_loop_recovery"]').remove();
            const oldRunner = template.querySelector('block[type="six_contract_loop_run"]');
            oldRunner.querySelector('value[name="RECOVERY_CHOICE"]').remove();
            const oldField = Blockly.utils.xml.textToDom(`<field name="RECOVERY_PARITY">${parity}</field>`);
            oldRunner.appendChild(oldField);
            migrateSixContractLoopSettings(template);
        }
        const xml = Blockly.utils.xml.textToDom('<xml></xml>');
        xml.appendChild(template.querySelector('variables').cloneNode(true));
        xml.appendChild(template.querySelector('statement[name="INITIALIZATION"] > block').cloneNode(true));
        xml.appendChild(template.querySelector('block[type="six_contract_loop_run"]').cloneNode(true));
        Blockly.Xml.domToWorkspace(xml, workspace);
        const blocks = workspace.getAllBlocks();
        const dropdown = blocks.find(block => block.type === 'six_contract_loop_recovery_parity');
        if (legacy) expect(dropdown.getFieldValue('PARITY')).toBe(parity);
        dropdown.setFieldValue(parity, 'PARITY');
        const runner = blocks.find(block => block.type === 'six_contract_loop_run');
        const initializer = workspace.getTopBlocks(false).find(block => block.type === 'variables_set');
        javascriptGenerator.init(workspace);
        const code = javascriptGenerator.finish(javascriptGenerator.blockToCode(initializer) + javascriptGenerator.blockToCode(runner));
        const runSixContractLoop = jest.fn();
        new Function('Bot', code)({ runSixContractLoop });
        expect(runSixContractLoop).toHaveBeenCalledWith(1, 2, 0, 0, 2, parity);
    } finally {
        workspace.dispose();
        if (oldRunner) Blockly.Blocks.six_contract_loop_run = oldRunner; else delete Blockly.Blocks.six_contract_loop_run;
        if (oldChoice) Blockly.Blocks.six_contract_loop_recovery_parity = oldChoice; else delete Blockly.Blocks.six_contract_loop_recovery_parity;
        if (previousRunnerGenerator) javascriptGenerator.forBlock.six_contract_loop_run = previousRunnerGenerator; else delete javascriptGenerator.forBlock.six_contract_loop_run;
        if (previousChoiceGenerator) javascriptGenerator.forBlock.six_contract_loop_recovery_parity = previousChoiceGenerator; else delete javascriptGenerator.forBlock.six_contract_loop_recovery_parity;
        window.Blockly = previous;
    }
    }
);
