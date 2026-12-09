import { createTestSignalStrategy } from '../../../../../../test-utils/trade-signal-strategy';
import { observer } from '../../../../utils/observer';
import { createMirrorBotSession as createSharedSession } from '../mirror-bot-session';
import { createMirrorDerivStream } from '../mirror-deriv-stream';

const createMirrorBotSession = options => createSharedSession({ strategy: createTestSignalStrategy(), ...options });

jest.mock('../mirror-deriv-stream', () => ({
    createMirrorDerivStream: jest.fn(),
}));
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('mirror Deriv session', () => {
    it('journals each confirmed purchase with the broker description and contract ID only once', async () => {
        const stream = { attach: jest.fn().mockResolvedValue(), detach: jest.fn() };
        createMirrorDerivStream.mockReturnValue(stream);
        const emit = jest.spyOn(observer, 'emit');
        const description = 'Win payout if the last digit differs from 4 after 1 tick.';
        const api = { send: jest.fn(async body => body.buy
            ? { buy: { contract_id: 11, transaction_id: 22, buy_price: 5, longcode: description } }
            : { proposal_open_contract: { contract_id: 11, status: 'open' } }) };
        const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => 'A',
            currency: 'USD', settings: {}, journal: jest.fn(), round: x => x, onStop: jest.fn() });
        try {
            await session.attach();
            [7, 4, 7].forEach((digit, index) => session.runtime.tick(digit, index));
            await flush();
            const messages = () => emit.mock.calls.filter(([name, data]) => name === 'ui.log.success' && data.log_type === 'purchase');
            expect(messages()).toEqual([['ui.log.success', { log_type: 'purchase', extra: {
                longcode: description, contract_id: 11, transaction_id: 22,
            } }]]);
            session.runtime.settle({ contract_id: 11, status: 'won', sell_price: 5.48, profit: 0.48 });
            expect(messages()).toHaveLength(1);
        } finally {
            session.stop();
            emit.mockRestore();
        }
    });

    it('submits direct one-tick differs buys and tracks the confirmed contract', async () => {
        const stream = { attach: jest.fn().mockResolvedValue(), detach: jest.fn() };
        createMirrorDerivStream.mockReturnValue(stream);
        const api = { send: jest.fn(async body => body.buy
            ? { buy: { contract_id: 11, buy_price: 5 } }
            : { proposal_open_contract: { contract_id: 11, status: 'open' } }) };
        const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => 'A',
            currency: 'USD', settings: {}, journal: jest.fn(), round: x => x, onStop: jest.fn() });
        await session.attach();
        [7, 4, 7].forEach((digit, index) => session.runtime.tick(digit, index));
        await flush();
        expect(api.send.mock.calls[0][0]).toEqual({ buy: '1', price: 5, parameters: {
            amount: 5, basis: 'stake', contract_type: 'DIGITDIFF', currency: 'USD',
            duration: 1, duration_unit: 't', underlying_symbol: '1HZ75V', barrier: '4',
        } });
        expect(session.runtime.tracker.active.has('11')).toBe(true);
        session.stop();
        expect(stream.detach).not.toHaveBeenCalled();
        session.runtime.settle({ contract_id: 11, status: 'won', sell_price: 5.48, profit: 0.48 });
        expect(stream.detach).toHaveBeenCalled();
    });

    it('stops rather than buy on a different account', async () => {
        const stream = { attach: jest.fn().mockResolvedValue(), detach: jest.fn() };
        createMirrorDerivStream.mockReturnValue(stream);
        const api = { send: jest.fn() };
        const onStop = jest.fn();
        const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => 'B',
            currency: 'USD', settings: {}, journal: jest.fn(), round: x => x, onStop });
        await session.attach();
        expect(onStop).toHaveBeenCalledWith('The active account changed');
        expect(api.send).not.toHaveBeenCalled();
    });

    it('reconciles a confirmed contract if the original account is restored after an account switch', async () => {
        let activeAccount = 'A';
        let settled = false;
        const stream = { attach: jest.fn().mockResolvedValue(), detach: jest.fn() };
        createMirrorDerivStream.mockReturnValue(stream);
        const api = { connection: { readyState: 1 }, send: jest.fn(async request => {
            if (request.buy) return { buy: { contract_id: 11, buy_price: 5 } };
            if (request.proposal_open_contract) return {
                proposal_open_contract: settled
                    ? { contract_id: 11, status: 'won', sell_price: 5.48, profit: 0.48 }
                    : { contract_id: 11, status: 'open' },
                ...(request.subscribe ? { subscription: { id: 'contract-11' } } : {}),
            };
            return {};
        }) };
        const onStop = jest.fn();
        const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => activeAccount,
            currency: 'USD', settings: {}, journal: jest.fn(), round: x => x, onStop });
        await session.attach();
        [7, 4, 7].forEach((digit, index) => session.runtime.tick(digit, index));
        await flush();
        expect(session.runtime.tracker.active.has('11')).toBe(true);
        activeAccount = 'B';
        await session.attach();
        expect(onStop).toHaveBeenCalledWith('The active account changed');
        expect(session.isCleaned()).toBe(false);
        activeAccount = 'A';
        settled = true;
        await session.attach();
        expect(session.runtime.risk.totalProfit).toBe(0.48);
        expect(session.runtime.tracker.active.size).toBe(0);
        expect(session.isCleaned()).toBe(true);
        expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    });

    it.each([false, true])('rechecks settlement monitoring after same-socket reauthorization (existing subscription: %s)', async alreadySubscribed => {
        let activeAccount = 'A';
        let subscriptionRequests = 0;
        const stream = { attach: jest.fn().mockResolvedValue(), detach: jest.fn(), whenReady: jest.fn().mockResolvedValue() };
        createMirrorDerivStream.mockReturnValue(stream);
        const api = { connection: { readyState: 1 }, send: jest.fn(async request => {
            if (request.buy) return { buy: { contract_id: 11, buy_price: 5 } };
            if (request.proposal_open_contract && request.subscribe) {
                subscriptionRequests += 1;
                if (alreadySubscribed && subscriptionRequests > 1) return { error: { code: 'AlreadySubscribed' } };
                return { subscription: { id: 'account-contracts' } };
            }
            if (request.proposal_open_contract) return { proposal_open_contract: { contract_id: 11, status: 'open' } };
            return {};
        }) };
        const strategy = { ...createTestSignalStrategy(), multiMarket: true, monitorAllContracts: true };
        const session = createMirrorBotSession({ strategy, getApi: () => api, account: 'A', getAccount: () => activeAccount,
            currency: 'USD', settings: { symbols: ['1HZ75V'] }, journal: jest.fn(), round: x => x, onStop: jest.fn() });
        const subscriptionCount = () => api.send.mock.calls.filter(([request]) =>
            request.proposal_open_contract && request.subscribe).length;
        await session.attach();
        expect(subscriptionCount()).toBe(1);
        [7, 4, 7].forEach((digit, index) => session.runtime.tick(digit, index, true, '1HZ75V'));
        await flush();
        expect(session.runtime.tracker.active.has('11')).toBe(true);
        activeAccount = 'B';
        await session.attach();
        await flush();
        activeAccount = 'A';
        await session.attach();
        const subscriptionsAfterReturn = subscriptionCount();
        const contractStillTracked = session.runtime.tracker.active.has('11');
        session.runtime.settle({ contract_id: 11, status: 'won', sell_price: 5.48, profit: 0.48 });
        expect(subscriptionsAfterReturn).toBe(alreadySubscribed ? 3 : 2);
        expect(contractStillTracked).toBe(true);
        expect(session.isCleaned()).toBe(true);
        expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    });

    it('reconciles a confirmed contract after its status request is interrupted', async () => {
        let rejectStatus;
        let disconnect;
        const stream = { attach: jest.fn().mockResolvedValue(), detach: jest.fn() };
        createMirrorDerivStream.mockImplementation(options => { disconnect = options.onDisconnect; return stream; });
        let api = { connection: { readyState: 1 }, send: jest.fn(body => body.buy
            ? Promise.resolve({ buy: { contract_id: 11, buy_price: 5 } })
            : new Promise((_, reject) => { rejectStatus = reject; })) };
        const onStop = jest.fn();
        const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => 'A',
            currency: 'USD', settings: {}, journal: jest.fn(), round: x => x, onStop });
        await session.attach();
        [7, 4, 7].forEach((digit, index) => session.runtime.tick(digit, index));
        await flush();
        api.connection.readyState = 3;
        disconnect();
        rejectStatus(new Error('Connection closed'));
        await flush();
        expect(onStop).not.toHaveBeenCalled();
        api = { connection: { readyState: 1 }, send: jest.fn(async () => ({
            proposal_open_contract: { contract_id: 11, status: 'won', sell_price: 5.48, profit: 0.48 },
        })) };
        await session.attach();
        expect(session.runtime.risk.totalProfit).toBe(0.48);
        expect(session.runtime.tracker.active.size).toBe(0);
    });

    it('does not buy a queued recovery until reconnection finishes', async () => {
        let disconnect;
        let finishReconnect;
        const stream = { attach: jest.fn().mockResolvedValueOnce().mockImplementationOnce(
            () => new Promise(resolve => { finishReconnect = resolve; })
        ), detach: jest.fn() };
        createMirrorDerivStream.mockImplementation(options => { disconnect = options.onDisconnect; return stream; });
        let api = { connection: { readyState: 1 }, send: jest.fn(async request => request.buy
            ? { buy: { contract_id: 1, buy_price: request.price } }
            : { proposal_open_contract: { contract_id: 1, status: 'open' } }) };
        const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => 'A', currency: 'USD',
            settings: {}, journal: jest.fn(), round: value => Math.round(value * 100) / 100, onStop: jest.fn() });
        await session.attach();
        [7, 4, 7, 4].forEach(digit => session.runtime.tick(digit, 1));
        await flush();
        expect(session.runtime.queuedSignals()).toBe(1);
        api.connection.readyState = 3;
        disconnect();
        api = { connection: { readyState: 1 }, send: jest.fn(async request => request.buy
            ? { buy: { contract_id: 2, buy_price: request.price } }
            : { proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -5 } }) };
        const reconnect = session.attach();
        await flush();
        expect(api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
        finishReconnect();
        await reconnect;
        const buy = api.send.mock.calls.map(([request]) => request).find(request => request.buy);
        expect(buy).toMatchObject({ price: 52.08, parameters: { barrier: '7' } });
    });

    it('restores the account-wide settlement stream when the API wrapper gets a new connection', async () => {
        let disconnect;
        const stream = { attach: jest.fn().mockResolvedValue(), detach: jest.fn(), whenReady: jest.fn().mockResolvedValue() };
        createMirrorDerivStream.mockImplementation(options => { disconnect = options.onDisconnect; return stream; });
        const api = { connection: { readyState: 1 }, send: jest.fn(async request =>
            request.proposal_open_contract && request.subscribe ? { subscription: { id: 'contracts' } } : {}) };
        const strategy = { ...createTestSignalStrategy(), multiMarket: true, monitorAllContracts: true };
        const session = createMirrorBotSession({ strategy, getApi: () => api, account: 'A', getAccount: () => 'A',
            currency: 'USD', settings: { symbols: ['1HZ10V'] }, journal: jest.fn(), onStop: jest.fn() });
        await session.attach();
        expect(api.send.mock.calls.filter(([request]) => request.proposal_open_contract && request.subscribe)).toHaveLength(1);
        api.connection.readyState = 3;
        disconnect();
        api.connection = { readyState: 1 };
        await session.attach();
        expect(api.send.mock.calls.filter(([request]) => request.proposal_open_contract && request.subscribe)).toHaveLength(2);
        session.stop();
    });

    it('reattaches when the same API wrapper receives a new socket without a close event', async () => {
        let interrupt;
        const stream = { attach: jest.fn().mockResolvedValue(), detach: jest.fn(), whenReady: jest.fn().mockResolvedValue(),
            interrupt: jest.fn(() => interrupt()) };
        createMirrorDerivStream.mockImplementation(options => { interrupt = options.onDisconnect; return stream; });
        const api = { connection: { readyState: 1 }, send: jest.fn(async request =>
            request.proposal_open_contract && request.subscribe ? { subscription: { id: 'contracts' } } : {}) };
        const strategy = { ...createTestSignalStrategy(), multiMarket: true, monitorAllContracts: true };
        const session = createMirrorBotSession({ strategy, getApi: () => api, account: 'A', getAccount: () => 'A',
            currency: 'USD', settings: { symbols: ['1HZ10V'] }, journal: jest.fn(), onStop: jest.fn() });
        await session.attach();
        api.connection = { readyState: 1 };
        await session.attach();
        expect(stream.interrupt).toHaveBeenCalledTimes(1);
        expect(stream.attach).toHaveBeenCalledTimes(2);
        expect(api.send.mock.calls.filter(([request]) => request.proposal_open_contract && request.subscribe)).toHaveLength(2);
        session.stop();
    });

    it('stops rather than retrying when the socket changes during an unconfirmed purchase', async () => {
        let interrupt;
        let confirmBuy;
        const stream = { attach: jest.fn().mockResolvedValue(), detach: jest.fn(),
            interrupt: jest.fn(() => interrupt()) };
        createMirrorDerivStream.mockImplementation(options => { interrupt = options.onDisconnect; return stream; });
        const api = { connection: { readyState: 1 }, send: jest.fn(request => {
            if (request.buy) return new Promise(resolve => { confirmBuy = resolve; });
            if (request.proposal_open_contract) return Promise.resolve({
                subscription: { id: 'contract-11' }, proposal_open_contract: { contract_id: 11, status: 'open' },
            });
            return Promise.resolve({});
        }) };
        const onStop = jest.fn();
        const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => 'A',
            currency: 'USD', settings: {}, journal: jest.fn(), round: x => x, onStop });
        await session.attach();
        [7, 4, 7].forEach((digit, index) => session.runtime.tick(digit, index));
        expect(session.runtime.pendingBuys()).toBe(1);
        api.connection = { readyState: 1 };
        await session.attach();
        expect(onStop).toHaveBeenCalledWith('Connection lost while a purchase was unconfirmed');
        expect(stream.attach).toHaveBeenCalledTimes(1);
        expect(api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
        confirmBuy({ buy: { contract_id: 11, buy_price: 5 } });
        await flush();
        expect(session.runtime.tracker.active.has('11')).toBe(true);
        session.runtime.settle({ contract_id: 11, status: 'won', sell_price: 5.48, profit: 0.48 });
        expect(session.isCleaned()).toBe(true);
    });

    it('waits for tick-history recovery before submitting a queued recovery', async () => {
        let disconnect;
        let finishHistory;
        const stream = { attach: jest.fn().mockResolvedValue(), detach: jest.fn(),
            whenReady: jest.fn().mockResolvedValueOnce().mockImplementationOnce(
                () => new Promise(resolve => { finishHistory = resolve; })
            ) };
        createMirrorDerivStream.mockImplementation(options => { disconnect = options.onDisconnect; return stream; });
        let api = { connection: { readyState: 1 }, send: jest.fn(async request => request.buy
            ? { buy: { contract_id: 1, buy_price: request.price } }
            : { proposal_open_contract: { contract_id: 1, status: 'open' } }) };
        const session = createMirrorBotSession({ getApi: () => api, account: 'A', getAccount: () => 'A', currency: 'USD',
            settings: {}, journal: jest.fn(), round: value => Math.round(value * 100) / 100, onStop: jest.fn() });
        await session.attach();
        [7, 4, 7, 4].forEach(digit => session.runtime.tick(digit, 1));
        await flush();
        api.connection.readyState = 3;
        disconnect();
        api = { connection: { readyState: 1 }, send: jest.fn(async request => request.buy
            ? { buy: { contract_id: 2, buy_price: request.price } }
            : { proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -5 } }) };
        const reconnect = session.attach();
        await flush();
        expect(api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
        finishHistory();
        await reconnect;
        expect(api.send.mock.calls.map(([request]) => request).find(request => request.buy))
            .toMatchObject({ price: 52.08, parameters: { barrier: '7' } });
    });
});
