import { createRandomDiffersParityStrategy } from '../random-differs-parity';
import { createMirrorBotSession } from '../mirror-bot-session';

const round = value => Math.round(value * 100) / 100;
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const create = (symbol = '1HZ75V', payoutPercent = 90, random = () => 0.7) =>
    createRandomDiffersParityStrategy({ symbol, payoutPercent, random });

it('uses random digits only on the selected market and matching parity only on R_10 in recovery', () => {
    const random = jest.fn(() => 0.7);
    const strategy = create('1HZ75V', 90, random);
    const risk = strategy.createRisk({ stake: 1, maxLosses: 5, profitThreshold: 10 });
    const detector = strategy.createDetector();
    expect(strategy.evaluate(detector, 3, risk, 'R_10')).toBeNull();
    expect(strategy.evaluate(detector, 3, risk, '1HZ75V', 1, false, true)).toBeNull();
    expect(strategy.evaluate(detector, 3, risk, '1HZ75V', 1, true, false)).toBeNull();
    expect(random).not.toHaveBeenCalled();
    expect(strategy.evaluate(detector, 3, risk, '1HZ75V')).toMatchObject({ contractType: 'DIGITDIFF', barrier: 7 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 1, stake: 1.11 });
    expect(strategy.evaluate(detector, 3, risk, '1HZ75V')).toBeNull();
    expect(strategy.evaluate(detector, 3, risk, 'R_10')).toMatchObject({ contractType: 'DIGITODD', lastDigit: 3 });
    expect(strategy.evaluate(detector, 4, risk, 'R_10')).toMatchObject({ contractType: 'DIGITEVEN', lastDigit: 4 });
    strategy.applySettlement(risk, { result: 'won', profit: 0.5 }, round);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 0.5, stake: 1 });
    strategy.applySettlement(risk, { result: 'won', profit: 0.5 }, round);
    expect(risk).toMatchObject({ recovery: false, totalLoss: 0, stake: 1 });
    expect(strategy.evaluate(detector, 3, risk, '1HZ75V')).toMatchObject({ contractType: 'DIGITDIFF', barrier: 7 });
});

it('supports R_10 as both the selected market and the recovery market', () => {
    const strategy = create('R_10');
    const risk = strategy.createRisk({ stake: 1, maxLosses: 5, profitThreshold: 10 });
    const detector = strategy.createDetector();
    expect(strategy.evaluate(detector, 2, risk, 'R_10').contractType).toBe('DIGITDIFF');
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(strategy.evaluate(detector, 2, risk, 'R_10').contractType).toBe('DIGITEVEN');
    expect(strategy.evaluate(detector, 3, risk, 'R_10').contractType).toBe('DIGITODD');
});

it('covers all random digits and does not assume fixed intervals for other selected markets', () => {
    const strategy = create('frxEURUSD', 90, jest.fn().mockReturnValueOnce(0).mockReturnValueOnce(0.999999));
    const risk = strategy.createRisk({ stake: 1, maxLosses: 5, profitThreshold: 10 });
    const detector = strategy.createDetector();
    expect(strategy.evaluate(detector, 5, risk, 'frxEURUSD').barrier).toBe(0);
    expect(strategy.evaluate(detector, 5, risk, 'frxEURUSD').barrier).toBe(9);
    expect(strategy.tickInterval('frxEURUSD')).toBeNull();
    expect(strategy.tickInterval('1HZ75V')).toBe(1);
    expect(strategy.tickInterval('R_10')).toBe(2);
});

it('validates settings and stops at the consecutive loss limit', () => {
    for (const invalid of [null, '', '  ', 0, -1, false, Infinity]) expect(() => create('1HZ75V', invalid)).toThrow();
    expect(() => create('')).toThrow('Select a market');
    expect(() => create('1HZ75V', 1e-320).createRisk({ stake: 1, maxLosses: 5, profitThreshold: 10 })).toThrow('invalid recovery stake');
    const strategy = create();
    const risk = strategy.createRisk({ stake: 1, maxLosses: 2, profitThreshold: 10 });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk.stopped).toBe(false);
    strategy.applySettlement(risk, { result: 'lost', profit: -1.11 }, round);
    expect(risk.stopReason).toBe('Maximum consecutive losses reached');
});

it('waits for both market feeds before starting Differs trades', async () => {
    const listeners = new Set();
    let releaseRecovery;
    const tick = (symbol, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${symbol}` },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(request => {
            if (request.proposal_open_contract && request.subscribe) return Promise.resolve({ subscription: { id: 'contracts' } });
            if (request.ticks === 'R_10') return new Promise(resolve => { releaseRecovery = () => resolve(tick('R_10', 200, 2)); });
            if (request.ticks) return Promise.resolve(tick(request.ticks, 100, 4));
            if (request.buy) return Promise.resolve({ buy: { contract_id: 1, buy_price: request.price } });
            return Promise.resolve({});
        }),
    };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ75V', 'R_10'] },
        strategy: create(), journal: jest.fn(), onStop: jest.fn(), round });
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    const attaching = session.attach();
    await flush();
    expect(releaseRecovery).toBeDefined();
    expect(buys()).toHaveLength(0);
    releaseRecovery();
    await attaching;
    expect(buys()).toHaveLength(0);
    listeners.forEach(listener => listener({ data: tick('1HZ75V', 101, 3) }));
    expect(buys()).toHaveLength(1);
    await flush();
    listeners.forEach(listener => listener({ data: { msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id: 1, status: 'won', profit: 0.1, sell_price: 1.1 } } }));
    session.stop();
});

it('waits for the recovery feed first tick when reusing an unidentified subscription', async () => {
    const listeners = new Set();
    const tick = (symbol, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${symbol}` },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks === 'R_10') return { error: { code: 'AlreadySubscribed' } };
            if (request.ticks) return tick(request.ticks, 100, 4);
            if (request.buy) return { buy: { contract_id: 1, buy_price: request.price } };
            return {};
        }),
    };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ75V', 'R_10'] },
        strategy: create(), journal: jest.fn(), onStop: jest.fn(), round });
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    const emit = data => listeners.forEach(listener => listener({ data }));
    const attaching = session.attach();
    await flush();
    emit(tick('1HZ75V', 101, 3));
    expect(buys()).toHaveLength(0);
    emit(tick('R_10', 200, 3));
    await attaching;
    expect(buys()).toHaveLength(0);
    emit(tick('1HZ75V', 102, 5));
    expect(buys()).toHaveLength(1);
    await flush();
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: 0.1, sell_price: 1.1 } });
    session.stop();
});

it('can stop while waiting for the recovery feed first tick', async () => {
    const listeners = new Set();
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks === 'R_10') return { error: { code: 'AlreadySubscribed' } };
            if (request.ticks) return { msg_type: 'tick', subscription: { id: 'ticks' },
                tick: { symbol: '1HZ75V', epoch: 100, quote: 100.04, pip_size: 2 } };
            return {};
        }),
    };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ75V', 'R_10'] },
        strategy: create(), journal: jest.fn(), onStop: jest.fn(), round });
    const attaching = session.attach();
    await flush();
    session.stop();
    await attaching;
    expect(session.isCleaned()).toBe(true);
    expect(api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
});

it('stops immediately when authorization switches to another account on the same connection', async () => {
    const listeners = new Set();
    let account = 'VRTC123';
    const tick = (symbol, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${symbol}` },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(request.ticks, request.ticks === 'R_10' ? 200 : 100, 4);
            return {};
        }),
    };
    const onStop = jest.fn();
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => account, account, currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ75V', 'R_10'] },
        strategy: create(), journal: jest.fn(), onStop, round });
    await session.attach();
    account = 'CR123';
    await session.attach();
    expect(onStop).toHaveBeenCalledWith('The active account changed');
    listeners.forEach(listener => listener({ data: tick('1HZ75V', 101, 3) }));
    expect(api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
});

it('reconciles an open Differs contract after switching back to its original account without buying again', async () => {
    const listeners = new Set();
    let account = 'VRTC123';
    let settled = false;
    const tick = (symbol, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${symbol}` },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.proposal_open_contract) return { proposal_open_contract: settled
                ? { contract_id: 1, status: 'lost', profit: -1, sell_price: 0 }
                : { contract_id: 1, status: 'open' } };
            if (request.ticks) return tick(request.ticks, request.ticks === 'R_10' ? 200 : 100, 4);
            if (request.buy) return { buy: { contract_id: 1, buy_price: request.price } };
            return {};
        }),
    };
    const onStop = jest.fn();
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => account, account, currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ75V', 'R_10'] },
        strategy: create(), journal: jest.fn(), onStop, round });
    const emit = data => listeners.forEach(listener => listener({ data }));
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    await session.attach();
    emit(tick('1HZ75V', 101, 3));
    await flush();
    expect(session.runtime.tracker.active.has('1')).toBe(true);
    account = 'CR123';
    await session.attach();
    await flush();
    expect(onStop).toHaveBeenCalledWith('The active account changed');
    account = 'VRTC123';
    settled = true;
    await session.attach();
    expect(session.runtime.risk).toMatchObject({ totalLoss: 1, recovery: true });
    expect(session.runtime.tracker.active.size).toBe(0);
    expect(session.isCleaned()).toBe(true);
    expect(buys()).toHaveLength(1);
});

it('restores live settlement monitoring when the original account returns with the contract still open', async () => {
    const listeners = new Set();
    let account = 'VRTC123';
    let restored = false;
    const tick = (symbol, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${symbol}` },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.proposal_open_contract) return { proposal_open_contract: { contract_id: 1, status: 'open' } };
            if (request.ticks) return request.ticks === 'R_10' ? tick('R_10', 200, 4) :
                (restored ? tick('1HZ75V', 101, 3) : tick('1HZ75V', 100, 4));
            if (request.buy) return { buy: { contract_id: 1, buy_price: request.price } };
            return {};
        }),
    };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => account, account, currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ75V', 'R_10'] },
        strategy: create(), journal: jest.fn(), onStop: jest.fn(), round });
    const emit = data => listeners.forEach(listener => listener({ data }));
    const subscriptions = () => api.send.mock.calls.filter(([request]) => request.proposal_open_contract && request.subscribe).length;
    await session.attach();
    emit(tick('1HZ75V', 101, 3));
    await flush();
    expect(session.runtime.tracker.active.has('1')).toBe(true);
    account = 'CR123';
    await session.attach();
    await flush();
    account = 'VRTC123';
    restored = true;
    await session.attach();
    expect(subscriptions()).toBe(2);
    expect(session.runtime.tracker.active.has('1')).toBe(true);
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', profit: -1, sell_price: 0 } });
    expect(session.runtime.risk).toMatchObject({ totalLoss: 1, recovery: true });
    expect(session.isCleaned()).toBe(true);
    expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
});

it('reconciles a trade and restores both feeds when the API socket changes without a close event', async () => {
    const oldListeners = new Set();
    const newListeners = new Set();
    let nextId = 0;
    const oldConnection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    const newConnection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    const tick = (symbol, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${symbol}` },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = {
        connection: oldConnection,
        onMessage: () => {
            const listeners = api.connection === oldConnection ? oldListeners : newListeners;
            return { subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } };
        },
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.proposal_open_contract) return { proposal_open_contract: { contract_id: 1, status: 'lost', profit: -1, sell_price: 0 } };
            if (request.ticks) {
                if (request.ticks === 'R_10') return tick('R_10', 200, 4);
                return api.connection === oldConnection ? tick('1HZ75V', 100, 4) : tick('1HZ75V', 101, 3);
            }
            if (request.buy) return { buy: { contract_id: ++nextId, buy_price: request.price } };
            return {};
        }),
    };
    const emit = (listeners, data) => listeners.forEach(listener => listener({ data }));
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ75V', 'R_10'] },
        strategy: create(), journal: jest.fn(), onStop: jest.fn(), round });
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    await session.attach();
    emit(oldListeners, tick('1HZ75V', 101, 3));
    await flush();
    expect(session.runtime.tracker.active.has('1')).toBe(true);
    api.connection = newConnection;
    await session.attach();
    expect(oldListeners.size).toBe(0);
    expect(session.runtime.risk).toMatchObject({ recovery: true, totalLoss: 1 });
    expect(buys()).toHaveLength(1);
    emit(newListeners, tick('R_10', 202, 3));
    expect(buys()[1]).toMatchObject({ price: 1.11, parameters: { contract_type: 'DIGITODD', underlying_symbol: 'R_10' } });
    await flush();
    emit(newListeners, { msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id: 2, status: 'won', profit: 1, sell_price: 2.11 } });
    session.stop();
});

it('submits the correct contracts and returns to the selected market after recovery', async () => {
    const listeners = new Set();
    let nextId = 0;
    const tick = (symbol, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${symbol}` },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(request.ticks, request.ticks === 'R_10' ? 200 : 100, 4);
            if (request.buy) return { buy: { contract_id: ++nextId, buy_price: request.price } };
            return {};
        }),
    };
    const emit = data => listeners.forEach(listener => listener({ data }));
    const settle = (id, result, profit, sellPrice) => emit({ msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id: id, status: result, profit, sell_price: sellPrice } });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ75V', 'R_10'] },
        strategy: create(), journal: jest.fn(), onStop: jest.fn(), round });
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    await session.attach();
    emit(tick('1HZ75V', 101, 4));
    await flush();
    expect(buys()[0]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITDIFF', barrier: '7', underlying_symbol: '1HZ75V', duration: 1 } });
    settle(1, 'lost', -1, 0);
    emit(tick('1HZ75V', 102, 5));
    expect(buys()).toHaveLength(1);
    emit(tick('R_10', 202, 3));
    expect(buys()[1]).toMatchObject({ price: 1.11, parameters: { contract_type: 'DIGITODD', underlying_symbol: 'R_10', duration: 1 } });
    expect(buys()[1].parameters).not.toHaveProperty('barrier');
    await flush();
    settle(2, 'lost', -1.11, 0);
    emit(tick('R_10', 204, 2));
    expect(buys()[2]).toMatchObject({ price: 2.34, parameters: { contract_type: 'DIGITEVEN', underlying_symbol: 'R_10' } });
    await flush();
    settle(3, 'won', 0.9, 3.24);
    expect(session.runtime.risk.recovery).toBe(true);
    emit(tick('R_10', 206, 9));
    expect(buys()[3]).toMatchObject({ price: 1.34, parameters: { contract_type: 'DIGITODD', underlying_symbol: 'R_10' } });
    await flush();
    settle(4, 'won', 1.21, 2.55);
    expect(session.runtime.risk.recovery).toBe(false);
    emit(tick('1HZ75V', 103, 1));
    expect(buys()[4]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITDIFF', barrier: '7', underlying_symbol: '1HZ75V' } });
    await flush();
    settle(5, 'won', 0.1, 1.1);
    session.stop();
});

it('accepts same-second ticks on a selected irregular market without inventing a gap', async () => {
    const listeners = new Set();
    let nextId = 0;
    const tick = (symbol, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `ticks-${symbol}` },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(request.ticks, request.ticks === 'R_10' ? 200 : 100, 4);
            if (request.buy) return { buy: { contract_id: ++nextId, buy_price: request.price } };
            return {};
        }),
    };
    const emit = data => listeners.forEach(listener => listener({ data }));
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['frxEURUSD', 'R_10'] },
        strategy: create('frxEURUSD'), journal: jest.fn(), onStop: jest.fn(), round });
    await session.attach();
    emit(tick('frxEURUSD', 100, 5));
    await flush();
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: 0.1, sell_price: 1.1 } });
    emit(tick('frxEURUSD', 100, 7));
    const buys = api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(2);
    expect(buys[1].parameters).toMatchObject({ contract_type: 'DIGITDIFF', underlying_symbol: 'frxEURUSD' });
    expect(api.send.mock.calls.some(([request]) => request.ticks_history)).toBe(false);
    await flush();
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', profit: 0.1, sell_price: 1.1 } });
    session.stop();
});
