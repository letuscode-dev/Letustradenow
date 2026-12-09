import { createAnchorTransitionMatrixStrategy } from '../anchor-transition-matrix';
import { createMirrorBotSession } from '../mirror-bot-session';

it.each(['most', 'least', 'over2'])('rejects gapped initial history and waits for a fresh complete live window: %s', async successorMode => {
    const listeners = new Set();
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'gap-ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.ticks_history) return { history: { prices: [100.04, 100.07, 100.04, 100.07], times: [95, 97, 98, 99] } };
            if (request.ticks) return tick(100, 4);
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.buy) return { buy: { contract_id: 90, buy_price: request.price } };
            return {};
        }) };
    const emit = data => listeners.forEach(fn => fn({ data }));
    const journal = jest.fn();
    const strategy = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 4, successorMode, random: () => 0 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 1, symbols: ['1HZ25V'] }, strategy, journal, onStop: jest.fn() });
    try {
        await session.attach();
        await new Promise(resolve => setTimeout(resolve, 0));
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'initial_tick_history_unavailable',
            reason: expect.stringContaining('Initial tick history is incomplete or out of order') }));
        expect(buys()).toHaveLength(0);
        emit(tick(101, 7));
        emit(tick(102, 4));
        expect(buys()).toHaveLength(0);
        emit(tick(103, 7));
        expect(buys()).toHaveLength(1);
        expect(buys()[0].parameters).toMatchObject({ contract_type: successorMode === 'over2' ? 'DIGITOVER' : 'DIGITDIFF', duration: 1, amount: 1 });
        await new Promise(resolve => setTimeout(resolve, 0));
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 90, status: 'won', profit: '0.09', sell_price: '1.09' } });
    } finally {
        session.stop();
    }
});

it('trades the anchor of the current least-frequent successor, not the preceding digit', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 4, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector();
    state.digits = [3, 5, 9];
    state.matrix[4] = [12, 9, 15, 8, 11, 13, 7, 19, 2, 4];
    expect(rule.evaluate(state, 8, {}, '1HZ25V', 10, true, true))
        .toMatchObject({ anchor: 4, trigger: 8, barrier: 4, contractType: 'DIGITDIFF', duration: 1 });
});

it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])('considers anchor %i with a zero-count successor', anchor => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 4, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector();
    const preceding = (anchor + 1) % 10;
    state.digits = [preceding, preceding, preceding];
    state.matrix[anchor][7] = 2;
    const signal = rule.evaluate(state, 8, {}, '1HZ25V', 10, true, true);
    expect(signal).toMatchObject({ anchor, trigger: 8, barrier: anchor });
});

it.each([[0, 1], [0.999, 4]])('randomly chooses among tied zero-frequency anchors: %s', (pick, expected) => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 4, successorMode: 'least', random: () => pick });
    const state = rule.createDetector();
    state.digits = [9, 9, 9];
    state.matrix[1][7] = 2;
    state.matrix[4][7] = 3;
    expect(rule.evaluate(state, 8, {}, '1HZ25V', 10, true, true)).toMatchObject({ anchor: expected, barrier: expected, trigger: 8 });
});

it('selects the lowest conditional percentage rather than the smallest raw count', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 4, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector();
    state.digits = [9, 9, 9];
    state.matrix[1] = Array(10).fill(5); state.matrix[1][8] = 2;
    state.matrix[4] = Array(10).fill(2); state.matrix[4][8] = 1;
    expect(rule.evaluate(state, 8, {}, '1HZ25V', 10, true, true)).toMatchObject({ anchor: 1, barrier: 1, trigger: 8 });
});

it.each([[0, 1], [0.999, 4]])('randomly selects anchors with equal positive conditional percentages: %s', (pick, expected) => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 4, successorMode: 'least', random: () => pick });
    const state = rule.createDetector();
    state.digits = [9, 9, 9];
    state.matrix[1] = Array(10).fill(1);
    state.matrix[4] = Array(10).fill(2);
    expect(rule.evaluate(state, 8, {}, '1HZ25V', 10, true, true)).toMatchObject({ anchor: expected, barrier: expected, trigger: 8 });
});

it('ignores empty rows and skips when the digit is not a minimum in any observed row', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 4, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector();
    state.digits = [9, 9, 9];
    state.matrix[4][8] = 2;
    state.matrix[4][7] = 3;
    expect(rule.evaluate(state, 8, {}, '1HZ25V', 10, true, true)).toBeNull();
});

it('allows the anchor and successor to match', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 4, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector();
    state.digits = [9, 9, 9];
    state.matrix[4][7] = 3;
    expect(rule.evaluate(state, 4, {}, '1HZ25V', 10, true, true)).toMatchObject({ anchor: 4, trigger: 4, barrier: 4 });
});

it('updates the rolling matrix during historical and busy ticks and preserves it on settlement', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector(), risk = rule.createRisk({ stake: 1 });
    [4, 7, 4, 7, 4, 8].forEach((digit, i) => rule.evaluate(state, digit, risk, '1HZ25V', i + 1, false, true));
    expect(rule.evaluate(state, 4, risk, '1HZ25V', 7, true, false)).toBeNull();
    expect(rule.evaluate(state, 0, risk, '1HZ25V', 8, false, true)).toBeNull();
    const digits = [...state.digits];
    const matrix = state.matrix.map(row => [...row]);
    rule.applySettlement(risk, { result: 'lost', profit: -1 }, value => value);
    rule.applySettlement(risk, { result: 'won', profit: 0.09 }, value => value);
    expect(state.digits).toEqual(digits);
    expect(state.matrix).toEqual(matrix);
    expect(risk.stake).toBe(1);
    expect(rule.evaluate(state, 0, risk, '1HZ25V', 8, true, true)).toBeNull();
});

it.each([4, 100, 1000])('matches an independent rolling-matrix least-successor calculation for window %i', size => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: size, successorMode: 'least', random: () => 0 });
    const state = rule.createDetector();
    const digits = [];
    let seed = 71823;
    for (let i = 0; i < 1200; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = seed % 10;
        const executable = i % 3 !== 0, available = i % 5 !== 0;
        const signal = rule.evaluate(state, digit, {}, '1HZ25V', i + 1, executable, available);
        digits.push(digit);
        if (digits.length > size) digits.shift();
        const matrix = Array.from({ length: 10 }, () => Array(10).fill(0));
        for (let j = 1; j < digits.length; j++) matrix[digits[j - 1]][digits[j]]++;
        expect(state.matrix).toEqual(matrix);
        const candidates = matrix.map((row, anchor) => ({ anchor, count: row[digit], total: row.reduce((a, b) => a + b, 0), min: Math.min(...row) }))
            .filter(candidate => candidate.total > 0 && candidate.count === candidate.min)
            .sort((a, b) => a.count * b.total - b.count * a.total || a.anchor - b.anchor);
        if (digits.length < size || !executable || !available || !candidates.length) expect(signal).toBeNull();
        else expect(signal).toMatchObject({ anchor: candidates[0].anchor, trigger: digit, barrier: candidates[0].anchor });
    }
});

it.each([4, 100, 1000])('matches an independent most-successor calculation through rolling ticks for window %i', size => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: size, successorMode: 'most', random: () => 0.999 });
    const state = rule.createDetector();
    const digits = [];
    let seed = 8917;
    for (let i = 0; i < 1300; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const digit = (seed >>> 16) % 10;
        const executable = i % 3 !== 0, available = i % 5 !== 0;
        const signal = rule.evaluate(state, digit, {}, '1HZ25V', i + 1, executable, available);
        digits.push(digit);
        if (digits.length > size) digits.shift();
        const matrix = Array.from({ length: 10 }, () => Array(10).fill(0));
        for (let j = 1; j < digits.length; j++) matrix[digits[j - 1]][digits[j]]++;
        expect(state.matrix).toEqual(matrix);
        const candidates = matrix.map((row, anchor) => ({ anchor, count: row[digit], total: row.reduce((a, b) => a + b, 0), max: Math.max(...row) }))
            .filter(candidate => candidate.count > 0 && candidate.count === candidate.max);
        candidates.sort((a, b) => b.count * a.total - a.count * b.total || a.anchor - b.anchor);
        if (digits.length < size || !executable || !available || !candidates.length) expect(signal).toBeNull();
        else {
            const best = candidates[0];
            const tied = candidates.filter(item => item.count * best.total === best.count * item.total);
            expect(signal).toMatchObject({ anchor: tied[tied.length - 1].anchor, barrier: tied[tied.length - 1].anchor, trigger: digit });
        }
    }
});

it('loads least-successor history and uses the configured duration through settlement', async () => {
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
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, duration: 4, successorMode: 'least', random: () => 0 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: ['1HZ25V'] }, strategy: rule, journal: jest.fn(), onStop: jest.fn() });
    await session.attach();
    await new Promise(resolve => setTimeout(resolve, 0));
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(api.send).toHaveBeenCalledWith({ ticks_history: '1HZ25V', end: '99', count: 6, style: 'ticks' });
    expect(buys()).toHaveLength(1);
    expect(buys()[0].parameters).toMatchObject({ barrier: '4', contract_type: 'DIGITDIFF', duration: 4, duration_unit: 't', amount: 2 });
    await new Promise(resolve => setTimeout(resolve, 0));
    emit(tick(101, 0));
    emit(tick(102, 8));
    emit(tick(103, 4));
    emit(tick(104, 0));
    expect(buys()).toHaveLength(1);
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 80, status: 'lost', profit: '-2', sell_price: '0' } });
    expect(buys()).toHaveLength(1);
    emit(tick(105, 4));
    expect(buys()).toHaveLength(2);
    expect(buys()[1].parameters).toMatchObject({ barrier: '4', contract_type: 'DIGITDIFF', duration: 4, duration_unit: 't', amount: 2 });
    await new Promise(resolve => setTimeout(resolve, 0));
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 81, status: 'won', profit: '0.18', sell_price: '2.18' } });
    session.stop();
});

it('updates all transition rows within the rolling window, including busy ticks and ties', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, random: () => 0.99 });
    const state = rule.createDetector();
    const tick = (digit, epoch, live = false, available = true) => rule.evaluate(state, digit, {}, '1HZ25V', epoch, live, available);
    [4, 7, 4, 7, 4, 8].forEach((digit, index) => tick(digit, index + 1));
    expect(tick(4, 7, true)).toMatchObject({ anchor: 8, trigger: 4, barrier: 8, duration: 1, contractType: 'DIGITDIFF' });
    expect(state.matrix[4][7]).toBe(1);
    expect(state.matrix[4][8]).toBe(1);
    tick(8, 8, true, false);
    tick(4, 9, true, false);
    expect(tick(4, 9, true)).toBeNull();
    expect(tick(4, 10, true)).toMatchObject({ anchor: 8, trigger: 4, barrier: 8 });
    expect(state.digits).toEqual([4, 8, 4, 8, 4, 4]);
    expect(state.matrix[4][4]).toBe(1);
});

it('skips a tick that is not a most-frequent successor of any anchor', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: 'R_25', windowSize: 6, random: () => 0 });
    const state = rule.createDetector();
    [2, 1, 2, 1, 2, 1].forEach((digit, index) => rule.evaluate(state, digit, {}, 'R_25', index + 1, false, true));
    expect(rule.evaluate(state, 9, {}, 'R_25', 7, true, true)).toBeNull();
});

it('permits identical anchor and successor digits and validates window sizes', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: 'R_25', windowSize: 3, random: () => 0 });
    const same = rule.createDetector();
    [4, 4, 4].forEach((digit, index) => rule.evaluate(same, digit, {}, 'R_25', index + 1, false, true));
    expect(rule.evaluate(same, 4, {}, 'R_25', 4, true, true).barrier).toBe(4);
    expect(() => createAnchorTransitionMatrixStrategy({ symbol: 'R_25', windowSize: 1001 })).toThrow();
});

it('trades the anchor of the incoming most-frequent successor, irrespective of the preceding digit', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: 'R_25', windowSize: 8, random: () => 0 });
    const state = rule.createDetector();
    [4, 7, 4, 7, 4, 7, 8, 8].forEach((digit, index) => rule.evaluate(state, digit, {}, 'R_25', index + 1, false, true));
    const signal = rule.evaluate(state, 7, {}, 'R_25', 9, true, true);
    expect(signal).toMatchObject({ anchor: 4, trigger: 7, barrier: 4, contractType: 'DIGITDIFF', duration: 1 });
});

it('selects the highest conditional transition percentage, not the highest raw count', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: 'R_25', windowSize: 4, random: () => 0 });
    const state = rule.createDetector();
    state.digits = [3, 5, 9];
    state.matrix[4][7] = 5;
    state.matrix[4][2] = 5;
    state.matrix[1][7] = 4;
    state.matrix[1][2] = 1;
    state.matrix[9][0] = 3;
    expect(rule.evaluate(state, 7, {}, 'R_25', 10, true, true)).toMatchObject({ anchor: 1, barrier: 1, trigger: 7 });
});

it.each([[0, 1], [0.999, 4]])('randomly resolves equal conditional percentages, including tied successors: %s', (pick, expected) => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: 'R_25', windowSize: 4, random: () => pick });
    const state = rule.createDetector();
    state.digits = [3, 5, 9];
    state.matrix[1][7] = 2;
    state.matrix[1][2] = 2;
    state.matrix[4][7] = 3;
    state.matrix[4][2] = 3;
    state.matrix[9][0] = 3;
    expect(rule.evaluate(state, 7, {}, 'R_25', 10, true, true)).toMatchObject({ anchor: expected, barrier: expected, trigger: 7 });
});

it('uses the updated rolling matrix and excludes empty rows and stale or busy ticks', () => {
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, random: () => 0 });
    const state = rule.createDetector();
    [4, 7, 4, 7, 4, 8].forEach((digit, i) => rule.evaluate(state, digit, {}, '1HZ25V', i + 1, false, true));
    const signal = rule.evaluate(state, 7, {}, '1HZ25V', 7, true, true);
    expect(signal).toMatchObject({ anchor: 8, barrier: 8, trigger: 7 });
    expect(state.digits).toEqual([7, 4, 7, 4, 8, 7]);
    expect(rule.evaluate(state, 4, {}, '1HZ25V', 8, true, false)).toBeNull();
    expect(rule.evaluate(state, 7, {}, '1HZ25V', 9, false, true)).toBeNull();
    expect(rule.evaluate(state, 7, {}, '1HZ25V', 9, true, true)).toBeNull();
    expect(state.digits).toEqual([7, 4, 8, 7, 4, 7]);
});

it('loads history, submits Differs with the configured duration, and keeps updating during a contract', async () => {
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
    const rule = createAnchorTransitionMatrixStrategy({ symbol: '1HZ25V', windowSize: 6, duration: 3, random: () => 0.99 });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'CR123', account: 'CR123', currency: 'USD',
        settings: { stake: 2, symbols: ['1HZ25V'] }, strategy: rule, journal: jest.fn(), onStop: jest.fn() });
    await session.attach();
    await new Promise(resolve => setTimeout(resolve, 0));
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(api.send).toHaveBeenCalledWith({ ticks_history: '1HZ25V', end: '99', count: 6, style: 'ticks' });
    expect(buys()[0].parameters).toMatchObject({ barrier: '8', contract_type: 'DIGITDIFF', duration: 3, duration_unit: 't', amount: 2 });
    emit(tick(101, 8));
    emit(tick(102, 4));
    expect(buys()).toHaveLength(1);
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 77, status: 'lost', profit: '-2', sell_price: '0' } });
    emit(tick(103, 4));
    expect(buys()).toHaveLength(2);
    expect(buys()[1].parameters).toMatchObject({ barrier: '8', duration: 3, duration_unit: 't', amount: 2 });
    await new Promise(resolve => setTimeout(resolve, 0));
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 78, status: 'won', profit: '0.2', sell_price: '2.2' } });
    session.stop();
});
