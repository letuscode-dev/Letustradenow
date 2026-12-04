import { createSwiftOddStrategy } from '../swift-odd-over-under';
import { createMirrorBotSession } from '../mirror-bot-session';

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
});

it.each([['OVER', 2, 'DIGITOVER'], ['UNDER', 7, 'DIGITUNDER']])(
    'sends a one-tick %s contract only on an odd tick and waits for settlement',
    async (side, prediction, contractType) => {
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
        const session = createMirrorBotSession({ getApi: () => api, getAccount: () => 'A', account: 'A',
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
