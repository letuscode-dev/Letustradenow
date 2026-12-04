import { createRdrsSession } from '../random-digit-recurrence-session';
import { RDRS_STATES } from '../random-digit-recurrence';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const fixture = (overrides = {}, symbol = '1HZ75V', getAccount = () => 'A') => {
    const listeners = new Set();
    const emit = data => listeners.forEach(fn => fn({ data }));
    const tick = (epoch, digit, market = symbol) => ({ msg_type: 'tick', subscription: { id: `ticks-${market}` }, tick: { symbol: market, epoch, quote: 100 + digit / 100, pip_size: 2 } });
    let id = 0;
    const api = { connection: { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() },
        onMessage: () => ({ subscribe: fn => { listeners.add(fn); return { unsubscribe: () => listeners.delete(fn) }; } }),
        send: jest.fn(async request => {
            if (request.contracts_for) return { contracts_for: { available: [{ contract_type: 'DIGITDIFF', min_contract_duration: '1t', max_contract_duration: '10t' }, { contract_type: 'DIGITUNDER', min_contract_duration: '1t', max_contract_duration: '10t' }] } };
            if (request.proposal_open_contract && request.subscribe) return { subscription: { id: 'contracts' } };
            if (request.ticks) { const first = tick(1, 0, request.ticks); emit(first); return first; }
            if (request.buy) return { buy: { contract_id: ++id, buy_price: request.price } };
            if (request.proposal_open_contract) return { proposal_open_contract: { contract_id: request.contract_id, status: 'open' } };
            return {};
        }) };
    const stop = jest.fn(); const display = jest.fn(); const journal = jest.fn();
    const session = createRdrsSession({ getApi: () => api, getAccount, account: 'A', currency: 'USD', symbol,
        settings: { stake: 1, maxContracts: 2, ...overrides }, journal, onStop: stop, onContract: display });
    const setReady = reference => Object.assign(session.engine.trackers.find(t => t.reference === reference),
        { state: RDRS_STATES.SECOND, barrier: 3, stage1: [7,2,8], stage2: [6,9,3], comparison: 'DIFFERENT' });
    return { api, session, stop, display, journal, emit, tick, setReady };
};

it('purchases real three-tick contracts concurrently and uses actual settlements after stop', async () => {
    const f = fixture(); await f.session.attach();
    f.setReady(4); f.setReady(5);
    f.emit(f.tick(2, 4)); f.emit(f.tick(3, 5)); await flush();
    const orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders).toHaveLength(2);
    expect(orders[0]).toEqual({ buy: '1', price: 1, parameters: { amount: 1, basis: 'stake', contract_type: 'DIGITDIFF',
        currency: 'USD', duration: 3, duration_unit: 't', underlying_symbol: '1HZ75V', barrier: '3' } });
    expect(f.display).toHaveBeenCalledWith(expect.objectContaining({ contract_id: 1, tick_count: 3, status: 'open' }));
    f.session.stop('Stopped by user');
    for (const contract of [{ contract_id: 2, status: 'lost', sell_price: 0, profit: -1 },
        { contract_id: 1, status: 'won', sell_price: 1.1, profit: 0.1 }])
        f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: contract });
    expect(f.session.engine.totals).toMatchObject({ trades: 2, wins: 1, losses: 1 });
});

it('stops safely after an uncertain buy without resending it', async () => {
    const f = fixture();
    const initial = f.api.send.getMockImplementation();
    f.api.send.mockImplementation(request => request.buy ? Promise.reject(new Error('connection lost')) : initial(request));
    await f.session.attach(); f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    expect(f.session.engine.isRunning()).toBe(false);
    expect(f.session.engine.pendingCount()).toBe(1);
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    expect(f.stop).toHaveBeenCalledWith(expect.stringContaining('uncertain'));
});

it('does not start if the market lacks three-tick Differs contracts', async () => {
    const f = fixture();
    f.api.send.mockResolvedValue({ contracts_for: { available: [{ contract_type: 'DIGITDIFF', min_contract_duration: '5t', max_contract_duration: '10t' }] } });
    await f.session.attach();
    expect(f.stop).toHaveBeenCalledWith(expect.stringContaining('configured tick duration'));
    expect(f.api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
});


it('buffers a settlement that arrives before purchase confirmation', async () => {
    const f = fixture();
    const initial = f.api.send.getMockImplementation();
    let resolveBuy;
    f.api.send.mockImplementation(request => request.buy ? new Promise(resolve => { resolveBuy = resolve; }) : initial(request));
    await f.session.attach(); f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 8, status: 'won', sell_price: 1.1, profit: 0.1 } });
    resolveBuy({ buy: { contract_id: 8, buy_price: 1 } });
    await flush();
    expect(f.session.engine.totals).toMatchObject({ trades: 1, wins: 1 });
    expect(f.session.engine.pendingCount()).toBe(0);
    f.session.stop('Stopped by user');
});

it('stops after a definitive purchase rejection instead of repeatedly buying', async () => {
    const f = fixture();
    const initial = f.api.send.getMockImplementation();
    f.api.send.mockImplementation(request => request.buy ? Promise.resolve({ error: { code: 'InvalidContract', message: 'Rejected' } }) : initial(request));
    await f.session.attach(); f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    expect(f.session.engine.totals.rejected).toBe(1);
    expect(f.session.engine.trackers.find(t => t.reference === 4).state).toBe(RDRS_STATES.FIRST);
    expect(f.session.engine.isRunning()).toBe(false);
    expect(f.stop).toHaveBeenCalledWith('Purchase rejected (InvalidContract): Rejected');
    f.setReady(5); f.emit(f.tick(3, 5));
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
});


it('reconciles a confirmed contract after reconnecting without buying it again', async () => {
    const f = fixture(); await f.session.attach();
    f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    const close = f.api.connection.addEventListener.mock.calls.find(([name]) => name === 'close')[1];
    f.api.connection.readyState = 3; close();
    const initial = f.api.send.getMockImplementation();
    f.api.send.mockImplementation(request => request.proposal_open_contract && request.contract_id
        ? Promise.resolve({ proposal_open_contract: { contract_id: request.contract_id, status: 'won', sell_price: 1.1, profit: 0.1 } })
        : initial(request));
    f.api.connection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    await f.session.attach();
    expect(f.session.engine.totals).toMatchObject({ trades: 1, wins: 1 });
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    f.session.stop('Stopped by user');
});


it('treats a coded disconnect as an uncertain purchase rather than a rejection', async () => {
    const f = fixture();
    const initial = f.api.send.getMockImplementation();
    f.api.send.mockImplementation(request => request.buy
        ? Promise.reject({ error: { code: 'DisconnectError', message: 'Disconnected' } }) : initial(request));
    await f.session.attach(); f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    expect(f.session.engine.totals.rejected).toBe(0);
    expect(f.session.engine.pendingCount()).toBe(1);
    expect(f.session.engine.isRunning()).toBe(false);
    expect(f.stop).toHaveBeenCalledWith(expect.stringContaining('uncertain'));
});


it('does not trade when account-wide contract monitoring is not confirmed', async () => {
    const f = fixture();
    const initial = f.api.send.getMockImplementation();
    f.api.send.mockImplementation(request => request.proposal_open_contract && request.subscribe
        ? Promise.resolve({}) : initial(request));
    await f.session.attach();
    expect(f.stop).toHaveBeenCalledWith('Contract monitoring was not confirmed');
    expect(f.api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
});


it('buys the configured duration and applies the default 40% recovery before the next trade', async () => {
    const f = fixture({ maxContracts: 1, recovery: true, duration: 5 });
    await f.session.attach();
    f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    let orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders[0]).toMatchObject({ price: 1, parameters: { duration: 5 } });
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -1 } });
    expect(f.session.engine.getNextStake()).toBeCloseTo(1 / 0.4);
    f.setReady(5); f.emit(f.tick(3, 5)); f.emit(f.tick(4, 2)); await flush();
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    f.emit(f.tick(5, 4)); await flush();
    orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders[1].price).toBeCloseTo(1 / 0.4);
    expect(orders[1].parameters).toMatchObject({ duration: 5, contract_type: 'DIGITUNDER', barrier: '7', underlying_symbol: '1HZ75V' });
    expect(f.display).toHaveBeenCalledWith(expect.objectContaining({ contract_id: 2, contract_type: 'DIGITUNDER', underlying_symbol: '1HZ75V' }));
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', sell_price: 4, profit: 1.5 } });
    expect(f.session.engine.getNextStake()).toBe(1);
    expect(f.session.engine.history[1].stake).toBeCloseTo(1 / 0.4);
    f.session.stop('Stopped by user');
});


it('accepts repeated same-second ticks and natural gaps on an irregular supported market', async () => {
    const f = fixture({}, 'frxEURUSD');
    await f.session.attach();
    f.setReady(4); f.emit(f.tick(1, 4));
    await flush();
    const orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders).toHaveLength(1);
    expect(orders[0].parameters.underlying_symbol).toBe('frxEURUSD');
    f.emit(f.tick(1, 5));
    f.emit(f.tick(20, 6));
    expect(f.session.engine.isRunning()).toBe(true);
    expect(f.api.send.mock.calls.some(([request]) => request.ticks_history)).toBe(false);
    f.session.stop('Stopped by user');
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', sell_price: 1.1, profit: 0.1 } });
});


it('releases the reservation and stops if the account changes before a purchase is sent', async () => {
    let account = 'A';
    const f = fixture({}, '1HZ75V', () => account);
    await f.session.attach();
    account = 'B';
    f.setReady(4); f.emit(f.tick(2, 4));
    expect(f.api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
    expect(f.session.engine.pendingCount()).toBe(0);
    expect(f.session.engine.isRunning()).toBe(false);
    expect(f.stop).toHaveBeenCalledWith(expect.stringContaining('Account or connection changed'));
});


it('uses a separate 75 1s feed for recovery, waits for two even digits and resumes Differs only after full recovery', async () => {
    const f = fixture({ maxContracts: 1, recovery: true, duration: 1, recoveryPayoutPercent: 25 }, 'R_100');
    await f.session.attach();
    f.setReady(4); f.emit(f.tick(3, 4)); await flush();
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -1 } });
    f.emit(f.tick(2, 1, '1HZ75V')); f.emit(f.tick(3, 5, '1HZ75V')); f.emit(f.tick(4, 2, '1HZ75V'));
    f.setReady(5); f.emit(f.tick(5, 5)); await flush();
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    f.emit(f.tick(5, 4, '1HZ75V')); await flush();
    let orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders[1].parameters).toMatchObject({ contract_type: 'DIGITUNDER', underlying_symbol: '1HZ75V', barrier: '7', duration: 1 });
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', sell_price: 4.5, profit: 0.5 } });
    expect(f.session.engine.getAccumulatedLoss()).toBeCloseTo(0.5);
    f.emit(f.tick(6, 2, '1HZ75V')); f.emit(f.tick(7, 8, '1HZ75V')); await flush();
    orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders[2].parameters.contract_type).toBe('DIGITUNDER');
    expect(orders[2].price).toBeCloseTo(0.5 / 0.25);
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 3, status: 'won', sell_price: 2.7, profit: 0.7 } });
    f.setReady(6); f.emit(f.tick(7, 6)); await flush();
    orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders[3]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITDIFF', underlying_symbol: 'R_100' } });
    f.session.stop('Stopped by user');
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 4, status: 'won', sell_price: 1.1, profit: 0.1 } });
});

it('does not start when Under contracts are unavailable on Volatility 75 1s', async () => {
    const f = fixture({ maxContracts: 1, recovery: true }, 'R_100');
    const initial = f.api.send.getMockImplementation();
    f.api.send.mockImplementation(request => request.contracts_for === '1HZ75V'
        ? Promise.resolve({ contracts_for: { available: [] } }) : initial(request));
    await f.session.attach();
    expect(f.stop).toHaveBeenCalledWith(expect.stringContaining('does not advertise Digit Under'));
    expect(f.api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
});


it('applies the consecutive loss limit to an Under loss and never sends another order', async () => {
    const f = fixture({ maxContracts: 1, recovery: true, maxConsecutiveLosses: 2 });
    await f.session.attach(); f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -1 } });
    f.emit(f.tick(3, 2)); f.emit(f.tick(4, 0)); await flush();
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'lost', sell_price: 0, profit: -2.5 } });
    f.emit(f.tick(5, 1)); f.emit(f.tick(6, 2)); await flush();
    expect(f.stop).toHaveBeenCalledWith('Maximum consecutive losses reached');
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(2);
});

it('clears a partial recovery pair after a disconnect', async () => {
    const f = fixture({ maxContracts: 1, recovery: true });
    await f.session.attach(); f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -1 } });
    f.emit(f.tick(3, 2));
    const close = f.api.connection.addEventListener.mock.calls.find(([name]) => name === 'close')[1];
    f.api.connection.readyState = 3; close();
    f.api.connection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    const initial = f.api.send.getMockImplementation();
    f.api.send.mockImplementation(request => {
        if (request.ticks) { const response = f.tick(3, 2); f.emit(response); return Promise.resolve(response); }
        return initial(request);
    });
    await f.session.attach();
    f.emit(f.tick(4, 6)); await flush();
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    f.emit(f.tick(5, 4)); await flush();
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(2);
    f.session.stop('Stopped by user');
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', sell_price: 4, profit: 1.5 } });
});


it('stops after a definitive rejected promise and preserves the broker message', async () => {
    const f = fixture({ maxContracts: 1, recovery: true });
    const initial = f.api.send.getMockImplementation();
    f.api.send.mockImplementation(request => request.buy
        ? Promise.reject({ error: { code: 'InvalidStake', message: 'Stake too low' } }) : initial(request));
    await f.session.attach(); f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    expect(f.stop).toHaveBeenCalledWith('Purchase rejected (InvalidStake): Stake too low');
    expect(f.session.engine.pendingCount()).toBe(0);
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
});

it('stops when the connection changes without a close event before buying', async () => {
    const f = fixture({ maxContracts: 1, recovery: true });
    await f.session.attach();
    f.api.connection = { readyState: 1, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    f.setReady(4); f.emit(f.tick(2, 4));
    expect(f.stop).toHaveBeenCalledWith(expect.stringContaining('Account or connection changed'));
    expect(f.session.engine.pendingCount()).toBe(0);
    expect(f.api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
});

it('stops when the account changes during an active contract, while accepting its original settlement', async () => {
    let account = 'A';
    const f = fixture({ maxContracts: 1, recovery: true }, '1HZ75V', () => account);
    await f.session.attach(); f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    account = 'B'; f.emit(f.tick(3, 1));
    expect(f.stop).toHaveBeenCalledWith(expect.stringContaining('Account or connection changed'));
    expect(f.session.engine.pendingCount()).toBe(1);
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -1 } });
    expect(f.session.engine.totals.losses).toBe(1);
    expect(f.session.engine.pendingCount()).toBe(0);
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
});

it('stops if the account changes while the tick subscription is being attached', async () => {
    let account = 'A';
    const f = fixture({ maxContracts: 1, recovery: true }, '1HZ75V', () => account);
    const initial = f.api.send.getMockImplementation();
    let resolveTick;
    f.api.send.mockImplementation(request => request.ticks
        ? new Promise(resolve => { resolveTick = resolve; }) : initial(request));
    const attaching = f.session.attach();
    while (!resolveTick) await flush();
    account = 'B';
    resolveTick(f.tick(1, 0));
    await attaching;
    expect(f.stop).toHaveBeenCalledWith(expect.stringContaining('Account or connection changed'));
    expect(f.api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
});


it('discards a partial Under signal when a missing tick is recovered from history', async () => {
    const f = fixture({ maxContracts: 1, recovery: true });
    const initial = f.api.send.getMockImplementation();
    f.api.send.mockImplementation(request => request.ticks_history
        ? Promise.resolve({ history: { times: [4], prices: [100.06] }, pip_size: 2 }) : initial(request));
    await f.session.attach(); f.setReady(4); f.emit(f.tick(2, 4)); await flush();
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -1 } });
    f.emit(f.tick(3, 2)); f.emit(f.tick(5, 6)); await flush();
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    f.emit(f.tick(6, 4)); await flush();
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(2);
    f.session.stop('Stopped by user');
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', sell_price: 4, profit: 1.5 } });
});

it('detects an account change during settlement polling even when no tick arrives', async () => {
    let account = 'A';
    const f = fixture({ maxContracts: 1, recovery: true }, '1HZ75V', () => account);
    await f.session.attach();
    jest.useFakeTimers();
    try {
        f.setReady(4); f.emit(f.tick(2, 4));
        await Promise.resolve(); await Promise.resolve();
        account = 'B';
        await jest.advanceTimersByTimeAsync(5000);
        expect(f.stop).toHaveBeenCalledWith(expect.stringContaining('Account or connection changed'));
        expect(f.api.send.mock.calls.filter(([request]) => request.proposal_open_contract && request.contract_id)).toHaveLength(0);
        f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -1 } });
        expect(f.session.engine.totals.losses).toBe(1);
    } finally { jest.useRealTimers(); }
});


it('does not send a buy if the attached socket is already closed without a close event', async () => {
    const f = fixture({ maxContracts: 1, recovery: true });
    await f.session.attach();
    f.api.connection.readyState = 3;
    f.setReady(4); f.emit(f.tick(2, 4));
    expect(f.stop).toHaveBeenCalledWith(expect.stringContaining('Account or connection changed'));
    expect(f.session.engine.pendingCount()).toBe(0);
    expect(f.api.send.mock.calls.some(([request]) => request.buy)).toBe(false);
});


it('buys Differs on the second occurrence and then follows Under 7 recovery', async () => {
    const f = fixture({ maxContracts: 1, recovery: true, duration: 1 });
    await f.session.attach();
    f.emit(f.tick(2, 4)); f.emit(f.tick(3, 7));
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(0);
    f.emit(f.tick(4, 4)); await flush();
    let orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders).toHaveLength(1);
    expect(orders[0].parameters).toMatchObject({ contract_type: 'DIGITDIFF', underlying_symbol: '1HZ75V', barrier: '7' });
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'lost', sell_price: 0, profit: -1 } });
    f.emit(f.tick(5, 8));
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    f.emit(f.tick(6, 6));
    // The buy is sent synchronously with the second qualifying tick.
    expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(2);
    await flush();
    orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders[1]).toMatchObject({ price: 2.5, parameters: { contract_type: 'DIGITUNDER', underlying_symbol: '1HZ75V', barrier: '7' } });
    expect(f.journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'signal', contractType: 'DIGITUNDER', digits: [8, 6] }));
    expect(f.journal).toHaveBeenCalledWith(expect.objectContaining({ type: 'purchase', contractType: 'DIGITUNDER' }));
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 2, status: 'won', sell_price: 3.5, profit: 1 } });
    f.emit(f.tick(7, 4)); f.emit(f.tick(8, 8)); f.emit(f.tick(9, 4)); await flush();
    orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders[2]).toMatchObject({ price: 1, parameters: { contract_type: 'DIGITDIFF', barrier: '8' } });
    f.session.stop('Stopped by user');
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 3, status: 'won', sell_price: 1.1, profit: 0.1 } });
});


it('uses the first fresh subscription tick as the start of a recurrence pattern', async () => {
    const f = fixture({ maxContracts: 1, recovery: true, duration: 1 });
    const initial = f.api.send.getMockImplementation();
    f.api.send.mockImplementation(request => {
        if (request.ticks) { const first = f.tick(1, 4); f.emit(first); return Promise.resolve(first); }
        return initial(request);
    });
    await f.session.attach();
    f.emit(f.tick(2, 7)); f.emit(f.tick(3, 4)); await flush();
    const orders = f.api.send.mock.calls.map(([request]) => request).filter(request => request.buy);
    expect(orders).toHaveLength(1);
    expect(orders[0].parameters).toMatchObject({ contract_type: 'DIGITDIFF', barrier: '7' });
    f.session.stop('Stopped by user');
    f.emit({ msg_type: 'proposal_open_contract', proposal_open_contract: { contract_id: 1, status: 'won', sell_price: 1.1, profit: 0.1 } });
});

it('does not use a startup tick that became stale while the recovery feed was attaching', async () => {
    const f = fixture({ maxContracts: 1, recovery: true, duration: 1 }, 'R_100');
    const initial = f.api.send.getMockImplementation();
    let resolveRecovery;
    f.api.send.mockImplementation(request => {
        if (request.ticks === 'R_100') { const first = f.tick(1, 4); f.emit(first); return Promise.resolve(first); }
        if (request.ticks === '1HZ75V') return new Promise(resolve => { resolveRecovery = resolve; });
        return initial(request);
    });
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    try {
        const attaching = f.session.attach();
        while (!resolveRecovery) await flush();
        now.mockReturnValue(4000);
        const response = f.tick(1, 0, '1HZ75V'); f.emit(response); resolveRecovery(response);
        await attaching;
        f.emit(f.tick(3, 7)); f.emit(f.tick(5, 4)); await flush();
        expect(f.api.send.mock.calls.filter(([request]) => request.buy)).toHaveLength(0);
        f.session.stop('Stopped by user');
    } finally { now.mockRestore(); }
});
