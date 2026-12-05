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
    await flush();
    expect(buys()[0]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITDIFF', barrier: '7', underlying_symbol: '1HZ75V', duration: 1 } });
    settle(1, 'lost', -1, 0);
    emit(tick('1HZ75V', 101, 5));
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
    emit(tick('1HZ75V', 102, 1));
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
    await flush();
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', profit: 0.1, sell_price: 1.1 } });
    emit(tick('frxEURUSD', 100, 5));
    const buys = api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(buys).toHaveLength(2);
    expect(buys[1].parameters).toMatchObject({ contract_type: 'DIGITDIFF', underlying_symbol: 'frxEURUSD' });
    expect(api.send.mock.calls.some(([request]) => request.ticks_history)).toBe(false);
    await flush();
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', profit: 0.1, sell_price: 1.1 } });
    session.stop();
});
