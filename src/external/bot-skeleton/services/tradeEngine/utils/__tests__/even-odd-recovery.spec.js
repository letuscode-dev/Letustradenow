import { createEvenOddRecoveryStrategy } from '../even-odd-recovery';
import { createMirrorBotSession } from '../mirror-bot-session';

const round = value => Math.round(value * 100) / 100;
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('identifies the parity contract in both purchase and settlement journal messages', () => {
    const strategy = createEvenOddRecoveryStrategy({ symbol: '1HZ25V' });
    const signal = { contractType: 'DIGITODD', symbol: '1HZ25V' };
    for (const type of ['purchase', 'settlement']) {
        const message = strategy.formatJournal({ type, signal }, 'USD').message;
        expect(message).toContain('Contract: Odd');
        expect(message).not.toContain('barrier: unavailable');
        expect(message).not.toContain('Barrier: unavailable');
    }
});

it('matches parity on the selected market before, during, and after recovery', () => {
    const strategy = createEvenOddRecoveryStrategy({ symbol: '1HZ25V', payoutPercent: 90 });
    const risk = strategy.createRisk({ stake: 1, maxLosses: 5, profitThreshold: 10 });
    const detector = strategy.createDetector();
    expect(strategy.evaluate(detector, 3, risk, '1HZ25V')).toMatchObject({ contractType: 'DIGITODD', lastDigit: 3 });
    expect(strategy.evaluate(detector, 2, risk, '1HZ25V')).toMatchObject({ contractType: 'DIGITEVEN', lastDigit: 2 });
    expect(strategy.evaluate(detector, 3, risk, 'R_10')).toBeNull();
    expect(strategy.evaluate(detector, 3, risk, '1HZ25V', 1, false)).toBeNull();
    expect(strategy.evaluate(detector, 3, risk, '1HZ25V', 1, true, false)).toBeNull();
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 1, stake: 1.11 });
    expect(strategy.evaluate(detector, 2, risk, '1HZ25V').contractType).toBe('DIGITEVEN');
    expect(strategy.evaluate(detector, 3, risk, 'R_10')).toBeNull();
    strategy.applySettlement(risk, { result: 'won', profit: 0.5 }, round);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 0.5, stake: 1 });
    strategy.applySettlement(risk, { result: 'won', profit: 0.5 }, round);
    expect(risk).toMatchObject({ recovery: false, totalLoss: 0, stake: 1 });
    expect(strategy.evaluate(detector, 3, risk, '1HZ25V').contractType).toBe('DIGITODD');
});

it('submits parity contracts and recovery on the selected feed without overlapping trades', async () => {
    const listeners = new Set();
    let nextId = 0;
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(100, 4);
            if (request.buy) return { buy: { contract_id: ++nextId, buy_price: request.price } };
            return {};
        }),
    };
    const emit = data => listeners.forEach(listener => listener({ data }));
    const settle = (id, result, profit, sellPrice) => emit({ msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id: id, status: result, profit, sell_price: sellPrice } });
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ25V'] },
        strategy: createEvenOddRecoveryStrategy({ symbol: '1HZ25V', payoutPercent: 90 }), journal: jest.fn(), onStop: jest.fn(), round });
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    await session.attach();
    emit(tick(101, 3));
    expect(buys()[0]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITODD', underlying_symbol: '1HZ25V', duration: 1 } });
    expect(buys()[0].parameters).not.toHaveProperty('barrier');
    emit(tick(102, 4));
    expect(buys()).toHaveLength(1);
    await flush();
    settle(1, 'lost', -1, 0);
    emit(tick(103, 2));
    expect(buys()[1]).toMatchObject({ price: 1.11, parameters: { contract_type: 'DIGITEVEN', underlying_symbol: '1HZ25V' } });
    await flush();
    settle(2, 'won', 1, 2.11);
    emit(tick(104, 5));
    expect(buys()[2]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITODD', underlying_symbol: '1HZ25V' } });
    await flush();
    settle(3, 'won', 0.9, 1.9);
    session.stop();
    expect(api.send.mock.calls.filter(([request]) => request.ticks).map(([request]) => request.ticks)).toEqual(['1HZ25V']);
});
