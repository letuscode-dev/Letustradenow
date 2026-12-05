import { createEvenOddRecoveryStrategy } from '../even-odd-recovery';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';
import { createMirrorStream } from '../mirror-stream';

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

it.each(['streamed', 'fallback'])('checks delayed settlements promptly without polling after a %s settlement', async mode => {
    jest.useFakeTimers();
    const listeners = new Set();
    let checks = 0;
    let nextId = 0;
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.proposal_open_contract) {
                checks += 1;
                return { proposal_open_contract: checks === 1 ? { contract_id: 1, status: 'open' }
                    : { contract_id: 1, status: 'lost', profit: -1, sell_price: 0 } };
            }
            if (request.ticks) return { msg_type: 'tick', subscription: { id: 'ticks' },
                tick: { symbol: '1HZ25V', epoch: 100, quote: 100.04, pip_size: 2 } };
            if (request.buy) return { buy: { contract_id: ++nextId, buy_price: request.price } };
            return {};
        }),
    };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A', currency: 'USD',
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ25V'] },
        strategy: createEvenOddRecoveryStrategy({ symbol: '1HZ25V' }), journal: jest.fn(), onStop: jest.fn(), round });
    try {
        await session.attach();
        await jest.advanceTimersByTimeAsync(0);
        expect(session.runtime.tracker.active.has('1')).toBe(true);
        if (mode === 'streamed') {
            listeners.forEach(listener => listener({ data: { msg_type: 'proposal_open_contract',
                proposal_open_contract: { contract_id: 1, status: 'lost', profit: -1, sell_price: 0 } } }));
            await jest.advanceTimersByTimeAsync(3000);
            expect(checks).toBe(0);
        } else {
            await jest.advanceTimersByTimeAsync(1499);
            expect(checks).toBe(0);
            await jest.advanceTimersByTimeAsync(1);
            expect(checks).toBe(1);
            expect(session.runtime.tracker.active.has('1')).toBe(true);
            await jest.advanceTimersByTimeAsync(1499);
            listeners.forEach(listener => listener({ data: { msg_type: 'tick', subscription: { id: 'ticks' },
                tick: { symbol: '1HZ25V', epoch: 101, quote: 100.05, pip_size: 2 } } }));
            await jest.advanceTimersByTimeAsync(1);
            expect(checks).toBe(2);
            const buys = api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
            expect(buys[1]).toMatchObject({ price: 1.11, parameters: { contract_type: 'DIGITEVEN', underlying_symbol: '1HZ25V' } });
        }
        expect(session.runtime.risk).toMatchObject({ recovery: true, totalLoss: 1, stake: 1.11 });
    } finally {
        session.stop();
        if (session.runtime.tracker.active.has('2')) {
            listeners.forEach(listener => listener({ data: { msg_type: 'proposal_open_contract',
                proposal_open_contract: { contract_id: 2, status: 'won', profit: 1, sell_price: 2.11 } } }));
        }
        jest.useRealTimers();
    }
});

it('trades the opposite parity on the selected market before, during, and after recovery', () => {
    const strategy = createEvenOddRecoveryStrategy({ symbol: '1HZ25V', payoutPercent: 90 });
    const risk = strategy.createRisk({ stake: 1, maxLosses: 5, profitThreshold: 10 });
    const detector = strategy.createDetector();
    for (let digit = 0; digit <= 9; digit++) {
        expect(strategy.evaluate(detector, digit, risk, '1HZ25V')).toMatchObject({
            contractType: digit % 2 ? 'DIGITEVEN' : 'DIGITODD', lastDigit: digit,
        });
    }
    expect(strategy.evaluate(detector, 3, risk, 'R_10')).toBeNull();
    expect(strategy.evaluate(detector, 3, risk, '1HZ25V', 1, false)).toMatchObject({ contractType: 'DIGITEVEN' });
    expect(strategy.evaluate(detector, 3, risk, '1HZ25V', 1, true, false)).toMatchObject({ contractType: 'DIGITEVEN' });
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 1, stake: 1.11 });
    expect(strategy.evaluate(detector, 2, risk, '1HZ25V').contractType).toBe('DIGITODD');
    expect(strategy.evaluate(detector, 3, risk, '1HZ25V').contractType).toBe('DIGITEVEN');
    expect(strategy.evaluate(detector, 3, risk, 'R_10')).toBeNull();
    strategy.applySettlement(risk, { result: 'won', profit: 0.5 }, round);
    expect(risk).toMatchObject({ recovery: true, totalLoss: 0.5, stake: 1 });
    strategy.applySettlement(risk, { result: 'won', profit: 0.5 }, round);
    expect(risk).toMatchObject({ recovery: false, totalLoss: 0, stake: 1 });
    expect(strategy.evaluate(detector, 3, risk, '1HZ25V').contractType).toBe('DIGITEVEN');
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
    expect(buys()[0]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITODD', underlying_symbol: '1HZ25V', duration: 1 } });
    emit(tick(101, 3));
    expect(buys()[0].parameters).not.toHaveProperty('barrier');
    emit(tick(102, 4));
    expect(buys()).toHaveLength(1);
    await flush();
    settle(1, 'lost', -1, 0);
    expect(buys()[1]).toMatchObject({ price: 1.11, parameters: { contract_type: 'DIGITODD', underlying_symbol: '1HZ25V' } });
    emit(tick(103, 5));
    await flush();
    settle(2, 'won', 1, 2.11);
    expect(buys()[2]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITEVEN', underlying_symbol: '1HZ25V' } });
    await flush();
    settle(3, 'won', 0.9, 1.9);
    session.stop();
    expect(api.send.mock.calls.filter(([request]) => request.ticks).map(([request]) => request.ticks)).toEqual(['1HZ25V']);
});

it('analyzes every busy tick and sends only the newest fresh parity immediately after settlement', async () => {
    const strategy = createEvenOddRecoveryStrategy({ symbol: '1HZ25V' });
    const evaluate = jest.spyOn(strategy, 'evaluate');
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy, buy, journal: jest.fn(), refreshContract: async () => ({}), round,
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10 } });
    runtime.tick(1, 100, true, '1HZ25V');
    runtime.tick(2, 101, true, '1HZ25V');
    runtime.tick(3, 102, true, '1HZ25V');
    expect(evaluate).toHaveBeenCalledTimes(3);
    expect(buy).toHaveBeenCalledTimes(1);
    await flush();
    runtime.settle({ contract_id: 1, status: 'lost', sell_price: 0, profit: -1 });
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 1.11, symbol: '1HZ25V' });
});

it('does not trade a busy tick after it becomes stale or after a disconnect', async () => {
    let now = 1000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    try {
        let id = 0;
        const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
        const runtime = createMirrorRuntime({ strategy: createEvenOddRecoveryStrategy({ symbol: '1HZ25V' }), buy,
            journal: jest.fn(), refreshContract: async () => ({}), round,
            settings: { stake: 1, maxLosses: 5, profitThreshold: 10 } });
        runtime.tick(1, 100, true, '1HZ25V');
        now += 500;
        runtime.tick(2, 101, true, '1HZ25V', 1000);
        await flush();
        now += 500;
        runtime.settle({ contract_id: 1, status: 'lost', sell_price: 0, profit: -1 });
        expect(buy).toHaveBeenCalledTimes(1);
        runtime.tick(3, 102, true, '1HZ25V');
        runtime.tick(4, 103, true, '1HZ25V');
        await flush();
        runtime.pauseExecution();
        runtime.settle({ contract_id: 2, status: 'won', sell_price: 2.11, profit: 1 });
        runtime.resumeExecution();
        expect(buy).toHaveBeenCalledTimes(2);
    } finally {
        clock.mockRestore();
    }
});

it('uses the newest busy tick after a settlement arrives before the buy confirmation', async () => {
    let confirm;
    const buy = jest.fn()
        .mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }))
        .mockImplementationOnce(async order => ({ buy: { contract_id: 2, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createEvenOddRecoveryStrategy({ symbol: '1HZ25V' }), buy,
        journal: jest.fn(), refreshContract: async () => ({}), round,
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10 } });
    runtime.tick(1, 100, true, '1HZ25V');
    runtime.tick(4, 101, true, '1HZ25V');
    runtime.settle({ contract_id: 1, status: 'lost', sell_price: 0, profit: -1 });
    expect(buy).toHaveBeenCalledTimes(1);
    confirm({ buy: { contract_id: 1, buy_price: 1 } });
    await flush();
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITODD', stake: 1.11, symbol: '1HZ25V' });
});

it('stops at the profit target before executing a buffered busy tick', async () => {
    const buy = jest.fn(async order => ({ buy: { contract_id: 1, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createEvenOddRecoveryStrategy({ symbol: '1HZ25V' }), buy,
        journal: jest.fn(), refreshContract: async () => ({}), round,
        settings: { stake: 1, maxLosses: 5, profitThreshold: 1 } });
    runtime.tick(1, 100, true, '1HZ25V');
    runtime.tick(2, 101, true, '1HZ25V');
    await flush();
    runtime.settle({ contract_id: 1, status: 'won', sell_price: 2, profit: 1 });
    expect(buy).toHaveBeenCalledTimes(1);
    expect(runtime.isEnabled()).toBe(false);
});

it('discards a busy tick if a later tick reveals a gap, then trades the restored latest tick', async () => {
    let restore;
    let id = 0;
    const buy = jest.fn(async order => ({ buy: { contract_id: ++id, buy_price: order.stake } }));
    const runtime = createMirrorRuntime({ strategy: createEvenOddRecoveryStrategy({ symbol: '1HZ25V' }), buy,
        journal: jest.fn(), refreshContract: async () => ({}), round,
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10 } });
    const stream = createMirrorStream({ runtime: { ...runtime,
        tick: (digit, epoch, live) => runtime.tick(digit, epoch, live, '1HZ25V') },
        history: () => new Promise(resolve => { restore = resolve; }), journal: jest.fn() });
    stream.ingest({ epoch: 100, digit: 1 });
    stream.ingest({ epoch: 101, digit: 2 });
    await flush();
    stream.ingest({ epoch: 103, digit: 5 });
    await Promise.resolve();
    runtime.settle({ contract_id: 1, status: 'lost', sell_price: 0, profit: -1 });
    expect(buy).toHaveBeenCalledTimes(1);
    restore([{ epoch: 102, digit: 4 }]);
    await stream.whenReady();
    expect(buy).toHaveBeenCalledTimes(2);
    expect(buy.mock.calls[1][0]).toMatchObject({ contractType: 'DIGITEVEN', stake: 1.11 });
});
