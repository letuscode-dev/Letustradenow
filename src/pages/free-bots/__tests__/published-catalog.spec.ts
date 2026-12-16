jest.mock('../bots/odd-even-original.xml', () => {
    const fs = require('fs');
    const path = require('path');
    return fs.readFileSync(path.join(process.cwd(), 'src/pages/free-bots/bots/odd-even-original.xml'), 'utf8');
});
jest.mock('@deriv-com/translations', () => ({
    ...jest.requireActual('@deriv-com/translations'),
    localize: (text: string, values: Record<string, string> = {}) =>
        text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) => values[key] ?? match),
}));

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

// Evaluate the published entry blocks without initiating a purchase.
const entry = (doc: Document, mode: number, digits: number[], count: number) => {
    const purchases: string[] = [];
    let digitReads = 0;
    const value = (block?: Element): number | boolean => {
        if (!block) throw new Error('Missing value block');
        const type = block.getAttribute('type');
        const field = (name: string) => child(block, 'field', name)?.textContent;
        const input = (name: string) => blockIn(child(block, 'value', name));
        if (type === 'odd_even_streak') {
            digitReads += 1;
            const parity = field('PARITY') === 'ODD' ? 1 : 0;
            const requested = Number(value(input('COUNT')));
            return Number.isInteger(requested) && requested > 0 && digits.length >= requested &&
                digits.slice(-requested).every(digit => digit >= 0 && digit <= 9 && digit % 2 === parity);
        }
        if (type === 'variables_get') return field('VAR') === 'Consecutive_digits' ? count : mode;
        if (type === 'odd_even_selected_mode') return value(input('MODE'));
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
        } else if (type === 'purchase' || type === 'odd_even_single_purchase') purchases.push(child(block, 'field', 'PURCHASE_LIST')?.textContent || '');
        else throw new Error(`Unexpected statement block ${type}`);
        run(blockIn(child(block, 'next', '')) || blockIn(Array.from(block.children).find(item => item.tagName === 'next')));
    };
    const before = doc.querySelector('block[type="before_purchase"]')!;
    run(blockIn(child(before, 'statement', 'BEFOREPURCHASE_STACK')));
    return { purchases, digitReads };
};

it('preserves the supplied Odd Even bot and uses actual buy price for loss recovery', () => {
    expect(FREE_BOTS.map(bot => bot.id)).toEqual(['odd-even-bot', 'matching-odd-even-bot']);
    const original = parse(originalXml), published = parse(FREE_BOTS[0].xml);
    const publishedSetup = published.querySelector('block[type="trade_definition"]')!.cloneNode(true) as Element;
    const setting = Array.from(publishedSetup.querySelectorAll('block[type="variables_set"]'))
        .find(block => child(block, 'field', 'VAR')?.textContent === 'Consecutive_digits')!;
    expect(setting.querySelector('field[name="NUM"]')?.textContent).toBe('1');
    setting.parentElement!.remove();
    expect(new XMLSerializer().serializeToString(publishedSetup))
        .toBe(new XMLSerializer().serializeToString(original.querySelector('block[type="trade_definition"]')!));
    const expectedAfter = original.querySelector('block[type="after_purchase"]')!.cloneNode(true) as Element;
    const lossChange = Array.from(expectedAfter.querySelectorAll('block[type="math_change"]'))
        .find(block => child(block, 'field', 'VAR')?.textContent === 'Total_loss')!;
    const delta = child(lossChange, 'value', 'DELTA')!;
    const confirmedPrice = original.createElementNS(expectedAfter.namespaceURI, 'block');
    confirmedPrice.setAttribute('type', 'read_details');
    const detailIndex = original.createElementNS(expectedAfter.namespaceURI, 'field');
    detailIndex.setAttribute('name', 'DETAIL_INDEX'); detailIndex.textContent = '2';
    confirmedPrice.appendChild(detailIndex);
    delta.replaceChild(confirmedPrice, blockIn(delta)!);
    expect(new XMLSerializer().serializeToString(published.querySelector('block[type="after_purchase"]')!))
        .toBe(new XMLSerializer().serializeToString(expectedAfter));
    expect(published.querySelector('field[name="SYMBOL_LIST"]')?.textContent).toBe('JD10');
    expect(published.querySelector('field[name="TRADETYPE_LIST"]')?.textContent).toBe('evenodd');
});

it('uses the actual settled buy price at contract detail index 2', () => {
    const { createDetails } = require('@/external/bot-skeleton/services/tradeEngine/utils/helpers');
    const details = createDetails({ buy_price: 0.39, sell_price: 0, currency: 'USD',
        transaction_ids: { buy: 1 }, entry_tick_time: 1, exit_tick_time: 2 });
    expect(details[1]).toBe(0.39);
    expect(details[3]).toBeCloseTo(-0.39);
});

it.each(['DIGITEVEN', 'DIGITODD'])('constructs a direct one-tick %s buy without a barrier', contractType => {
    const { tradeOptionToBuy } = require('@/external/bot-skeleton/services/tradeEngine/utils/helpers');
    const request = tradeOptionToBuy(contractType, { symbol: 'JD10', currency: 'USD', amount: 0.35,
        duration: 1, duration_unit: 't', basis: 'stake' });
    expect(request).toEqual({ buy: '1', price: 0.35, parameters: { amount: 0.35, basis: 'stake', contract_type: contractType,
        currency: 'USD', duration: 1, duration_unit: 't', underlying_symbol: 'JD10' } });
});

it('trades the selected parity only after the configured number of matching digits', () => {
    const optimized = parse(FREE_BOTS[0].xml);
    for (const mode of [0, 1, 2]) for (const count of [1, 2, 3]) for (const previous of [-1, ...Array.from({ length: 10 }, (_, i) => i)]) {
        for (const digit of [-1, ...Array.from({ length: 10 }, (_, i) => i)]) {
            const after = entry(optimized, mode, [previous, digit], count);
            const valid = mode < 2 && digit >= 0 && digit % 2 === mode &&
                (count === 1 || (count === 2 && previous >= 0 && previous % 2 === mode));
            expect(after.purchases).toEqual(valid ? [mode === 0 ? 'DIGITEVEN' : 'DIGITODD'] : []);
            expect(after.digitReads).toBeLessThanOrEqual(1);
        }
    }
});

it('loads the optimized purchase stack into a Blockly workspace', () => {
    const Blockly = require('blockly');
    require('blockly/blocks');
    const previous = { before: Blockly.Blocks.before_purchase, purchase: Blockly.Blocks.odd_even_single_purchase, streak: Blockly.Blocks.odd_even_streak, mode: Blockly.Blocks.odd_even_selected_mode };
    Blockly.Blocks.before_purchase = { init() { this.appendStatementInput('BEFOREPURCHASE_STACK'); } };
    Blockly.Blocks.odd_even_single_purchase = { init() { this.appendDummyInput().appendField(new Blockly.FieldDropdown([['Even', 'DIGITEVEN'], ['Odd', 'DIGITODD']]), 'PURCHASE_LIST'); this.setPreviousStatement(true); } };
    Blockly.Blocks.odd_even_streak = { init() { this.appendValueInput('COUNT'); this.appendDummyInput().appendField(new Blockly.FieldDropdown([['Even', 'EVEN'], ['Odd', 'ODD']]), 'PARITY'); this.setOutput(true, 'Boolean'); } };
    Blockly.Blocks.odd_even_selected_mode = { init() { this.appendValueInput('MODE').setCheck('Number'); this.setOutput(true, 'Number'); } };
    const workspace = new Blockly.Workspace();
    try {
        const full = Blockly.utils.xml.textToDom(FREE_BOTS[0].xml);
        const subset = Blockly.utils.xml.textToDom('<xml></xml>');
        subset.appendChild(full.querySelector('variables').cloneNode(true));
        subset.appendChild(full.querySelector('block[type="before_purchase"]').cloneNode(true));
        Blockly.Xml.domToWorkspace(subset, workspace);
        const blocks = workspace.getAllBlocks(false);
        expect(blocks.filter(block => block.type === 'odd_even_single_purchase').map(block => block.getFieldValue('PURCHASE_LIST')).sort())
            .toEqual(['DIGITEVEN', 'DIGITODD']);
        expect(blocks.filter(block => block.type === 'odd_even_streak')).toHaveLength(2);
    } finally {
        workspace.dispose();
        for (const [name, block] of [['before_purchase', previous.before], ['odd_even_single_purchase', previous.purchase], ['odd_even_streak', previous.streak], ['odd_even_selected_mode', previous.mode]] as const) {
            if (block) Blockly.Blocks[name] = block;
            else delete Blockly.Blocks[name];
        }
    }
});

it('generates matching parity purchases using the application Blockly blocks', async () => {
    const Blockly = require('blockly');
    require('blockly/blocks');
    const generator = require('blockly/javascript').javascriptGenerator;
    const names = ['before_purchase', 'purchase', 'last_digit', 'odd_even_fast_digit', 'odd_even_streak', 'odd_even_transition', 'odd_even_selected_mode', 'odd_even_single_purchase', 'controls_if', 'logic_compare', 'math_number_property', 'math_number', 'variables_get', 'math_change', 'read_details'];
    const savedBlocks = Object.fromEntries(names.map(name => [name, Blockly.Blocks[name]]));
    const savedGenerators = Object.fromEntries(names.map(name => [name, generator.forBlock[name]]));
    const previous = window.Blockly;
    const savedInitSvg = Blockly.Block.prototype.initSvg, savedQueueRender = Blockly.Block.prototype.queueRender;
    Blockly.Block.prototype.initSvg = () => {};
    Blockly.Block.prototype.queueRender = () => {};
    const workspace = new Blockly.Workspace();
    const colour = { colour: 100, colourSecondary: 100, colourTertiary: 100 };
    const variableDB = { getName: (name?: string) => name === 'odd_even_streak_length' ? 'count' : 'mode' };
    window.Blockly = { ...Blockly, Blocks: Blockly.Blocks, derivWorkspace: workspace,
        Colours: { Base: colour, Special1: colour, Special4: colour }, Categories: {},
        JavaScript: { javascriptGenerator: generator, variableDB_: variableDB } };
    try {
        jest.isolateModules(() => {
            require('@/external/bot-skeleton/scratch/blocks/Logic/controls_if');
            require('@/external/bot-skeleton/scratch/blocks/Logic/logic_compare');
            require('@/external/bot-skeleton/scratch/blocks/Math/math_number_property');
            require('@/external/bot-skeleton/scratch/blocks/Math/math_number');
            require('@/external/bot-skeleton/scratch/blocks/Math/math_change');
            require('@/external/bot-skeleton/scratch/blocks/Advanced/Variable/variables_get');
            require('@/external/bot-skeleton/scratch/blocks/Binary/Tick Analysis/last_digit');
            require('@/external/bot-skeleton/scratch/blocks/Binary/Tick Analysis/odd_even_fast_digit');
            require('@/external/bot-skeleton/scratch/blocks/Binary/Before Purchase/purchase');
            require('@/external/bot-skeleton/scratch/blocks/Binary/Before Purchase/odd_even_single_purchase');
            require('@/external/bot-skeleton/scratch/blocks/Binary/After Purchase/read_details');
        });
        Blockly.Blocks.before_purchase = { init() { this.appendStatementInput('BEFOREPURCHASE_STACK').setCheck('Purchase'); } };
        Blockly.Blocks.odd_even_single_purchase = { init() { this.appendDummyInput().appendField(new Blockly.FieldDropdown([['Even', 'DIGITEVEN'], ['Odd', 'DIGITODD']]), 'PURCHASE_LIST'); this.setPreviousStatement(true); } };
        const full = Blockly.utils.xml.textToDom(FREE_BOTS[0].xml), subset = Blockly.utils.xml.textToDom('<xml></xml>');
        subset.appendChild(full.querySelector('variables').cloneNode(true));
        subset.appendChild(full.querySelector('block[type="before_purchase"]').cloneNode(true));
        Blockly.Xml.domToWorkspace(subset, workspace);
        const before = workspace.getAllBlocks(false).find(block => block.type === 'before_purchase');
        const { isPurchaseSubstituteBlock, isInPurchaseConditions } = require('@/external/bot-skeleton/utils/purchase-blocks');
        const purchaseBlocks = workspace.getAllBlocks(false).filter(block => block.type === 'odd_even_single_purchase');
        expect(purchaseBlocks).toHaveLength(2);
        expect(purchaseBlocks.every(block => isPurchaseSubstituteBlock(block) && isInPurchaseConditions(block))).toBe(true);
        generator.init(workspace);
        const code = generator.statementToCode(before, 'BEFOREPURCHASE_STACK');
        const execute = new Function('mode', 'count', 'Bot', code);
        for (const mode of [0, 1, 2]) for (const count of [1, 2, 3]) for (const previous of [-1, ...Array.from({ length: 10 }, (_, i) => i)]) {
            for (const digit of [-1, ...Array.from({ length: 10 }, (_, i) => i)]) {
                const buy = jest.fn(), matchesOddEvenStreak = jest.fn((parity, n) =>
                    n > 0 && n <= 2 && digit >= 0 && digit % 2 === parity &&
                    (n === 1 || (previous >= 0 && previous % 2 === parity)));
                execute(mode, count, { purchase: buy, matchesOddEvenStreak, resolveOddEvenSelection: selected => selected });
                const expected = mode < 2 && count <= 2 && digit >= 0 && digit % 2 === mode &&
                    (count === 1 || (previous >= 0 && previous % 2 === mode));
                if (expected) expect(buy).toHaveBeenCalledWith(mode === 0 ? 'DIGITEVEN' : 'DIGITODD', true);
                else expect(buy).not.toHaveBeenCalled();
                expect(matchesOddEvenStreak.mock.calls.length).toBeLessThanOrEqual(1);
            }
        }
        for (const side of [0, 1]) {
            const buy = jest.fn();
            execute(1 - side, 1, { purchase: buy, resolveOddEvenSelection: () => side,
                matchesOddEvenStreak: parity => parity === side });
            expect(buy).toHaveBeenCalledWith(side === 0 ? 'DIGITEVEN' : 'DIGITODD', true);
        }
        const Interpreter = require('@deriv/js-interpreter').default || require('@deriv/js-interpreter');
        const purchases: string[] = [];
        await new Promise<void>((resolve, reject) => {
            const advance = () => {
                try { if (!interpreter.run()) resolve(); } catch (error) { reject(error); }
            };
            const interpreter: { run: () => boolean } = new Interpreter(`var mode = 1, count = 2; ${code}`, (instance, scope) => {
                const bot = instance.nativeToPseudo({});
                instance.setProperty(bot, 'resolveOddEvenSelection', instance.createNativeFunction(selected => selected));
                instance.setProperty(bot, 'matchesOddEvenStreak', instance.createNativeFunction((parity, n) => parity === 1 && n === 2));
                instance.setProperty(bot, 'purchase', instance.createAsyncFunction((type, singleAttempt, callback) => {
                    expect(singleAttempt).toBe(true);
                    purchases.push(type);
                    setTimeout(() => { callback(); advance(); }, 0);
                }));
                instance.setProperty(scope, 'Bot', bot);
            });
            advance();
        });
        expect(purchases).toEqual(['DIGITODD']);
        // The settlement's confirmed buy price, not the unrounded calculated
        // stake, must be added to the accumulated recovery loss.
        Blockly.Blocks.read_details = { init() { this.appendDummyInput().appendField(new Blockly.FieldDropdown([['Buy price', '2']]), 'DETAIL_INDEX'); this.setOutput(true); } };
        const lossXml = Blockly.utils.xml.textToDom('<xml></xml>');
        const lossChange = Array.from(full.querySelectorAll('block[type="math_change"]'))
            .find((block: Element) => child(block, 'field', 'VAR')?.textContent === 'Total_loss') as Element;
        lossXml.appendChild(lossChange.cloneNode(true));
        Blockly.Xml.domToWorkspace(lossXml, workspace);
        variableDB.getName = () => 'loss';
        const lossBlock = workspace.getAllBlocks(false).find(block => block.type === 'math_change');
        const recoveryCode = generator.blockToCode(lossBlock);
        const updateLoss = new Function('loss', 'Bot', `${recoveryCode}\nreturn loss;`);
        const readDetails = jest.fn(() => 0.39);
        expect(updateLoss(0.35, { readDetails })).toBeCloseTo(0.74);
        expect(readDetails).toHaveBeenCalledWith(2);
    } finally {
        workspace.dispose();
        names.forEach(name => {
            if (savedBlocks[name]) Blockly.Blocks[name] = savedBlocks[name]; else delete Blockly.Blocks[name];
            if (savedGenerators[name]) generator.forBlock[name] = savedGenerators[name]; else delete generator.forBlock[name];
        });
        if (savedInitSvg) Blockly.Block.prototype.initSvg = savedInitSvg; else delete Blockly.Block.prototype.initSvg;
        if (savedQueueRender) Blockly.Block.prototype.queueRender = savedQueueRender; else delete Blockly.Block.prototype.queueRender;
        window.Blockly = previous;
    }
}, 120000);

it('rejects a source without purchase conditions', () => {
    expect(() => optimizeOddEvenXml('<xml></xml>')).toThrow('purchase stack is missing');
});

it('rejects a changed source if the recovery stake block cannot be identified', () => {
    const changed = originalXml.replace('tA7bVw0]S%06tK09!8HX', 'unknown-loss-stake');
    expect(() => optimizeOddEvenXml(changed)).toThrow('loss accounting block is missing');
});
