import { createBoundaryBounceStrategy } from '../boundary-bounce';
import { createMirrorRuntime } from '../mirror-runtime';
import { createMirrorBotSession } from '../mirror-bot-session';

const strategy = () => createBoundaryBounceStrategy({ symbol: '1HZ25V' });
const round = value => Math.round(value * 100) / 100;
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('checks all 1,000 three-digit windows against the requested boundaries', () => {
    for (let a = 0; a < 10; a += 1) for (let b = 0; b < 10; b += 1) for (let c = 0; c < 10; c += 1) {
        const rule = strategy();
        const detector = rule.createDetector();
        const result = [a, b, c].map(digit => rule.evaluate(detector, digit, {}, '1HZ25V', 1, true, true, Date.now(), 2)).at(-1);
        if (a <= 3 && b <= 3 && c === 4) expect(result).toMatchObject({ window: [a, b, c], contractType: 'DIGITOVER', barrier: 2, duration: 1 });
        else if (a >= 6 && b >= 6 && c === 5) expect(result).toMatchObject({ window: [a, b, c], contractType: 'DIGITUNDER', barrier: 7, duration: 1 });
        else expect(result).toBeNull();
    }
});

it('uses a rolling window and ignores ticks from other markets', () => {
    const rule = strategy();
    const detector = rule.createDetector();
    expect(rule.evaluate(detector, 1, {}, '1HZ25V')).toBeNull();
    expect(rule.evaluate(detector, 9, {}, 'R_10')).toBeNull();
    expect(rule.evaluate(detector, 3, {}, '1HZ25V')).toBeNull();
    expect(rule.evaluate(detector, 4, {}, '1HZ25V')).toMatchObject({ window: [1, 3, 4], tickIndex: 1 });
    [1, 3].forEach(digit => rule.evaluate(detector, digit, {}, '1HZ25V'));
    expect(rule.evaluate(detector, 4, {}, '1HZ25V')).toMatchObject({ window: [1, 3, 4], tickIndex: 2 });
});

it.each([
    ['DIGITOVER', 2, 'lost', -1], ['DIGITOVER', 3, 'won', 0.9],
    ['DIGITUNDER', 6, 'won', 0.9], ['DIGITUNDER', 7, 'lost', -1],
])('classifies %s settlement digit %i as %s', (contractType, digit, result, profit) => {
    const rule = strategy();
    const risk = rule.createRisk({ stake: 1 });
    const signal = { contractType, pipSize: 2 };
    rule.recordPurchase(risk, signal);
    rule.applySettlement(risk, { signal, exitSpot: 100 + digit / 100, result, profit }, round);
    const stats = rule.statistics(risk);
    expect(stats[contractType === 'DIGITOVER' ? 'over' : 'under']).toMatchObject({ trades: 1,
        wins: result === 'won' ? 1 : 0, losses: result === 'lost' ? 1 : 0, profit });
});

it('preserves trailing zeroes when classifying the actual exit spot', () => {
    const rule = strategy();
    const risk = rule.createRisk({ stake: 1 });
    const signal = { contractType: 'DIGITOVER', pipSize: 2 };
    rule.recordPurchase(risk, signal);
    rule.applySettlement(risk, { signal, exitSpot: '100.1', result: 'lost', profit: -1 }, round);
    expect(risk.over).toMatchObject({ wins: 0, losses: 1, profit: -1 });
});

it('skips busy signals, retains the last three ticks, and immediately trades the next eligible tick after settlement', async () => {
    let confirm;
    const buy = jest.fn().mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }))
        .mockImplementationOnce(async order => ({ buy: { contract_id: 2, buy_price: order.stake, payout: 1.9 } }));
    const events = [];
    const runtime = createMirrorRuntime({ strategy: strategy(), buy, journal: event => events.push(event),
        refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [1, 3, 4, 0, 1, 4, 9, 6].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V', Date.now(), 2));
    expect(buy).toHaveBeenCalledTimes(1);
    expect(events.filter(event => event.type === 'signal' && event.status === 'skipped')).toHaveLength(1);
    confirm({ buy: { contract_id: 1, buy_price: 1, payout: 1.9 } });
    await flush();
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.90', sell_price: '1.90', exit_spot: '100.06' });
    runtime.tick(5, 9, true, '1HZ25V', Date.now(), 2);
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ symbol: '1HZ25V', contractType: 'DIGITUNDER', barrier: 7, stake: 1, duration: 1 });
    await flush();
    runtime.settle({ contract_id: 2, status: 'lost', profit: '-1', sell_price: '0', exit_spot: '100.07' });
    expect(runtime.risk).toMatchObject({ stake: 1, totalProfit: -0.1,
        over: { trades: 1, wins: 1, losses: 0, profit: 0.9 }, under: { trades: 1, wins: 0, losses: 1, profit: -1 } });
    const lines = events.map(event => strategy().formatJournal(event, 'USD').message);
    expect(lines.some(line => line.includes('Trigger: 1 → 3 → 4') && line.includes('Over 2') && line.includes('Quoted total payout: 1.9 USD'))).toBe(true);
    expect(lines.some(line => line.includes('Trigger: 9 → 6 → 5') && line.includes('Under 7') && line.includes('Settlement digit: 7') &&
        line.includes('Over 2: 1 trades | 100.0%') && line.includes('Under 7: 1 trades | 0.0%') && line.includes('Combined: 2 trades | 50.0%'))).toBe(true);
});

it('keeps the purchase locked until Deriv supplies an actual settlement digit', async () => {
    const buy = jest.fn(async order => ({ buy: { contract_id: 1, buy_price: order.stake, payout: 1.9 } }));
    const events = [];
    const runtime = createMirrorRuntime({ strategy: strategy(), buy, journal: event => events.push(event), refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    [1, 3, 4].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V', Date.now(), 2));
    await flush();
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.9', sell_price: '1.9', exit_spot_time: 8,
        tick_stream: [{ epoch: 7, tick: 100.07, tick_display_value: '100.07' }] });
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.9', sell_price: '1.9' });
    expect(events.filter(event => event.type === 'settlement_details_pending')).toHaveLength(1);
    expect(runtime.tracker.active.size).toBe(1);
    [9, 6, 5].forEach((digit, index) => runtime.tick(digit, index + 3, true, '1HZ25V', Date.now(), 2));
    expect(buy).toHaveBeenCalledTimes(1);
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.9', sell_price: '1.9', exit_spot_time: 8,
        tick_stream: [{ epoch: 8, tick: 100.06, tick_display_value: '100.06' }] });
    expect(runtime.tracker.active.size).toBe(0);
    expect(runtime.risk.over.wins).toBe(1);
});

it.each([true, false])('handles a settlement arriving before its buy confirmation (exit digit available: %s)', async hasExitDigit => {
    let confirm;
    const events = [];
    const purchases = jest.fn();
    const runtime = createMirrorRuntime({ strategy: strategy(), buy: () => new Promise(resolve => { confirm = resolve; }),
        journal: event => events.push(event), onPurchase: purchases, refreshContract: async () => ({}),
        round, settings: { stake: 1 } });
    [1, 3, 4].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V', Date.now(), 2));
    const settlement = { contract_id: 1, status: 'won', profit: '0.9', sell_price: '1.9' };
    runtime.settle(hasExitDigit ? { ...settlement, exit_spot: '100.03' } : settlement);
    confirm({ buy: { contract_id: 1, buy_price: 1, payout: 1.9 } });
    await flush();
    expect(purchases).toHaveBeenCalledTimes(1);
    if (!hasExitDigit) {
        expect(runtime.tracker.active.size).toBe(1);
        expect(events.some(event => event.type === 'settlement')).toBe(false);
        runtime.settle({ ...settlement, exit_spot: '100.03' });
    }
    expect(runtime.tracker.active.size).toBe(0);
    expect(runtime.risk.over).toMatchObject({ trades: 1, wins: 1, losses: 0 });
    expect(events.filter(event => event.type === 'purchase' || event.type === 'settlement').map(event => event.type))
        .toEqual(['purchase', 'settlement']);
});

it('retains a complete early settlement when a later update omits the exit digit', async () => {
    let confirm;
    const events = [];
    const runtime = createMirrorRuntime({ strategy: strategy(), buy: () => new Promise(resolve => { confirm = resolve; }),
        journal: event => events.push(event), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [1, 3, 4].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V', Date.now(), 2));
    const result = { contract_id: 1, status: 'won', profit: '0.9', sell_price: '1.9' };
    runtime.settle({ ...result, exit_spot: '100.03' });
    runtime.settle({ ...result, exit_spot: '   ' });
    confirm({ buy: { contract_id: 1, buy_price: 1, payout: 1.9 } });
    await flush();
    expect(runtime.tracker.active.size).toBe(0);
    expect(runtime.risk.over).toMatchObject({ trades: 1, wins: 1, profit: 0.9 });
    expect(events.find(event => event.type === 'settlement')).toMatchObject({ settlementDigit: 3, result: 'won' });
    expect(events.some(event => event.type === 'settlement_details_pending')).toBe(false);
});

it('waits for the exit digit again if early terminal updates disagree on the result', async () => {
    let confirm;
    const runtime = createMirrorRuntime({ strategy: strategy(), buy: () => new Promise(resolve => { confirm = resolve; }),
        journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [1, 3, 4].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V', Date.now(), 2));
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.9', sell_price: '1.9', exit_spot: '100.03' });
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0' });
    confirm({ buy: { contract_id: 1, buy_price: 1, payout: 1.9 } });
    await flush();
    expect(runtime.tracker.active.size).toBe(1);
    expect(runtime.risk.over.wins).toBe(0);
    runtime.settle({ contract_id: 1, status: 'lost', profit: '-1', sell_price: '0', exit_spot: '100.02' });
    expect(runtime.risk.over).toMatchObject({ trades: 1, wins: 0, losses: 1, profit: -1 });
});

it('stops if Deriv reports a result inconsistent with its actual settlement digit', async () => {
    const runtime = createMirrorRuntime({ strategy: strategy(), buy: async () => ({ buy: { contract_id: 1, buy_price: 1 } }),
        journal: jest.fn(), refreshContract: async () => ({}), round, settings: { stake: 1 } });
    [1, 3, 4].forEach((digit, index) => runtime.tick(digit, index, true, '1HZ25V', Date.now(), 2));
    await flush();
    runtime.settle({ contract_id: 1, status: 'won', profit: '0.9', sell_price: '1.9', exit_spot: '100.02' });
    expect(runtime.isEnabled()).toBe(false);
    expect(runtime.risk.over.wins).toBe(0);
});

it.each(['VRTC123', 'CR123'])('sends requests for account %s and waits for the exit spot before trading again', async account => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let id = 0;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(100, 0);
            if (request.buy) return { buy: { contract_id: ++id, buy_price: request.price, payout: 1.9 } };
            return {};
        }) };
    const events = [];
    const display = jest.fn();
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => account, getDemoStatus: () => account.startsWith('VRTC'), account, currency: 'USD',
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy: strategy(), journal: event => events.push(event),
        onContract: display, onStop: jest.fn(), round });
    const emit = data => listeners.forEach(listener => listener({ data }));
    await session.attach();
    emit(tick(101, 3)); emit(tick(102, 4));
    await flush();
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys()).toHaveLength(1);
    expect(events.find(event => event.type === 'signal' && event.status === 'submitted')).toMatchObject({ window: [0, 3, 4] });
    expect(display).toHaveBeenCalledWith(expect.objectContaining({ accountID: account, contract_id: 1, contract_type: 'DIGITOVER',
        underlying_symbol: '1HZ25V', barrier: 2, buy_price: 1, is_sold: 0 }));
    expect(buys()[0]).toEqual({ buy: '1', price: 1, parameters: { amount: 1, basis: 'stake', currency: 'USD',
        contract_type: 'DIGITOVER', barrier: '2', duration: 1, duration_unit: 't', underlying_symbol: '1HZ25V' } });
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: '0.9', sell_price: '1.9' } });
    expect(session.runtime.tracker.active.size).toBe(1);
    [9, 6].forEach((digit, index) => emit(tick(103 + index, digit)));
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: '0.9', sell_price: '1.9', exit_spot: '100.06' } });
    emit(tick(105, 5));
    await flush();
    expect(buys()).toHaveLength(2);
    expect(buys()[1].parameters).toMatchObject({ contract_type: 'DIGITUNDER', barrier: '7', underlying_symbol: '1HZ25V' });
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'lost', profit: '-1', sell_price: '0', exit_spot: '100.07' } });
    expect(display).toHaveBeenCalledWith(expect.objectContaining({ contract_id: 2, is_sold: 1, profit: -1 }));
    expect(events.filter(event => event.type === 'settlement')).toHaveLength(2);
    session.stop();
    expect(session.isCleaned()).toBe(true);
});

it('does not submit a buy on a different account after an account switch', async () => {
    const listeners = new Set();
    let activeAccount = 'CR123';
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(100, 1);
            return {};
        }) };
    const events = [];
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => activeAccount, account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy: strategy(), journal: event => events.push(event), onStop: jest.fn(), round });
    await session.attach();
    activeAccount = 'VRTC123';
    [3, 4].forEach((digit, index) => listeners.forEach(listener => listener({ data: tick(101 + index, digit) })));
    await flush();
    expect(api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
    expect(session.runtime.isEnabled()).toBe(false);
    expect(events.find(event => event.type === 'purchase_error')?.reason).toContain('account or connection changed');
    expect(events.some(event => event.type === 'purchase')).toBe(false);
});

it('stops without reporting a purchase when a real-account buy is rejected', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(100, 1);
            if (request.buy) return { error: { code: 'InsufficientBalance', message: 'Insufficient balance' } };
            return {};
        }) };
    const events = [];
    const display = jest.fn();
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy: strategy(), journal: event => events.push(event),
        onContract: display, onStop: jest.fn(), round });
    await session.attach();
    [3, 4].forEach((digit, index) => listeners.forEach(listener => listener({ data: tick(101 + index, digit) })));
    await flush();
    expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    expect(events.find(event => event.type === 'purchase_error')?.reason).toBe('Insufficient balance');
    expect(events.some(event => event.type === 'purchase')).toBe(false);
    expect(display).not.toHaveBeenCalled();
    expect(session.runtime.isEnabled()).toBe(false);
});
