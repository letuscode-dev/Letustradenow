import { createMirrorRiskState } from './mirror-risk';
import { formatTradeEventJournal } from './trade-event-journal';

const units = { t: null, s: 1, m: 60, h: 3600, d: 86400 };
const durationValue = value => {
    const match = typeof value === 'string' && /^(\d+)([tsmhd])$/.exec(value);
    if (!match || Number(match[1]) < 1 || !Number.isSafeInteger(Number(match[1]))) return null;
    const amount = Number(match[1]) * (units[match[2]] ?? 1);
    return Number.isSafeInteger(amount) ? { value: amount, ticks: match[2] === 't' } : null;
};

export const validateResetContractsFor = (response, duration, unit) => {
    if (response?.error) throw new Error(response.error.message || 'Unable to check Reset contract availability.');
    const list = response?.contracts_for?.available;
    const requested = durationValue(`${duration}${unit}`);
    if (!Array.isArray(list) || !requested) throw new Error('Unable to verify Reset contract availability and duration.');
    for (const type of ['RESETCALL', 'RESETPUT']) {
        const supported = list.some(item => {
            if (item?.contract_type !== type || (item.start_type && item.start_type !== 'spot')) return false;
            if (item.expiry_type && !['tick', 'intraday', 'daily'].includes(item.expiry_type)) return false;
            if (item.expiry_type === 'tick' && unit !== 't') return false;
            if (item.expiry_type === 'intraday' && (unit === 't' || unit === 'd')) return false;
            if (item.expiry_type === 'daily' && unit !== 'd') return false;
            if (Array.isArray(item.duration_choices) && (requested.ticks || !item.duration_choices.includes(requested.value))) return false;
            const min = durationValue(item.min_contract_duration), max = durationValue(item.max_contract_duration);
            return min && max && min.ticks === requested.ticks && max.ticks === requested.ticks &&
                min.value <= requested.value && requested.value <= max.value;
        });
        if (!supported) throw new Error(`${type} does not support ${duration}${unit} on the selected market.`);
    }
};

export const createTickExhaustionResetStrategy = ({ symbol, movements = 5, duration = 2, durationUnit = 'm' }) => {
    const count = Number(movements), period = Number(duration);
    if (typeof symbol !== 'string' || !symbol.trim()) throw new Error('Select a market for Tick Exhaustion Reset.');
    if (movements == null || typeof movements === 'boolean' || (typeof movements === 'string' && !movements.trim()) ||
        !Number.isSafeInteger(count) || count < 1 || count > 1000) throw new Error('Consecutive movements must be an integer from 1 to 1000.');
    if (duration == null || typeof duration === 'boolean' || (typeof duration === 'string' && !duration.trim()) ||
        !Number.isSafeInteger(period) || period < 1 || !Object.prototype.hasOwnProperty.call(units, durationUnit)) throw new Error('Choose a valid contract duration.');
    const market = symbol.trim();
    const tickInterval = current => /^1HZ\d+V$/.test(current) ? 1 : /^R_\d+$/.test(current) ? 2 : null;
    const clear = state => { state.lastPrice = null; state.direction = 'none'; state.consecutive = 0; };
    return {
        multiMarket: true, captureQuote: true, capturePrecision: true, initialCachedTicks: 0,
        skipBusySignals: true, monitorAllContracts: true, bufferEarlySettlements: true,
        staleBufferedAnalysisOnly: true, resetOnUnverifiableDisconnect: true, tickInterval,
        createRisk: settings => ({ ...createMirrorRiskState({ stake: settings.stake }), trades: 0, wins: 0, losses: 0 }),
        createDetector: () => ({ signalId: 0, lastEpoch: null, lastPrice: null, direction: 'none', consecutive: 0,
            validAfter: 0, contractType: null }),
        evaluate(state, _digit, _risk, current, epoch, executable, available, receivedAt, _pip, observedLive, quote) {
            if (current !== market || !Number.isInteger(epoch) || quote == null || typeof quote === 'boolean' ||
                (typeof quote === 'string' && !quote.trim()) || !Number.isFinite(Number(quote)) ||
                (state.lastEpoch !== null && (epoch < state.lastEpoch || (epoch === state.lastEpoch && tickInterval(current) !== null)))) return null;
            state.lastEpoch = epoch;
            if (state.validAfter && (!observedLive || !Number.isFinite(receivedAt) || receivedAt <= state.validAfter)) return null;
            const price = Number(quote), previous = state.lastPrice;
            state.lastPrice = price;
            if (previous === null) return null;
            const direction = price > previous ? 'up' : price < previous ? 'down' : 'none';
            state.consecutive = direction === 'none' ? 0 : state.direction === direction ? state.consecutive + 1 : 1;
            state.direction = direction;
            if (!executable || !available || state.consecutive < count) return null;
            state.contractType = direction === 'down' ? 'RESETCALL' : 'RESETPUT';
            return { tickIndex: ++state.signalId, symbol: market, contractType: state.contractType, duration: period, durationUnit };
        },
        reset(state) { clear(state); state.lastEpoch = null; state.validAfter = Date.now(); state.contractType = null; },
        invalidateLiveTick(state, _symbol, receivedAt) { clear(state); state.validAfter = Math.max(state.validAfter, Number.isFinite(receivedAt) ? receivedAt - 1 : Date.now()); },
        recordSkip() {},
        recordPurchase: risk => { risk.trades += 1; },
        applySettlement(risk, outcome, round) {
            if (!outcome || !['won', 'lost'].includes(outcome.result) || !Number.isFinite(outcome.profit) ||
                (outcome.result === 'won' && outcome.profit < 0) || (outcome.result === 'lost' && outcome.profit >= 0)) throw new Error('Invalid settlement');
            const total = round(risk.totalProfit + outcome.profit);
            if (!Number.isFinite(total)) throw new Error('Invalid calculated profit.');
            risk.totalProfit = total;
            if (outcome.result === 'won') { risk.wins += 1; risk.stake = risk.initialStake; }
            else risk.losses += 1;
        },
        onSettlement(state) { clear(state); state.validAfter = Date.now(); state.contractType = null; },
        progressEvent: () => ({ type: 'movement_progress' }),
        statistics: (risk, state) => ({ direction: state.direction, consecutive: state.consecutive, required: count,
            price: state.lastPrice, contractType: state.contractType, stake: risk.stake, profit: risk.totalProfit }),
        formatPattern: signal => signal.contractType === 'RESETCALL' ? 'Reset Call' : 'Reset Put',
        formatJournal(event, currency) {
            const stats = event.statistics;
            const status = stats ? ` | Price: ${stats.price ?? 'unavailable'} | Direction: ${stats.direction} | Consecutive movements: ${stats.consecutive}/${stats.required} | Contract: ${stats.contractType || 'none'} | Current stake: ${stats.stake} ${currency} | Total profit/loss: ${stats.profit} ${currency}` : '';
            if (event.type === 'movement_progress') return { message: `Tick Exhaustion Reset${status}`, className: 'journal__text' };
            if (event.type === 'signal') return { message: `Tick Exhaustion Reset | ${event.status === 'submitted' ? 'BUY REQUESTED' : event.status} | ${event.contractType}${status}`, className: 'journal__text' };
            if (event.type === 'purchase') return { message: `Tick Exhaustion Reset | CONTRACT BOUGHT | ID: ${event.contractId} | ${event.signal.contractType} | Stake: ${event.stake} ${currency}${status}`, className: 'journal__text--success' };
            if (event.type === 'settlement') return { message: `Tick Exhaustion Reset | ${event.result.toUpperCase()} | ID: ${event.contract_id} | ${event.signal.contractType} | Profit/loss: ${event.profit} ${currency}${status}`, className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error' };
            const entry = formatTradeEventJournal({ ...event, statistics: undefined }, currency, 'Tick Exhaustion Reset');
            return { ...entry, message: entry.message + status };
        },
    };
};
