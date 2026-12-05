import getBotInterface from '../BotInterface';
import { api_base } from '../../../api/api-base';
import { observer } from '../../../../utils/observer';

jest.mock('../../../api/api-base', () => ({ api_base: {} }));

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

it('blocks restarting a stopped countdown bot until its confirmed contract settles', async () => {
    const listeners = new Set();
    let tickEpoch = 100;
    const tick = (epoch, digit) => ({ msg_type: 'tick', subscription: { id: 'ticks' },
        tick: { symbol: '1HZ25V', epoch, quote: 100 + digit / 100, pip_size: 2 } });
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: listener => { listeners.add(listener); return { unsubscribe: () => listeners.delete(listener) }; } }),
        send: jest.fn(async request => {
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) return tick(tickEpoch, 3);
            if (request.buy) return { buy: { contract_id: 1, buy_price: request.price } };
            return {};
        }) };
    api_base.api = api;
    api_base.account_info = { loginid: 'VRTC-COUNTDOWN-TEST', currency: 'USD' };
    api_base.account_id = 'VRTC-COUNTDOWN-TEST';
    const emit = data => listeners.forEach(listener => listener({ data }));
    const first = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } });
    const running = first.runDigitRecurrenceCountdown(1);
    try {
        await flush();
        [4, 8, 3, 9, 9, 7].forEach((digit, index) => emit(tick(101 + index, digit)));
        await flush();
        expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
        observer.emit('bot.stop');
        await running;
        const restarted = getBotInterface({ $scope: { stopped: false }, tradeOptions: { symbol: '1HZ25V' } });
        await expect(restarted.runDigitRecurrenceCountdown(1)).rejects.toThrow('previous bot');
        emit({ msg_type: 'proposal_open_contract',
            proposal_open_contract: { contract_id: 1, status: 'lost', profit: -1, sell_price: 0 } });
        tickEpoch = 200;
        const nextRun = restarted.runDigitRecurrenceCountdown(1);
        await flush();
        observer.emit('bot.stop');
        await expect(nextRun).resolves.toBeUndefined();
        expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    } finally {
        observer.emit('bot.stop');
        emit({ msg_type: 'proposal_open_contract',
            proposal_open_contract: { contract_id: 1, status: 'lost', profit: -1, sell_price: 0 } });
        observer.unregisterAll('bot.stop');
        observer.unregisterAll('api.authorize');
    }
});
