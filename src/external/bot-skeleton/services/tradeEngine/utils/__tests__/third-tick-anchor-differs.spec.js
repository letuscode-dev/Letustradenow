import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';
import { createThirdTickAnchorDiffersStrategy } from '../third-tick-anchor-differs';

const strategy = () => createThirdTickAnchorDiffersStrategy({ symbol: '1HZ25V' });
const round = value => Math.round(value * 100) / 100;
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('sends the configured contract duration while retaining the third-tick entry rule', () => {
    const rule = createThirdTickAnchorDiffersStrategy({ symbol: '1HZ25V', duration: 5 });
    const detector = rule.createDetector();
    const signals = [4, 8, 9, 7, 4].map((digit, i) => rule.evaluate(detector, digit, {}, '1HZ25V', i));
    expect(signals[4]).toMatchObject({ barrier: 7, contractType: 'DIGITDIFF', duration: 5 });
    expect(() => createThirdTickAnchorDiffersStrategy({ symbol: '1HZ25V', duration: 11 })).toThrow('between 1 and 10 ticks');
});

it('passes the chosen duration to the third-tick purchase request', () => {
    const buy = jest.fn(() => new Promise(() => {}));
    const runtime = createMirrorRuntime({ strategy: createThirdTickAnchorDiffersStrategy({ symbol: '1HZ25V', duration: 5 }),
        buy, journal: jest.fn(), refreshContract: jest.fn(), settings: { stake: 1 } });
    [4, 8, 9, 7, 4].forEach((digit, i) => runtime.tick(digit, i + 1, true, '1HZ25V', Date.now(), 2));
    expect(buy).toHaveBeenCalledWith(expect.objectContaining({ barrier: 7, contractType: 'DIGITDIFF', duration: 5 }));
});

it('records the exact third subsequent digit and waits for a later anchor for all digit pairs', () => {
    for (let anchor = 0; anchor < 10; anchor += 1) for (let recorded = 0; recorded < 10; recorded += 1) {
        const rule = strategy();
        const detector = rule.createDetector();
        const ticks = [anchor, (anchor + 1) % 10, (anchor + 2) % 10, recorded, anchor];
        const signals = ticks.map((digit, index) => rule.evaluate(detector, digit, {}, '1HZ25V', index, true, true, Date.now(), 2));
        expect(signals.slice(0, 4)).toEqual([null, null, null, null]);
        expect(signals[4]).toMatchObject({ anchor, barrier: recorded, contractType: 'DIGITDIFF', duration: 3 });
    }
});

it('ignores anchor repeats while counting and does not enter on the recording tick', () => {
    const rule = strategy();
    const detector = rule.createDetector();
    const signals = [4, 4, 4, 4, 4].map((digit, index) => rule.evaluate(detector, digit, {}, '1HZ25V', index));
    expect(signals.slice(0, 4)).toEqual([null, null, null, null]);
    expect(signals[4]).toMatchObject({ anchor: 4, barrier: 4, duration: 3 });
});

it('tracks overlapping anchors independently and ignores other markets', () => {
    const rule = strategy();
    const detector = rule.createDetector();
    [4, 5, 6, 7, 8].forEach((digit, index) => rule.evaluate(detector, digit, {}, '1HZ25V', index));
    expect(rule.evaluate(detector, 5, {}, 'R_25', 6)).toBeNull();
    expect(detector.cycles[4]).toMatchObject({ phase: 'armed', barrier: 7 });
    expect(detector.cycles[5]).toMatchObject({ phase: 'armed', barrier: 8 });
    expect(rule.evaluate(detector, 5, {}, '1HZ25V', 6)).toMatchObject({ anchor: 5, barrier: 8 });
});

it('does not replay an old signal from a historical or unavailable anchor', () => {
    const rule = strategy();
    const detector = rule.createDetector();
    [4, 4, 4, 7].forEach((digit, index) => rule.evaluate(detector, digit, {}, '1HZ25V', index));
    expect(rule.evaluate(detector, 4, {}, '1HZ25V', 4, false, true)).toMatchObject({
        entryPassed: false, barrier: 7, reason: 'Historical or stale tick',
    });
    const next = [4, 4, 6, 4].map((digit, index) => rule.evaluate(detector, digit, {}, '1HZ25V', index + 5));
    expect(next.slice(0, 3)).toEqual([null, null, null]);
    expect(next[3]).toMatchObject({ anchor: 4, barrier: 6, duration: 3 });
});

it('starts a new cycle when an armed anchor occurs while execution is unavailable', () => {
    const rule = strategy();
    const detector = rule.createDetector();
    [4, 4, 4, 7].forEach((digit, index) => rule.evaluate(detector, digit, {}, '1HZ25V', index));
    expect(rule.evaluate(detector, 4, {}, '1HZ25V', 4, true, false)).toMatchObject({
        entryPassed: false, anchor: 4, barrier: 7,
    });
    expect(detector.inTrade).toBe(false);
    const next = [4, 4, 6, 4].map((digit, index) => rule.evaluate(detector, digit, {}, '1HZ25V', index + 5));
    expect(next[3]).toMatchObject({ anchor: 4, barrier: 6 });
});

it('allows one pending or open trade and resets all anchor cycles only after settlement', async () => {
    let confirm;
    const events = [];
    const buy = jest.fn().mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }))
        .mockImplementationOnce(async order => ({ buy: { contract_id: 2, buy_price: order.stake, payout: 1.08 } }));
    const runtime = createMirrorRuntime({ strategy: strategy(), buy, journal: event => events.push(event),
        refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [4, 8, 9, 7, 4].forEach((digit, index) => runtime.tick(digit, 100 + index, true, '1HZ25V', Date.now(), 2));
    expect(buy).toHaveBeenCalledTimes(1);
    expect(buy.mock.calls[0][0]).toMatchObject({ symbol: '1HZ25V', barrier: 7, contractType: 'DIGITDIFF', duration: 3, stake: 1 });
    [4, 8, 9, 7, 4].forEach((digit, index) => runtime.tick(digit, 105 + index, true, '1HZ25V', Date.now(), 2));
    confirm({ buy: { contract_id: 1, buy_price: 1, payout: 1.08 } });
    await flush();
    runtime.settle({ contract_id: 1, status: 'open' });
    expect(runtime.tracker.active.size).toBe(1);
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot: '100.07', exit_spot_time: 110 });
    runtime.tick(4, 110, true, '1HZ25V', Date.now(), 2);
    [4, 8, 9, 7, 4].forEach((digit, index) => runtime.tick(digit, 111 + index, true, '1HZ25V', Date.now(), 2));
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ barrier: 7, duration: 3, stake: 1 });
    await flush();
    runtime.settle({ contract_id: 2, status: 'won', profit: '0.08', sell_price: '1.08', exit_spot: '100.08' });
    expect(runtime.risk).toMatchObject({ trades: 2, wins: 1, losses: 1, totalProfit: -0.92, stake: 1 });
    expect(events.filter(event => event.type === 'settlement')).toHaveLength(2);
});

it('records an early settlement once and only starts a fresh cycle after confirmation', async () => {
    let confirm;
    const events = [];
    const buy = jest.fn().mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }))
        .mockImplementationOnce(async order => ({ buy: { contract_id: 2, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: strategy(), buy, journal: event => events.push(event),
        refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [4, 8, 9, 7, 4].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V', Date.now(), 2));
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.08', sell_price: '1.08', exit_spot: '100.08', exit_spot_time: 5 });
    runtime.tick(4, 5, true, '1HZ25V', Date.now(), 2);
    expect(buy).toHaveBeenCalledTimes(1);
    confirm({ buy: { contract_id: 1, buy_price: 1, payout: 1.08 } });
    await flush();
    expect(events.filter(event => event.type === 'purchase' || event.type === 'settlement').map(event => event.type))
        .toEqual(['purchase', 'settlement']);
    expect(runtime.risk).toMatchObject({ trades: 1, wins: 1, stake: 1 });
    [4, 8, 9, 7, 4].forEach((digit, index) => runtime.tick(digit, 6 + index, true, '1HZ25V', Date.now(), 2));
    expect(buy).toHaveBeenCalledTimes(2);
    await flush();
    runtime.settle({ contract_id: 2, status: 'lost', profit: '-1', sell_price: '0', exit_spot: '100.07' });
});

it.each(['VRTC123', 'CR123'])('submits the 3-tick request and displays the confirmed contract for %s', async account => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(100, 4);
            if (request.buy) return { buy: { contract_id: 77, buy_price: request.price, payout: 1.08 } };
            return {};
        }) };
    const events = [];
    const display = jest.fn();
    const rule = strategy();
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => account, account, currency: 'USD',
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy: rule, journal: event => events.push(event),
        onContract: display, onStop: jest.fn(), round });
    const emit = data => listeners.forEach(listener => listener({ data }));
    await session.attach();
    [8, 9, 0, 4].forEach((digit, index) => emit(tick(101 + index, digit)));
    await flush();
    const buys = api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toEqual([{ buy: '1', price: 1, parameters: { amount: 1, basis: 'stake', contract_type: 'DIGITDIFF',
        currency: 'USD', duration: 3, duration_unit: 't', underlying_symbol: '1HZ25V', barrier: '0' } }]);
    expect(display).toHaveBeenCalledWith(expect.objectContaining({ accountID: account, contract_id: 77,
        contract_type: 'DIGITDIFF', barrier: 0, tick_count: 3, buy_price: 1, is_sold: 0 }));
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 77, status: 'won',
        profit: '0.08', sell_price: '1.08', exit_spot: '100.03', exit_spot_time: 107 } });
    expect(display).toHaveBeenCalledWith(expect.objectContaining({ accountID: account, contract_id: 77, is_sold: 1, profit: 0.08 }));
    const lines = events.map(event => rule.formatJournal(event, 'USD').message);
    expect(lines.some(line => line.includes('CONTRACT BOUGHT') && line.includes('Anchor: 4') &&
        line.includes('Differs: 0') && line.includes('Duration: 3 ticks'))).toBe(true);
    expect(lines.some(line => line.includes('WON') && line.includes('Settlement digit: 3') && line.includes('Net profit/loss: 0.08'))).toBe(true);
    session.stop();
    expect(session.isCleaned()).toBe(true);
});
