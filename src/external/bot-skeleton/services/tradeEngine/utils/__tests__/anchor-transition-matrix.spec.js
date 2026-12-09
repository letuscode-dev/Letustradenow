import { createAnchorTransitionMatrixStrategy } from '../anchor-transition-matrix';
import { createMirrorBotSession } from '../mirror-bot-session';

it('updates all transition rows within the rolling window, including busy ticks and ties', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, random: () => 0.99 });
    const state = rule.createDetector();
    const tick = (digit, epoch, live = false, available = true) => rule.evaluate(state, digit, {}, '1HZ25V', epoch, live, available);
    [4, 7, 4, 7, 4, 8].forEach((digit, index) => tick(digit, index + 1));
    expect(tick(4, 7, true)).toMatchObject({ anchor: 4, barrier: 8, duration: 1, contractType: 'DIGITDIFF' });
    expect(state.matrix[4][7]).toBe(1);
    expect(state.matrix[4][8]).toBe(1);
    tick(8, 8, true, false);
    tick(4, 9, true, false);
    expect(tick(4, 9, true)).toBeNull();
    expect(tick(4, 10, true)).toMatchObject({ anchor: 4, barrier: 8 });
    expect(state.digits).toEqual([4, 8, 4, 8, 4, 4]);
    expect(state.matrix[4][4]).toBe(1);
});

it('skips an unobserved reference, permits identical digits, and validates window sizes', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: 'R_25', windowSize: 3, random: () => 0 });
    const state = rule.createDetector();
    [1, 1, 2].forEach((digit, index) => rule.evaluate(state, digit, {}, 'R_25', index + 1, false, true));
    expect(rule.evaluate(state, 9, {}, 'R_25', 4, true, true)).toBeNull();
    const same = rule.createDetector();
    [4, 4, 4].forEach((digit, index) => rule.evaluate(same, digit, {}, 'R_25', index + 1, false, true));
    expect(rule.evaluate(same, 4, {}, 'R_25', 4, true, true).barrier).toBe(4);
    expect(() => createAnchorTransitionMatrixStrategy({ symbol: 'R_25', windowSize: 1001 })).toThrow();
});

it('loads history, submits one-tick Differs, and keeps updating during a contract', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let contractId = 77;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: [100.04, 100.07, 100.04, 100.07, 100.04, 100.08], times: [94, 95, 96, 97, 98, 99] } };
            if (request.ticks) return tick(100, 4);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: contractId++, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, random: () => 0.99 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: ['1HZ25V'] }, strategy: rule, journal: jest.fn(), onStop: jest.fn() });
    await session.attach();
    await new Promise(resolve => setTimeout(resolve, 0));
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(api.send).toHaveBeenCalledWith({ ticks_history: '1HZ25V', end: '99', count: 6, style: 'ticks' });
    expect(buys()[0].parameters).toMatchObject({ barrier: '8', contract_type: 'DIGITDIFF', duration: 1, amount: 2 });
    emit(tick(101, 8));
    emit(tick(102, 4));
    expect(buys()).toHaveLength(1);
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 77, status: 'lost', profit: '-2', sell_price: '0' } });
    emit(tick(103, 4));
    expect(buys()).toHaveLength(2);
    expect(buys()[1].parameters).toMatchObject({ barrier: '8', amount: 2 });
    await new Promise(resolve => setTimeout(resolve, 0));
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 78, status: 'won', profit: '0.2', sell_price: '2.2' } });
    session.stop();
});
