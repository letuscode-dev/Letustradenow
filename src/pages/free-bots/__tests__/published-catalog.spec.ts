jest.mock('../bots/odd-even-original.xml', () => {
    const fs = require('fs');
    const path = require('path');
    return fs.readFileSync(path.join(process.cwd(), 'src/pages/free-bots/bots/odd-even-original.xml'), 'utf8');
});

import { optimizeOddEvenXml } from '../bots/odd-even';
import originalXml from '../bots/odd-even-original.xml';
import { FREE_BOTS } from '../catalog';

const parse = (xml: string) => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    return doc;
};
const child = (node: Element, tag: string, name: string) =>
    Array.from(node.children).find(item => item.tagName === tag && item.getAttribute('name') === name);
const blockIn = (node?: Element) => node && Array.from(node.children).find(item => item.tagName === 'block');

// Evaluate the entry blocks directly from the original and optimized XML.
const entry = (doc: Document, mode: number, digit: number) => {
    const purchases: string[] = [];
    let digitReads = 0;
    const value = (block?: Element): number | boolean => {
        if (!block) throw new Error('Missing value block');
        const type = block.getAttribute('type');
        const field = (name: string) => child(block, 'field', name)?.textContent;
        const input = (name: string) => blockIn(child(block, 'value', name));
        if (type === 'last_digit') { digitReads += 1; return digit; }
        if (type === 'variables_get') return mode;
        if (type === 'math_number') return Number(field('NUM'));
        if (type === 'logic_compare') return value(input('A')) === value(input('B'));
        if (type === 'math_number_property') return Number(value(input('NUMBER_TO_CHECK'))) % 2 === (field('PROPERTY') === 'ODD' ? 1 : 0);
        throw new Error(`Unexpected value block ${type}`);
    };
    const run = (block?: Element) => {
        if (!block) return;
        const type = block.getAttribute('type');
        if (type === 'controls_if') {
            for (const suffix of ['0', '1']) {
                const condition = blockIn(child(block, 'value', `IF${suffix}`));
                if (condition && value(condition)) { run(blockIn(child(block, 'statement', `DO${suffix}`))); break; }
            }
        } else if (type === 'purchase') purchases.push(child(block, 'field', 'PURCHASE_LIST')?.textContent || '');
        else throw new Error(`Unexpected statement block ${type}`);
        run(blockIn(child(block, 'next', '')) || blockIn(Array.from(block.children).find(item => item.tagName === 'next')));
    };
    const before = doc.querySelector('block[type="before_purchase"]')!;
    run(blockIn(child(before, 'statement', 'BEFOREPURCHASE_STACK')));
    return { purchases, digitReads };
};

it('publishes only the supplied Odd Even bot, preserving trade and settlement stacks', () => {
    expect(FREE_BOTS.map(bot => bot.id)).toEqual(['odd-even-bot']);
    const original = parse(originalXml), published = parse(FREE_BOTS[0].xml);
    expect(new XMLSerializer().serializeToString(published.querySelector('block[type="trade_definition"]')!))
        .toBe(new XMLSerializer().serializeToString(original.querySelector('block[type="trade_definition"]')!));
    expect(new XMLSerializer().serializeToString(published.querySelector('block[type="after_purchase"]')!))
        .toBe(new XMLSerializer().serializeToString(original.querySelector('block[type="after_purchase"]')!));
    expect(published.querySelector('field[name="SYMBOL_LIST"]')?.textContent).toBe('JD10');
    expect(published.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('evenodd');
});

it('preserves the original signals for every digit and mode with at most one digit read', () => {
    const original = parse(originalXml), optimized = parse(FREE_BOTS[0].xml);
    for (const mode of [0, 1, 2]) for (const digit of [-1, ...Array.from({ length: 10 }, (_, i) => i)]) {
        const before = entry(original, mode, digit), after = entry(optimized, mode, digit);
        expect(after.purchases).toEqual(before.purchases);
        expect(before.digitReads).toBe(mode === 0 || mode === 1 ? 5 : 0);
        expect(after.digitReads).toBeLessThanOrEqual(1);
    }
});

it('loads the optimized purchase stack into a Blockly workspace', () => {
    const Blockly = require('blockly');
    require('blockly/blocks');
    const previous = { before: Blockly.Blocks.before_purchase, purchase: Blockly.Blocks.purchase, digit: Blockly.Blocks.last_digit };
    Blockly.Blocks.before_purchase = { init() { this.appendStatementInput('BEFOREPURCHASE_STACK'); } };
    Blockly.Blocks.purchase = { init() { this.appendDummyInput().appendField(new Blockly.FieldDropdown([['Even', 'DIGITEVEN'], ['Odd', 'DIGITODD']]), 'PURCHASE_LIST'); this.setPreviousStatement(true); } };
    Blockly.Blocks.last_digit = { init() { this.setOutput(true, 'Number'); } };
    const workspace = new Blockly.Workspace();
    try {
        const full = Blockly.utils.xml.textToDom(FREE_BOTS[0].xml);
        const subset = Blockly.utils.xml.textToDom('<xml></xml>');
        subset.appendChild(full.querySelector('variables').cloneNode(true));
        subset.appendChild(full.querySelector('block[type="before_purchase"]').cloneNode(true));
        Blockly.Xml.domToWorkspace(subset, workspace);
        const blocks = workspace.getAllBlocks(false);
        expect(blocks.filter(block => block.type === 'purchase').map(block => block.getFieldValue('PURCHASE_LIST')).sort())
            .toEqual(['DIGITEVEN', 'DIGITODD']);
        expect(blocks.filter(block => block.type === 'last_digit')).toHaveLength(2);
        expect(blocks.filter(block => block.type === 'math_number_property')).toHaveLength(2);
    } finally {
        workspace.dispose();
        for (const [name, block] of [['before_purchase', previous.before], ['purchase', previous.purchase], ['last_digit', previous.digit]] as const) {
            if (block) Blockly.Blocks[name] = block;
            else delete Blockly.Blocks[name];
        }
    }
});

it('rejects a source without purchase conditions', () => {
    expect(() => optimizeOddEvenXml('<xml></xml>')).toThrow('purchase stack is missing');
});
