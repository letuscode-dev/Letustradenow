import { createSwiftOddStrategy } from '../swift-odd-over-under';
import { createMirrorBotSession } from '../mirror-bot-session';
import { createMirrorRuntime } from '../mirror-runtime';

const makeStrategy = (side = 'OVER', prediction = 2, payoutPercent = 40) =>
    createSwiftOddStrategy({ side, prediction, payoutPercent });

it('signals each odd last digit and ignores even digits for both sides', () => {
    for (const [side, contractType, barrier] of [['OVER', 'DIGITOVER', 2], ['UNDER', 'DIGITUNDER', 7]]) {
        const strategy = makeStrategy(side, barrier);
        const detector = strategy.createDetector();
        for (let digit = 0; digit < 10; digit++) {
            const signal = strategy.evaluate(detector, digit);
            if (digit % 2) expect(signal).toMatchObject({ contractType, barrier, lastDigit: digit });
            else expect(signal).toBeNull();
        }
    }
});

it('uses the configured net payout for recovery and accounts for partial recovery', () => {
    const strategy = makeStrategy();
    const risk = strategy.createRisk({ stake: 1, maxLosses: 3, profitThreshold: 10 });
    const round = value => Math.round(value * 100) / 100;
    strategy.applySettlement(risk, { result: 'lost', profit: -1 }, round);
    expect(risk.stake).toBe(2.5);
    strategy.applySettlement(risk, { result: 'won', profit: 0.5 }, round);
    expect(risk.totalLoss).toBe(0.5);
    expect(risk.stake).toBe(1.25);
    strategy.applySettlement(risk, { result: 'won', profit: 0.5 }, round);
    expect(risk.stake).toBe(1);
});

it('rejects invalid configuration before trading', () => {
    expect(() => makeStrategy('UNDER', 0)).toThrow();
    expect(() => makeStrategy('OVER', 9)).toThrow();
    expect(() => makeStrategy('OTHER', 2)).toThrow();
    expect(() => makeStrategy('OVER', 2, 0)).toThrow();
    for (const invalid of [null, '', '   ', false, true]) {
        expect(() => makeStrategy('OVER', invalid)).toThrow();
        expect(() => makeStrategy('OVER', 2, invalid)).toThrow();
    }
});

it('rejects payout values that would overflow the first recovery stake before trading', () => {
    expect(() => makeStrategy('OVER', 2, 1e-320).createRisk({ stake: 1, maxLosses: 5, profitThreshold: 10 }))
        .toThrow('invalid recovery stake');
});

it('logs the submitted side, market and trigger without treating the request as confirmed', () => {
    const notice = makeStrategy().formatJournal({ type: 'signal', status: 'submitted', symbol: '1HZ75V',
        lastDigit: 3, barrier: 2, stake: 1 }, 'USD');
    expect(notice.message).toContain('BUY REQUEST SENT — awaiting confirmation');
    expect(notice.message).toContain('Market: 1HZ75V');
    expect(notice.message).toContain('Last digit: 3');
    expect(notice.message).toContain('OVER 2');
    expect(notice.message).toContain('Stake: 1 USD');
});

it('stops after the fifth consecutive confirmed loss', () => {
    const strategy = makeStrategy();
    const risk = strategy.createRisk({ stake: 1, maxLosses: 5, profitThreshold: 10 });
    const round = value => Math.round(value * 100) / 100;
    for (let count = 1; count <= 5; count++) {
        strategy.applySettlement(risk, { result: 'lost', profit: -risk.stake }, round);
        expect(risk.inARow).toBe(count);
        expect(risk.stopped).toBe(count === 5);
    }
    expect(risk.stopReason).toBe('Maximum consecutive losses reached');
});

it('sends an eligible buy synchronously before journal work and does not queue busy ticks', async () => {
    const events = [];
    let confirm;
    const runtime = createMirrorRuntime({
        settings: { stake: 1, maxLosses: 5, profitThreshold: 10, symbols: ['1HZ75V'] },
        strategy: makeStrategy(),
        buy: order => { events.push(['buy', order]); return new Promise(resolve => { confirm = resolve; }); },
        journal: event => events.push(['journal', event.type]),
        refreshContract: async () => ({}), round: value => value,
    });
    runtime.tick(2, 1, true, '1HZ75V');
    expect(events).toHaveLength(0);
    runtime.tick(3, 2, true, '1HZ75V');
    expect(events[0]).toEqual(['buy', { barrier: 2, stake: 1, symbol: '1HZ75V', contractType: 'DIGITOVER' }]);
    runtime.tick(5, 3, true, '1HZ75V');
    expect(runtime.queuedSignals()).toBe(0);
    confirm({ buy: { contract_id: 1, buy_price: 1 } });
    await new Promise(resolve => setTimeout(resolve, 0));
    runtime.settle({ contract_id: 1, status: 'lost', sell_price: 0, profit: -1 });
    events.length = 0;
    runtime.tick(7, 4, true, '1HZ75V');
    expect(events[0]).toEqual(['buy', { barrier: 2, stake: 2.5, symbol: '1HZ75V', contractType: 'DIGITOVER' }]);
    runtime.stop('test complete');
    confirm({ buy: { contract_id: 2, buy_price: 2.5 } });
    await new Promise(resolve => setTimeout(resolve, 0));
});

it.each([
    ['OVER', 2, 'DIGITOVER', 'VRTC123'], ['OVER', 2, 'DIGITOVER', 'CR123'],
    ['UNDER', 7, 'DIGITUNDER', 'VRTC123'], ['UNDER', 7, 'DIGITUNDER', 'CR123'],
])(
    'sends a one-tick %s contract for %s only on an odd tick and waits for settlement',
    async (side, prediction, contractType, account) => {
        const listeners = new Set();
        let contractId = 0;
        const api = {
            connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
            onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
            send: jest.fn(async request => {
                if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
                if (request.ticks) return { msg_type: 'tick', subscription: { id: 'ticks' },
                    tick: { symbol: '1HZ75V', epoch: 100, quote: 100.02, pip_size: 2 } };
                if (request.buy) return { buy: { contract_id: ++contractId, buy_price: request.price } };
                return {};
            }),
        };
        const emit = data => listeners.forEach(listener => listener({ data }));
        const session = createMirrorBotSession({ getApi: () => api, getAccount: () => account, account,
            currency: 'USD', settings: { stake: 1, maxLosses: 2, profitThreshold: 10, symbols: ['1HZ75V'] },
            strategy: makeStrategy(side, prediction), journal: jest.fn(), onStop: jest.fn(), round: n => n });
        await session.attach();
        const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
        expect(buys()).toHaveLength(0);
        const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
            tick: { symbol: '1HZ75V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
        emit(tick(101, 3));
        expect(buys()[0].parameters).toMatchObject({ contract_type: contractType, barrier: String(prediction), duration: 1, duration_unit: 't' });
        emit(tick(102, 5));
        expect(buys()).toHaveLength(1);
        await new Promise(resolve => setTimeout(resolve, 0));
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -1 } });
        emit(tick(103, 7));
        expect(buys()[1]).toMatchObject({ price: 2.5, parameters: { contract_type: contractType, barrier: String(prediction) } });
        await new Promise(resolve => setTimeout(resolve, 0));
        emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', sell_price: 3.5, profit: 1 } });
        session.stop();
    }
);

it('analyses a buffered odd tick without buying after a newer even tick has arrived', async () => {
    const listeners = new Set();
    let finishSubscription;
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ75V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(request => {
            if (request.proposal_open_contract && request.subscribe) return Promise.resolve({ subscription: { id: 'contracts' } });
            if (request.ticks) return new Promise(resolve => { finishSubscription = resolve; });
            return Promise.resolve({});
        }),
    };
    const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'VRTC123', account: 'VRTC123',
        currency: 'USD', settings: { stake: 1, maxLosses: 2, profitThreshold: 10, symbols: ['1HZ75V'] },
        strategy: makeStrategy(), journal: jest.fn(), onStop: jest.fn(), round: n => n });
    const attaching = session.attach();
    await new Promise(resolve => setTimeout(resolve, 0));
    listeners.forEach(listener => listener({ data: tick(101, 3) }));
    listeners.forEach(listener => listener({ data: tick(102, 4) }));
    finishSubscription(tick(100, 2));
    await attaching;
    expect(session.runtime.signals).toHaveLength(1);
    expect(session.runtime.signals[0]).toMatchObject({ lastDigit: 3, status: 'restricted' });
    expect(api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
    session.stop();
});
