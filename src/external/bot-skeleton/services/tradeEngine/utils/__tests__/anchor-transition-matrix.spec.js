import { createAnchorTransitionMatrixStrategy } from '../anchor-transition-matrix';
import { createMirrorBotSession } from '../mirror-bot-session';

it('waits for anchor 4’s selected zero-count successor 0, then signals Differs 4', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector();
    [4, 7, 4, 7, 4, 8].forEach((digit, i) => rule.evaluate(state, digit, {}, '1HZ25V', i + 1, false, true));
    expect(rule.evaluate(state, 4, {}, '1HZ25V', 7, true, true)).toBeNull();
    expect(state.armed[4]).toBe(0);
    expect(rule.evaluate(state, 0, {}, '1HZ25V', 8, true, true)).toMatchObject({ anchor: 4, trigger: 0, barrier: 4, contractType: 'DIGITDIFF', duration: 1 });
    expect(state.armed[4]).toBeNull();
    expect(rule.evaluate(state, 0, {}, '1HZ25V', 8, true, true)).toBeNull();
});

it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])('monitors anchor %i and trades that anchor when its selected successor appears', anchor => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 4, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector();
    const other = anchor === 9 ? 8 : anchor + 1;
    [anchor, other, anchor, other].forEach((digit, i) => rule.evaluate(state, digit, {}, '1HZ25V', i + 1, false, true));
    state.armed.fill(null);
    expect(rule.evaluate(state, anchor, {}, '1HZ25V', 5, true, true)).toBeNull();
    expect(state.armed[anchor]).toBe(0);
    expect(rule.evaluate(state, 0, {}, '1HZ25V', 6, true, true)).toMatchObject({ anchor, trigger: 0, barrier: anchor });
});

it('does not execute or retain a match on a historical or stale tick', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector();
    [4, 7, 4, 7, 4, 8].forEach((digit, i) => rule.evaluate(state, digit, {}, '1HZ25V', i + 1, false, true));
    rule.evaluate(state, 4, {}, '1HZ25V', 7, true, true);
    expect(rule.evaluate(state, 0, {}, '1HZ25V', 8, false, true)).toBeNull();
    expect(state.armed[4]).toBeNull();
    expect(rule.evaluate(state, 0, {}, '1HZ25V', 9, true, true)).toBeNull();
});

it('selects the positive minimum when every successor has observations and skips an empty anchor', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 4, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector();
    [0, 1, 2].forEach((digit, i) => rule.evaluate(state, digit, {}, '1HZ25V', i + 1, false, true));
    state.matrix[4] = [12, 9, 15, 8, 11, 13, 7, 19, 2, 4];
    expect(rule.evaluate(state, 4, {}, '1HZ25V', 4, true, true)).toBeNull();
    expect(state.armed[4]).toBe(8);
    expect(rule.evaluate(state, 8, {}, '1HZ25V', 5, true, true)).toMatchObject({ anchor: 4, barrier: 4, trigger: 8 });
    const empty = rule.createDetector();
    [1, 1, 2].forEach((digit, i) => rule.evaluate(empty, digit, {}, '1HZ25V', i + 1, false, true));
    expect(rule.evaluate(empty, 9, {}, '1HZ25V', 4, true, true)).toBeNull();
    expect(empty.armed[9]).toBeNull();
});

it('allows an anchor to wait for itself, but only triggers on a later tick', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, successorMode: 'least', random: () => 0.5 });
    const state = rule.createDetector();
    [4, 7, 4, 7, 4, 8].forEach((digit, i) => rule.evaluate(state, digit, {}, '1HZ25V', i + 1, false, true));
    expect(rule.evaluate(state, 4, {}, '1HZ25V', 7, true, true)).toBeNull();
    expect(state.armed[4]).toBe(4);
    expect(rule.evaluate(state, 4, {}, '1HZ25V', 8, true, true)).toMatchObject({ anchor: 4, trigger: 4, barrier: 4 });
});

it.each([[0, 4], [0.999, 7]])('randomly selects one of multiple anchors waiting for the same successor: %s', (pick, expected) => {
    const random = jest.fn().mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValueOnce(pick);
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, successorMode: 'least', random });
    const state = rule.createDetector();
    [4, 7, 4, 7, 4, 8].forEach((digit, i) => rule.evaluate(state, digit, {}, '1HZ25V', i + 1, false, true));
    rule.evaluate(state, 4, {}, '1HZ25V', 7, true, true);
    rule.evaluate(state, 7, {}, '1HZ25V', 8, true, true);
    expect(state.armed[4]).toBe(0);
    expect(state.armed[7]).toBe(0);
    expect(rule.evaluate(state, 0, {}, '1HZ25V', 9, true, true)).toMatchObject({ anchor: expected, barrier: expected, trigger: 0 });
    expect(state.armed[4]).toBeNull();
    expect(state.armed[7]).toBeNull();
});

it('discards busy or historical matches, maintains the rolling window, and preserves it after settlement', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    [4, 7, 4, 7, 4, 8].forEach((digit, i) => rule.evaluate(state, digit, risk, '1HZ25V', i + 1, false, true));
    rule.evaluate(state, 4, risk, '1HZ25V', 7, true, true);
    expect(rule.evaluate(state, 0, risk, '1HZ25V', 8, true, false)).toBeNull();
    expect(state.armed[4]).toBeNull();
    const digits = [...state.digits];
    const matrix = state.matrix.map(row => [...row]);
    rule.applySettlement(risk, { result: 'lost', profit: -1 }, value => value);
    rule.applySettlement(risk, { result: 'won', profit: 0.09 }, value => value);
    expect(state.digits).toEqual(digits);
    expect(state.matrix).toEqual(matrix);
    expect(risk.stake).toBe(1);
    expect(rule.evaluate(state, 0, risk, '1HZ25V', 8, true, true)).toBeNull();
});

it('loads least-successor history and buys one fresh one-tick contract at a time through settlement', async () => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'least-ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let contractId = 80;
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
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, successorMode: 'least', random: () => 0 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: ['1HZ25V'] }, strategy: rule, journal: jest.fn(), onStop: jest.fn() });
    await session.attach();
    await new Promise(resolve => setTimeout(resolve, 0));
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(api.send).toHaveBeenCalledWith({ ticks_history: '1HZ25V', end: '99', count: 6, style: 'ticks' });
    expect(buys()).toHaveLength(0);
    emit(tick(101, 0));
    expect(buys()).toHaveLength(1);
    expect(buys()[0].parameters).toMatchObject({ barrier: '4', contract_type: 'DIGITDIFF', duration: 1, amount: 2 });
    await new Promise(resolve => setTimeout(resolve, 0));
    emit(tick(102, 8));
    emit(tick(103, 4));
    emit(tick(104, 0));
    expect(buys()).toHaveLength(1);
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 80, status: 'lost', profit: '-2', sell_price: '0' } });
    expect(buys()).toHaveLength(1);
    emit(tick(105, 4));
    expect(buys()).toHaveLength(1);
    emit(tick(106, 1));
    expect(buys()).toHaveLength(2);
    expect(buys()[1].parameters).toMatchObject({ barrier: '4', contract_type: 'DIGITDIFF', duration: 1, amount: 2 });
    await new Promise(resolve => setTimeout(resolve, 0));
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 81, status: 'won', profit: '0.18', sell_price: '2.18' } });
    session.stop();
});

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
