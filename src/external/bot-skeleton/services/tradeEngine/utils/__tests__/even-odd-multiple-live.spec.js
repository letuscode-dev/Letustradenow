import { createMirrorBotSession } from '../mirror-bot-session';
import { createEvenOddMultipleStrategy } from '../even-odd-multiple';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('buys the selected Even/Odd contract on the correct market and enforces the loss limit', async () => {
    const listeners = new Set();
    const emit = data => listeners.forEach(listener => listener({ data }));
    const tick = (symbol, epoch, digit) => ({ msg_type: 'tick', subscription: { id: `tick-${symbol}` },
        tick: { symbol, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) { const first = tick(request.ticks, 101, request.ticks === '1HZ10V' ? 8 : 9); emit(first); return first; }
            if (request.ticks_history) {
                const interval = request.ticks_history.startsWith('R_') ? 2 : 1;
                const digit = request.ticks_history === '1HZ10V' ? 0 : 1;
                return { pip_size: 2, history: { times: Array.from({ length: 4 }, (_, i) => 101 - (4 - i) * interval), prices: Array(4).fill(100 + digit / 100) } };
            }
            if (request.buy) return { buy: { contract_id: 51, buy_price: request.price } };
            return {};
        }) };
    const settings = { stake: 2, multiplier: 2, takeProfit: 100, stopLoss: 2, lookback: 4,
        threshold: 75, maxSteps: 8, maxSameLosses: 2, symbols: ['1HZ10V', 'R_10'] };
    const onContract = jest.fn(); const onStop = jest.fn(); const journal = jest.fn();
    const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => 'A', currency: 'USD',
        settings, strategy: createEvenOddMultipleStrategy(settings), journal, onStop, onContract, round: value => Math.round(value * 100) / 100 });
    await session.attach();
    emit(tick('1HZ10V', 102, 8));
    await flush();
    const buy = api.send.mock.calls.map(([request]) => request).find(request => request.buy);
    expect(buy).toEqual({ buy: '1', price: 2, parameters: { amount: 2, basis: 'stake', contract_type: 'DIGITODD', currency: 'USD',
        duration: 1, duration_unit: 't', underlying_symbol: '1HZ10V' } });
    expect(onContract).toHaveBeenCalledWith(expect.objectContaining({ contract_id: 51, contract_type: 'DIGITODD', underlying_symbol: '1HZ10V' }));
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 51, status: 'lost', profit: -2, sell_price: 0 } });
    expect(onStop).toHaveBeenCalledWith('Stop loss reached');
    expect(session.runtime.risk.totalProfit).toBe(-2);
    expect(session.runtime.isEnabled()).toBe(false);
});


it('starts trading a ready market while another subscription is still pending', async () => {
    const listeners = new Set();
    const emit = data => listeners.forEach(listener => listener({ data }));
    const first = { msg_type: 'tick', subscription: { id: 'first' },
        tick: { symbol: '1HZ10V', epoch: 101, quote: 100.08, pip_size: 2 } };
    let releaseSecond;
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks === '1HZ10V') { emit(first); return first; }
            if (request.ticks === 'R_10') return new Promise(resolve => { releaseSecond = () => resolve({
                msg_type: 'tick', subscription: { id: 'second' }, tick: { symbol: 'R_10', epoch: 101, quote: 100.01, pip_size: 2 },
            }); });
            if (request.ticks_history) return { pip_size: 2, history: { times: request.ticks_history === 'R_10' ? [93, 95, 97, 99] : [97, 98, 99, 100], prices: Array(4).fill(100) } };
            if (request.buy) return { buy: { contract_id: 52, buy_price: request.price } };
            return {};
        }),
    };
    const settings = { stake: 2, multiplier: 2, takeProfit: 100, stopLoss: 500, lookback: 4,
        threshold: 75, maxSteps: 8, maxSameLosses: 2, symbols: ['1HZ10V', 'R_10'] };
    const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => 'A', currency: 'USD',
        settings, strategy: createEvenOddMultipleStrategy(settings), journal: jest.fn(), onStop: jest.fn(), round: value => value });
    const attaching = session.attach();
    await flush();
    expect(releaseSecond).toBeDefined();
    expect(api.send.mock.calls.map(([request]) => request).filter(request => request.buy))
        .toEqual([expect.objectContaining({ parameters: expect.objectContaining({ underlying_symbol: '1HZ10V', contract_type: 'DIGITODD' }) })]);
    emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 52, status: 'won', profit: 1.9, sell_price: 3.9 } });
    session.stop();
    releaseSecond();
    await attaching;
});


it('applies martingale after confirmed losses, blocks the losing combination, and stops at take profit', async () => {
    const listeners = new Set();
    const emit = data => listeners.forEach(listener => listener({ data }));
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'single' },
        tick: { symbol: '1HZ10V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let contractId = 0;
    const api = {
        connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) { const first = tick(101, 0); emit(first); return first; }
            if (request.ticks_history) return { pip_size: 2, history: { times: [97, 98, 99, 100], prices: [100, 100, 100, 100] } };
            if (request.buy) return { buy: { contract_id: ++contractId, buy_price: request.price } };
            return {};
        }),
    };
    const settings = { stake: 2, multiplier: 2, takeProfit: 2, stopLoss: 500, lookback: 4,
        threshold: 75, maxSteps: 8, maxSameLosses: 2, symbols: ['1HZ10V'] };
    const onStop = jest.fn();
    const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => 'A', currency: 'USD',
        settings, strategy: createEvenOddMultipleStrategy(settings), journal: jest.fn(), onStop, round: value => Math.round(value * 100) / 100 });
    const buys = () => api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    const settle = (id, status, profit, sellPrice) => emit({ msg_type: 'proposal_open_contract',
        proposal_open_contract: { contract_id: id, status, profit, sell_price: sellPrice } });
    await session.attach();
    await flush();
    expect(buys()[0]).toMatchObject({ price: 2, parameters: { contract_type: 'DIGITODD' } });
    settle(1, 'lost', -2, 0);
    emit(tick(102, 0));
    await flush();
    expect(buys()[1]).toMatchObject({ price: 4, parameters: { contract_type: 'DIGITODD' } });
    settle(2, 'lost', -4, 0);
    emit(tick(103, 0));
    expect(buys()).toHaveLength(2);
    emit(tick(104, 1));
    emit(tick(105, 1));
    expect(buys()).toHaveLength(2);
    emit(tick(106, 1));
    await flush();
    expect(buys()[2]).toMatchObject({ price: 8, parameters: { contract_type: 'DIGITEVEN' } });
    settle(3, 'won', 8, 16);
    expect(session.runtime.risk).toMatchObject({ stake: 2, totalProfit: 2, blockedKey: null });
    expect(onStop).toHaveBeenCalledWith('Take profit reached');
    expect(session.runtime.isEnabled()).toBe(false);
});
