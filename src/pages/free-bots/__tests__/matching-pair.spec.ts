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
jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { FREE_BOTS } from '../catalog';

it('keeps the original trading and recovery blocks and removes manual side selection', () => {
    const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
    const original = parse(FREE_BOTS[0].xml), matching = parse(FREE_BOTS[1].xml);
    expect(matching.querySelector('parsererror')).toBeNull();
    const serialize = (node: Element | null) => new XMLSerializer().serializeToString(node!);
    const expectedOptions = original.querySelector('statement[name="TRADE_OPTIONS"]')!.cloneNode(true) as Element;
    expectedOptions.querySelector('field[name="TRADETYPE_LIST"]')!.textContent = 'overunder';
    expect(serialize(matching.querySelector('statement[name="TRADE_OPTIONS"]'))).toBe(serialize(expectedOptions));
    const matchingAfter = matching.querySelector('block[type="after_purchase"]')!.cloneNode(true) as Element;
    const guard = matchingAfter.querySelector('block[type="matching_over_under_continue"]')!;
    guard.parentElement!.replaceChild(original.querySelector('block[type="trade_again"]')!.cloneNode(true), guard);
    expect(serialize(matchingAfter)).toBe(serialize(original.querySelector('block[type="after_purchase"]')));
    const originalInit = original.querySelector('statement[name="INITIALIZATION"]')!.cloneNode(true) as Element;
    const matchingInit = matching.querySelector('statement[name="INITIALIZATION"]')!.cloneNode(true) as Element;
    originalInit.querySelector('block[id="xZ-iiWNwmtD[BLAGOBV,"]')!.parentElement!.remove();
    const marketSetting = Array.from(matchingInit.querySelectorAll('block[type="variables_set"]'))
        .find(block => block.querySelector('field[name="VAR"]')?.textContent === 'Volatility markets (ALL, CURRENT or symbols)')!;
    marketSetting.parentElement!.remove();
    expect(serialize(matchingInit)).toBe(serialize(originalInit));
    expect(matching.querySelector('field[name="TYPE_LIST"]')?.textContent).toBe('both');
    expect(matching.querySelector('value[name="PREDICTION"] field[name="NUM"]')?.textContent).toBe('2');
    const setting = (name: string) => Array.from(matching.querySelectorAll('block[type="variables_set"]'))
        .find(block => Array.from(block.children).some(child => child.tagName === 'field' && child.textContent === name));
    expect(setting('Stop loss (0 disables)')?.querySelector('field[name="NUM"]')?.textContent).toBe('0');
    expect(setting('Martingale enabled')?.querySelector('field[name="BOOL"]')?.textContent).toBe('FALSE');
    expect(setting('Martingale multiplier')?.querySelector('field[name="NUM"]')?.textContent).toBe('2');
    expect(setting('Volatility markets (ALL, CURRENT or symbols)')?.querySelector('field[name="TEXT"]')?.textContent).toBe('ALL');
    expect(matching.querySelector('block[type="set_catch_every_tick"] field[name="NUM"]')?.textContent).toBe('1');
    expect(matching.querySelectorAll('block[type="matching_over_under_pair"]')).toHaveLength(1);
    expect(matching.querySelectorAll('block[type="matching_over_under_purchase"]')).toHaveLength(2);
    expect(matching.querySelectorAll('block[type="odd_even_single_purchase"]')).toHaveLength(0);
    expect(FREE_BOTS[1].xml).not.toContain('Even_Or_Odd??_For_Even(0)_For_Odd(1)');
});

it('runs the real Blockly generator and interpreter with one analysis and at most one purchase', async () => {
    const Blockly = require('blockly');
    require('blockly/blocks');
    const generator = require('blockly/javascript').javascriptGenerator;
    const names = ['before_purchase', 'purchase', 'variables_set', 'variables_get', 'controls_if', 'logic_compare',
        'math_number', 'odd_even_fast_digit', 'odd_even_transition', 'odd_even_selected_mode', 'odd_even_matching_pair', 'matching_over_under_pair', 'matching_over_under_purchase', 'matching_over_under_setup', 'matching_over_under_continue', 'odd_even_single_purchase', 'set_catch_every_tick'];
    const savedBlocks = Object.fromEntries(names.map(name => [name, Blockly.Blocks[name]]));
    const savedGenerators = Object.fromEntries(names.map(name => [name, generator.forBlock[name]]));
    const oldBlockly = window.Blockly;
    const oldInitSvg = Blockly.Block.prototype.initSvg, oldQueueRender = Blockly.Block.prototype.queueRender;
    Blockly.Block.prototype.initSvg = () => {};
    Blockly.Block.prototype.queueRender = () => {};
    const workspace = new Blockly.Workspace();
    const colour = { colour: 100, colourSecondary: 100, colourTertiary: 100 };
    window.Blockly = { ...Blockly, Blocks: Blockly.Blocks, derivWorkspace: workspace,
        Colours: { Base: colour, Special1: colour, Special2: colour, Special4: colour }, Categories: {},
        JavaScript: { javascriptGenerator: generator, variableDB_: { getName: () => 'signal' } } };
    try {
        jest.isolateModules(() => {
            require('@/external/bot-skeleton/scratch/blocks/Logic/controls_if');
            require('@/external/bot-skeleton/scratch/blocks/Logic/logic_compare');
            require('@/external/bot-skeleton/scratch/blocks/Math/math_number');
            require('@/external/bot-skeleton/scratch/blocks/Advanced/Variable/variables_get');
            require('@/external/bot-skeleton/scratch/blocks/Advanced/Variable/variables_set');
            require('@/external/bot-skeleton/scratch/blocks/Binary/Tick Analysis/odd_even_fast_digit');
            require('@/external/bot-skeleton/scratch/blocks/Binary/Before Purchase/purchase');
            require('@/external/bot-skeleton/scratch/blocks/Binary/Before Purchase/odd_even_single_purchase');
            require('@/external/bot-skeleton/scratch/blocks/Binary/Before Purchase/matching_over_under_purchase');
            require('@/external/bot-skeleton/scratch/blocks/Binary/Before Purchase/set_catch_every_tick');
        });
        Blockly.Blocks.before_purchase = { init() { this.appendStatementInput('BEFOREPURCHASE_STACK').setCheck('Purchase'); } };
        const full = Blockly.utils.xml.textToDom(FREE_BOTS[1].xml), subset = Blockly.utils.xml.textToDom('<xml></xml>');
        subset.appendChild(full.querySelector('variables').cloneNode(true));
        subset.appendChild(full.querySelector('block[type="before_purchase"]').cloneNode(true));
        Blockly.Xml.domToWorkspace(subset, workspace);
        const before = workspace.getAllBlocks(false).find(block => block.type === 'before_purchase');
        const { isPurchaseSubstituteBlock, isInPurchaseConditions } = require('@/external/bot-skeleton/utils/purchase-blocks');
        const purchases = workspace.getAllBlocks(false).filter(block => block.type === 'matching_over_under_purchase');
        expect(purchases).toHaveLength(2);
        expect(purchases.every(block => isPurchaseSubstituteBlock(block) && isInPurchaseConditions(block))).toBe(true);
        generator.init(workspace);
        const code = generator.statementToCode(before, 'BEFOREPURCHASE_STACK');
        const speedXml = Blockly.utils.xml.textToDom('<xml></xml>');
        const speedNode = full.querySelector('block[type="set_catch_every_tick"]').cloneNode(true);
        Array.from(speedNode.children).find((item: Element) => item.tagName === 'next')?.remove();
        speedXml.appendChild(speedNode);
        Blockly.Xml.domToWorkspace(speedXml, workspace);
        const speed = workspace.getAllBlocks(false).find(block => block.type === 'set_catch_every_tick');
        const setCatchEveryTick = jest.fn();
        new Function('Bot', generator.blockToCode(speed))({ setCatchEveryTick });
        expect(setCatchEveryTick).toHaveBeenCalledWith(1);
        const setupXml = Blockly.utils.xml.textToDom('<xml></xml>');
        setupXml.appendChild(full.querySelector('block[type="matching_over_under_setup"]').cloneNode(true));
        Blockly.Xml.domToWorkspace(setupXml, workspace);
        const setupBlock = workspace.getAllBlocks(false).find(block => block.type === 'matching_over_under_setup');
        window.Blockly.JavaScript.variableDB_.getName = (id: string) => ({
            matching_stop_loss: 'stopLoss', matching_martingale: 'martingale', matching_multiplier: 'multiplier',
            matching_markets: 'markets',
            '}JBS(IGZVJxQ4aTX_jAu': 'base',
        }[id] || 'signal');
        const configure = jest.fn();
        const startScan = jest.fn();
        const setupCode = generator.blockToCode(setupBlock);
        new Function('Bot', 'stopLoss', 'martingale', 'multiplier', 'base', 'markets', setupCode)(
            { configureMatchingOverUnderRisk: configure, startMatchingOverUnderScan: startScan }, 5, true, 2, 0.35, 'R_10,1HZ75V');
        expect(configure).toHaveBeenCalledWith(5, true, 2, 0.35);
        expect(startScan).toHaveBeenCalledWith('R_10,1HZ75V');
        const continueXml = Blockly.utils.xml.textToDom('<xml></xml>');
        continueXml.appendChild(full.querySelector('block[type="matching_over_under_continue"]').cloneNode(true));
        Blockly.Xml.domToWorkspace(continueXml, workspace);
        const continueBlock = workspace.getAllBlocks(false).find(block => block.type === 'matching_over_under_continue');
        const continueTrade = new Function('Bot', generator.blockToCode(continueBlock));
        const isTradeAgain = jest.fn();
        expect(continueTrade({ matchingOverUnderMayContinue: () => true, isTradeAgain })).toBe(true);
        expect(isTradeAgain).toHaveBeenCalledWith(true);
        isTradeAgain.mockClear();
        continueTrade({ matchingOverUnderMayContinue: () => false, isTradeAgain });
        expect(isTradeAgain).not.toHaveBeenCalled();
        const execute = new Function('Bot', `var signal; ${code}`);
        const { api_base } = require('@/external/bot-skeleton/services/api/api-base');
        const Ticks = require('@/external/bot-skeleton/services/tradeEngine/trade/Ticks').default;
        const Engine = Ticks(class {}), engine = new Engine();
        const ticks = [{ epoch: 1, quote: 1 }, { epoch: 2, quote: 1 }];
        engine.symbol = 'JD10'; engine.options = { contractTypes: ['DIGITOVER', 'DIGITUNDER'] };
        engine.$scope = { ticksService: { getCachedTicks: () => ticks } };
        api_base.pip_sizes = { JD10: 2 }; api_base.api = { connection: { readyState: 1 } };
        for (let previous = 0; previous < 10; previous += 1) for (let current = 0; current < 10; current += 1) {
            ticks[0].quote = 1 + previous / 100; ticks[1].quote = 1 + current / 100;
            const purchaseMatchingOverUnder = jest.fn(), getMatchingOverUnderPair = jest.fn(() => engine.getMatchingOverUnderPair());
            execute({ purchaseMatchingOverUnder, getMatchingOverUnderPair });
            expect(getMatchingOverUnderPair).toHaveBeenCalledTimes(1);
            if (previous === current) expect(purchaseMatchingOverUnder).toHaveBeenCalledWith(current % 2 ? 'DIGITUNDER' : 'DIGITOVER');
            else expect(purchaseMatchingOverUnder).not.toHaveBeenCalled();
            expect(purchaseMatchingOverUnder.mock.calls.length).toBeLessThanOrEqual(1);
        }
        const Interpreter = require('@deriv/js-interpreter').default || require('@deriv/js-interpreter');
        const setupEvents: string[] = [];
        await new Promise<void>((resolve, reject) => {
            const advance = () => { try { if (!interpreter.run()) resolve(); } catch (error) { reject(error); } };
            const interpreter: { run: () => boolean } = new Interpreter(`var stopLoss = 0, martingale = false, multiplier = 2, base = 0.35, markets = 'ALL'; ${setupCode} Bot.afterSetup();`, (instance, scope) => {
                const bot = instance.nativeToPseudo({});
                instance.setProperty(bot, 'configureMatchingOverUnderRisk', instance.createNativeFunction(() => { setupEvents.push('configure'); }));
                instance.setProperty(bot, 'startMatchingOverUnderScan', instance.createAsyncFunction((markets, callback) => {
                    expect(markets).toBe('ALL'); setupEvents.push('start');
                    setTimeout(() => { setupEvents.push('ready'); callback(); advance(); }, 0);
                }));
                instance.setProperty(bot, 'afterSetup', instance.createNativeFunction(() => { setupEvents.push('after'); }));
                instance.setProperty(scope, 'Bot', bot);
            });
            advance();
        });
        expect(setupEvents).toEqual(['configure', 'start', 'ready', 'after']);
        for (const pair of [0, 1, -1]) {
            const bought: string[] = [];
            await new Promise<void>((resolve, reject) => {
                const advance = () => { try { if (!interpreter.run()) resolve(); } catch (error) { reject(error); } };
                const interpreter: { run: () => boolean } = new Interpreter(`var signal; ${code}`, (instance, scope) => {
                    const bot = instance.nativeToPseudo({});
                    instance.setProperty(bot, 'getMatchingOverUnderPair', instance.createNativeFunction(() => pair));
                    instance.setProperty(bot, 'purchaseMatchingOverUnder', instance.createAsyncFunction((type, callback) => {
                        bought.push(type);
                        setTimeout(() => { callback(); advance(); }, 0);
                    }));
                    instance.setProperty(scope, 'Bot', bot);
                });
                advance();
            });
            expect(bought).toEqual(pair < 0 ? [] : [pair ? 'DIGITUNDER' : 'DIGITOVER']);
        }
    } finally {
        workspace.dispose();
        names.forEach(name => {
            if (savedBlocks[name]) Blockly.Blocks[name] = savedBlocks[name]; else delete Blockly.Blocks[name];
            if (savedGenerators[name]) generator.forBlock[name] = savedGenerators[name]; else delete generator.forBlock[name];
        });
        if (oldInitSvg) Blockly.Block.prototype.initSvg = oldInitSvg; else delete Blockly.Block.prototype.initSvg;
        if (oldQueueRender) Blockly.Block.prototype.queueRender = oldQueueRender; else delete Blockly.Block.prototype.queueRender;
        window.Blockly = oldBlockly;
    }
}, 120000);
