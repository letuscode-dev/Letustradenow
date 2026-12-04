import { formatTradeEventJournal } from './trade-event-journal';

// A qualifying pattern can occur on every tick while trading is unavailable.
// Keep a periodic indication of each reason without filling the journal.
export const createLeastDigitJournalFilter = (interval = 30000, now = () => Date.now()) => {
    const lastSkipped = new Map();
    return event => {
        if (event.type !== 'signal' || !['skipped', 'restricted'].includes(event.status)) return true;
        const key = `${event.symbol}|${event.reason}`;
        const time = now();
        const previous = lastSkipped.get(key);
        if (previous !== undefined && time - previous < interval) return false;
        lastSkipped.set(key, time);
        return true;
    };
};

export const formatLeastDigitDecreaseJournal = (event, currency) => {
    const label = 'Least Digit Decrease Differs';
    if (event.type === 'signal') {
        const state = event.status === 'submitted' ? 'BUY REQUEST SENT — awaiting confirmation' : `SIGNAL SKIPPED — ${event.reason}`;
        return { message: `${label} | ${state} | Market: ${event.symbol} | Least digit: ${event.barrier} | Last digit: ${event.lastDigit} | Frequency: ${event.currentPercentage.toFixed(1)}% | Window: ${event.windowSize} ticks${event.status === 'submitted' ? ` | Stake: ${event.stake} ${currency}` : ''}`, className: 'journal__text' };
    }
    if (event.type === 'initial_history_ready') {
        return { message: `${label} | ${event.symbol} | Loaded ${event.count} historical ticks.`, className: 'journal__text' };
    }
    const result = formatTradeEventJournal(event, currency, label);
    const symbol = event.symbol || event.signal?.symbol;
    return { ...result, message: `${result.message}${symbol ? ` | Market: ${symbol}` : ''}` };
};
