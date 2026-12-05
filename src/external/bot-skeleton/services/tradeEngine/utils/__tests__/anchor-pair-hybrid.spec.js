import { createAnchorPairHybridStrategy } from '../anchor-pair-hybrid';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';
import { createMirrorStream } from '../mirror-stream';

const round = value => Math.round(value * 100) / 100;
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const create = () => createAnchorPairHybridStrategy({ symbol: '1HZ25V' });

it.each([
    [[4, 7, 3, 8, 2, 4], 'DIGITODD', [7, 3, 8, 2], 'Odd', 'Odd'],
    [[4, 2, 6, 7, 9, 4], 'DIGITEVEN', [2, 6, 7, 9], 'Even', 'Even'],
    [[4, 7, 2, 6, 5, 9, 4], null, [2, 6, 5, 9], 'Odd', 'Even'],
])('checks the given example %j', (digits, contractType, window, follow, reversal) => {
    const strategy = create();
    const detector = strategy.createDetector();
    const checks = digits.map((digit, index) => strategy.evaluate(detector, digit, {}, '1HZ25V', index, true, true, Date.now(), 2)).filter(Boolean);
    const signal = checks[checks.length - 1];
    expect(signal).toMatchObject({ entryPassed: Boolean(contractType), window, follow, reversal });
    if (contractType) expect(signal.contractType).toBe(contractType);
    else expect(signal.reason).toContain('disagree');
});

it('uses the second adjacent anchor as both the follow tick and an anchor check', () => {
    const strategy = create();
    const detector = strategy.createDetector();
    const signals = [1, 3, 2, 4, 4].map((digit, index) => strategy.evaluate(detector, digit, {}, '1HZ25V', index)).filter(signal => signal?.lastDigit === 4);
    expect(signals[1]).toMatchObject({ entryPassed: false, window: [1, 3, 2, 4], follow: 'Even', reversal: 'Odd' });
    expect(signals[1].reason).toContain('disagree');
});

it('independently evaluates other digits after a skipped check', () => {
    const strategy = create();
    const detector = strategy.createDetector();
    const checks = [4, 7, 2, 6, 5, 9, 4, 0, 6, 7, 9, 4]
        .map((digit, index) => strategy.evaluate(detector, digit, {}, '1HZ25V', index)).filter(Boolean);
    expect(checks.find((signal, index) => signal.lastDigit === 4 && index > 0))
        .toMatchObject({ entryPassed: false, follow: 'Odd', reversal: 'Even' });
    expect(checks.find(signal => signal.entryPassed))
        .toMatchObject({ lastDigit: 6, follow: 'Odd', reversal: 'Odd', contractType: 'DIGITODD', window: [5, 9, 4, 0] });
});

it.each(Array.from({ length: 10 }, (_, digit) => digit))('checks digit %i independently as an anchor for both sides', anchor => {
    for (const side of ['Odd', 'Even']) {
        const strategy = create();
        const detector = strategy.createDetector();
        const odds = [1, 3, 5, 7, 9].filter(digit => digit !== anchor).slice(0, 2);
        const evens = [0, 2, 4, 6, 8].filter(digit => digit !== anchor).slice(0, 2);
        const window = side === 'Odd' ? [...odds, ...evens] : [...evens, ...odds];
        const checks = [anchor, ...window, anchor].map((digit, index) =>
            strategy.evaluate(detector, digit, {}, '1HZ25V', index, true, true, Date.now(), 2));
        expect(checks[checks.length - 1]).toMatchObject({ lastDigit: anchor, entryPassed: true, window,
            follow: side, reversal: side, contractType: `DIGIT${side.toUpperCase()}` });
    }
});

it('treats zero as even in both the follow-through and reversal window', () => {
    const strategy = create();
    const detector = strategy.createDetector();
    const checks = [4, 0, 6, 7, 9, 4].map((digit, index) => strategy.evaluate(detector, digit, {}, '1HZ25V', index));
    expect(checks[5]).toMatchObject({ entryPassed: true, follow: 'Even', reversal: 'Even', contractType: 'DIGITEVEN' });
});

it('clears every anchor cycle and the shared window after settlement', () => {
    const strategy = create();
    const detector = strategy.createDetector();
    for (const digit of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) strategy.evaluate(detector, digit, {}, '1HZ25V');
    strategy.onSettlement(detector);
    const state = detector.markets.get('1HZ25V');
    expect(state.cycles.every(cycle => !cycle.seen && cycle.follow === null)).toBe(true);
    expect(state.window).toEqual([]);
    const first = strategy.evaluate(detector, 0, {}, '1HZ25V', 11, true, true);
    expect(first).toMatchObject({ lastDigit: 0, follow: null, window: [], reason: 'First anchor; waiting for its next tick' });
});

it('tracks interleaved markets independently and allows only one contract across them', async () => {
    const symbols = ['1HZ10V', '1HZ25V'];
    const strategy = createAnchorPairHybridStrategy({ symbols });
    let confirm;
    const buy = jest.fn().mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }))
        .mockImplementationOnce(async order => ({ buy: { contract_id: 2, buy_price: order.stake } }));
    const events = [];
    const runtime = createMirrorRuntime({ strategy, buy, journal: event => events.push(event),
        refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [4, 7, 3, 8, 2].forEach((digit, index) => {
        runtime.tick(digit, 100 + index, true, symbols[0], Date.now(), 2);
        runtime.tick([4, 2, 6, 7, 9][index], 100 + index, true, symbols[1], Date.now(), 2);
    });
    runtime.tick(4, 105, true, symbols[1], Date.now(), 2);
    runtime.tick(4, 105, true, symbols[0], Date.now(), 2);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ symbol: symbols[1], contractType: 'DIGITEVEN', stake: 1 });
    confirm({ buy: { contract_id: 1, buy_price: 1, payout: 1.9 } });
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0, exit_spot_time: 106 });
    runtime.tick(4, 106, true, symbols[0], Date.now(), 2);
    [4, 7, 3, 8, 2, 4].forEach((digit, index) => runtime.tick(digit, 107 + index, true, symbols[0], Date.now(), 2));
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ symbol: symbols[0], contractType: 'DIGITODD', stake: 1 });
    const firstAfterSettlement = events.filter(event => event.type === 'signal' && event.symbol === symbols[0]).at(-6);
    expect(firstAfterSettlement).toMatchObject({ window: [], follow: null, reason: 'First anchor; waiting for its next tick' });
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: 0.9, sell_price: 1.9 });
    expect(runtime.risk).toMatchObject({ trades: 2, wins: 1, losses: 1, stake: 1, totalProfit: -0.1 });
});

it.each([false, true])('starts a new scan after the settlement tick, whether it arrives before the result: %s', async exitTickBeforeResult => {
    const events = [];
    const buy = jest.fn(async () => ({ buy: { contract_id: 1, buy_price: 1, payout: 1.9 } }));
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal: event => events.push(event),
        refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [4, 7, 3, 8, 2, 4].forEach((digit, index) => runtime.tick(digit, 100 + index, true, '1HZ25V', Date.now(), 2));
    await flush();
    if (exitTickBeforeResult) runtime.tick(4, 106, true, '1HZ25V', Date.now(), 2);
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.90', sell_price: '1.90',
        exit_spot: '100.04', exit_spot_time: 106 });
    if (!exitTickBeforeResult) runtime.tick(4, 106, true, '1HZ25V', Date.now(), 2);
    expect(events.filter(event => event.type === 'signal')).toHaveLength(6);
    runtime.tick(7, 107, true, '1HZ25V', Date.now(), 2);
    expect(events.filter(event => event.type === 'signal').at(-1)).toMatchObject({
        lastDigit: 7, window: [], follow: null, reason: 'First anchor; waiting for its next tick',
    });
    expect(buy).toHaveBeenCalledTimes(1);
});

it('resets the window after settlement and retains a fixed stake', async () => {
    const strategy = create();
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake, payout: 1.9 } }));
    const runtime = createMirrorRuntime({ strategy, buy, journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [4, 7, 3, 8, 2, 4].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V', Date.now(), 2));
    expect(buy.mock.calls[0][0]).toMatchObject({ contractType: 'DIGITODD', stake: 1 });
    runtime.tick(4, 6, true, '1HZ25V', Date.now(), 2);
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0, exit_tick_display_value: '100.40' });
    runtime.tick(4, 7, true, '1HZ25V', Date.now(), 2);
    runtime.tick(4, 8, true, '1HZ25V', Date.now(), 2);
    expect(buy).toHaveBeenCalledTimes(1);
    [4, 2, 6].forEach((digit, index) => runtime.tick(digit, 9 + index, true, '1HZ25V', Date.now(), 2));
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0, exit_tick_display_value: '100.40' });
    [7, 9, 4].forEach((digit, index) => runtime.tick(digit, 12 + index, true, '1HZ25V', Date.now(), 2));
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 1 });
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: 0.9, sell_price: 1.9, exit_tick_display_value: '100.42' });
    expect(runtime.risk).toMatchObject({ trades: 2, wins: 1, losses: 1, totalProfit: -0.1, stake: 1 });
});

it('resets exactly once when settlement arrives before purchase confirmation', async () => {
    let confirm;
    const buy = jest.fn().mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }))
        .mockImplementationOnce(async order => ({ buy: { contract_id: 2, buy_price: order.stake, payout: 1.9 } }));
    const runtime = createMirrorRuntime({ strategy: create(), buy, journal: jest.fn(), refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    [4, 7, 3, 8, 2, 4].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V', Date.now(), 2));
    expect(runtime.signals.map(signal => signal.status)).toEqual(['skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'submitted']);
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.settle({ contract_id: 1, status: 'lost', profit: -1, sell_price: 0, exit_tick_display_value: '100.40' });
    runtime.tick(4, 6, true, '1HZ25V', Date.now(), 2);
    expect(buy).toHaveBeenCalledTimes(1);
    confirm({ buy: { contract_id: 1, buy_price: 1, payout: 1.9 } });
    await flush();
    [4, 2, 6, 7, 9, 4].forEach((digit, index) => runtime.tick(digit, index + 7, true, '1HZ25V', Date.now(), 2));
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 1 });
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: 0.9, sell_price: 1.9, exit_tick_display_value: '100.42' });
    expect(runtime.risk).toMatchObject({ trades: 2, wins: 1, losses: 1, totalProfit: -0.1 });
});

it('does not rebuild the cleared cycle from delayed history after a contract settles', async () => {
    let restore;
    const events = [];
    const strategy = create();
    const runtime = createMirrorRuntime({ strategy, buy: async () => ({ buy: { contract_id: 1, buy_price: 1, payout: 1.9 } }),
        journal: event => events.push(event), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    const stream = createMirrorStream({ runtime: { ...runtime,
        tick: (digit, epoch, live) => runtime.tick(digit, epoch, live, '1HZ25V', Date.now(), 2) },
        history: () => new Promise(resolve => { restore = resolve; }), journal: jest.fn() });
    [4, 7, 3, 8, 2, 4].forEach((digit, epoch) => stream.ingest({ epoch, digit }));
    await flush();
    stream.ingest({ epoch: 8, digit: 4 });
    await Promise.resolve();
    runtime.settle({ contract_id: 1, status: 'won', profit: 0.9, sell_price: 1.9, exit_tick_display_value: '100.40' });
    restore([{ epoch: 6, digit: 4 }, { epoch: 7, digit: 2 }]);
    await stream.whenReady();
    const checks = events.filter(event => event.type === 'signal');
    expect(checks[checks.length - 1]).toMatchObject({ status: 'skipped', window: [], follow: null,
        reason: 'First anchor; waiting for its next tick' });
});

it('logs checks, quoted payout, settlement digit and summary using displayed precision', async () => {
    const strategy = create();
    const events = [];
    const runtime = createMirrorRuntime({ strategy, buy: async () => ({ buy: { contract_id: 1, buy_price: 1, payout: 1.9 } }),
        journal: event => events.push(event), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [4, 7, 3, 8, 2, 4].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V', Date.now(), 2));
    await flush();
    runtime.settle({ contract_id: 1, status: 'won', profit: 0.9, sell_price: 1.9, exit_tick_display_value: '100.40' });
    runtime.stop('Stopped by user');
    const lines = events.map(event => strategy.formatJournal(event, 'USD').message);
    expect(lines.some(line => line.includes('Previous four: 7, 3, 8, 2') && line.includes('Follow-through: Odd') && line.includes('Reversal: Odd'))).toBe(true);
    expect(lines.some(line => line.includes('BUY REQUESTED Odd'))).toBe(true);
    expect(lines.some(line => line.includes('Anchor: 4') && line.includes('BUY REQUESTED Odd'))).toBe(true);
    expect(lines.some(line => line.includes('CONTRACT BOUGHT') && line.includes('ID: 1'))).toBe(true);
    expect(lines.some(line => line.includes('Quoted payout: 1.9 USD') && line.includes('Stake: 1 USD'))).toBe(true);
    expect(lines.some(line => line.includes('Settlement digit: 0') && line.includes('Net profit/loss: 0.9'))).toBe(true);
    expect(lines.some(line => line.includes('Trades: 1') && line.includes('Win rate: 100.0%'))).toBe(true);
});

it('refuses to send any request when the account is not demo', async () => {
    const api = { send: jest.fn() };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy: create(), journal: jest.fn(), onStop: jest.fn(), round });
    await session.attach();
    expect(api.send).not.toHaveBeenCalled();
    expect(session.runtime.isEnabled()).toBe(false);
});

it('uses the market precision in live analysis and numeric settlement reporting', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(100, 4);
            if (request.buy) return { buy: { contract_id: 1, buy_price: request.price, payout: 1.9 } };
            return {};
        }) };
    const strategy = create();
    const events = [];
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'VRTC123', account: 'VRTC123', currency: 'USD',
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy, journal: event => events.push(event), onStop: jest.fn(), round });
    const emit = data => listeners.forEach(listener => listener({ data }));
    await session.attach();
    [7, 3, 8, 2, 4].forEach((digit, index) => emit(tick(101 + index, digit)));
    const buys = api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(1);
    expect(buys[0].parameters).toMatchObject({ contract_type: 'DIGITODD', duration: 1, underlying_symbol: '1HZ25V' });
    await flush();
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: {
        contract_id: 1, status: 'won', profit: '0.90', sell_price: '1.90', exit_spot: '100.4',
        tick_stream: [{ tick: 100.47, tick_display_value: '100.47' }],
    } });
    session.stop();
    const settlement = events.find(event => event.type === 'settlement');
    expect(strategy.formatJournal(settlement, 'USD').message).toContain('Settlement digit: 0');
    expect(strategy.formatJournal(settlement, 'USD').message).toContain('Quoted payout: 1.9 USD');
});

it('rechecks demo status immediately before buying', async () => {
    const listeners = new Set();
    let demo = true;
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(100, 4);
            return {};
        }) };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'VRTC123', getDemoStatus: () => demo,
        account: 'VRTC123', currency: 'USD', settings: { stake: 1, symbols: ['1HZ25V'] }, strategy: create(),
        journal: jest.fn(), onStop: jest.fn(), round });
    await session.attach();
    demo = false;
    [7, 3, 8, 2, 4].forEach((digit, index) => listeners.forEach(listener => listener({ data: tick(101 + index, digit) })));
    await flush();
    expect(api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
    expect(session.runtime.isEnabled()).toBe(false);
});
