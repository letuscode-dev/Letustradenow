import { createRandomDiffersParityStrategy } from './random-differs-parity';
import { formatTradeEventJournal } from './trade-event-journal';

export const createEvenOddRecoveryStrategy = ({ symbol, payoutPercent = 90 }) => {
    const market = typeof symbol === 'string' ? symbol.trim() : '';
    if (!market) throw new Error('Select a market for Even/Odd.');
    const recovery = createRandomDiffersParityStrategy({ symbol: market, payoutPercent });
    return {
        ...recovery,
        // This bot uses a single feed, so it can trade as soon as that feed
        // starts and can reuse the newest fresh tick after settlement.
        waitForAllMarkets: false,
        reuseLatestBusyTick: true,
        settlementPollMs: 1500,
        latestTickMaxAgeMs: current => (recovery.tickInterval(current) ?? 1) * 1000,
        evaluate(detector, digit, _risk, current) {
            if (current !== market || !Number.isInteger(digit) || digit < 0 || digit > 9) return null;
            return { tickIndex: ++detector.signalId, lastDigit: digit,
                contractType: digit % 2 ? 'DIGITEVEN' : 'DIGITODD' };
        },
        formatPattern: signal => `${signal.contractType === 'DIGITODD' ? 'Odd' : 'Even'} after ${signal.lastDigit}`,
        formatJournal: (event, currency) => {
            if (event.type === 'signal' && event.status === 'submitted') {
                const side = event.contractType === 'DIGITODD' ? 'Odd' : 'Even';
                return { message: `Even/Odd Recovery | BUY REQUEST SENT — awaiting confirmation | Market: ${event.symbol} | ${side} (last digit ${event.lastDigit}) | Stake: ${event.stake} ${currency}`, className: 'journal__text' };
            }
            const formatted = formatTradeEventJournal(event, currency, 'Even/Odd Recovery');
            if (event.type === 'purchase' || event.type === 'settlement') {
                const side = event.signal?.contractType === 'DIGITODD' ? 'Odd' : 'Even';
                formatted.message = formatted.message
                    .replace('Digit Differs barrier: unavailable', `Contract: ${side}`)
                    .replace('Barrier: unavailable', `Contract: ${side}`);
            }
            const current = event.symbol || event.signal?.symbol;
            return { ...formatted, message: `${formatted.message}${current ? ` | Market: ${current}` : ''}` };
        },
    };
};
