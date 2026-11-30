export const EVEN_ODD_MARKETS = ['1HZ100V', '1HZ10V', '1HZ15V', '1HZ25V', '1HZ30V',
    '1HZ50V', '1HZ75V', '1HZ90V', 'R_10', 'R_100', 'R_25', 'R_50', 'R_75'];

export const validateEvenOddSettings = settings => {
    const stake = Number(settings.stake);
    const multiplier = Number(settings.multiplier);
    const takeProfit = Number(settings.takeProfit);
    const stopLoss = Number(settings.stopLoss);
    const lookback = Number(settings.lookback);
    const threshold = Number(settings.threshold);
    const maxSteps = Number(settings.maxSteps);
    const maxSameLosses = Number(settings.maxSameLosses);
    const scanLimit = Number(settings.scanLimit ?? 1);
    if (![stake, multiplier, takeProfit, stopLoss].every(value => Number.isFinite(value) && value > 0) ||
        !Number.isInteger(lookback) || lookback < 1 || lookback > 1000 ||
        !Number.isFinite(threshold) || threshold < 50 || threshold > 100 ||
        !Number.isInteger(maxSteps) || maxSteps < 1 || !Number.isInteger(maxSameLosses) || maxSameLosses < 1 ||
        !Number.isInteger(scanLimit) || scanLimit < 1 || scanLimit > EVEN_ODD_MARKETS.length) {
        throw new Error('Stake, multiplier and profit/loss limits must be positive; lookback must be 1 to 1000, threshold 50 to 100, loss limits positive whole numbers, and starting markets 1 to 13.');
    }
    return { stake, multiplier, takeProfit, stopLoss, lookback, threshold, maxSteps, maxSameLosses, scanLimit };
};

export const createEvenOddMultipleStrategy = rawSettings => {
    const settings = validateEvenOddSettings(rawSettings);
    const symbols = rawSettings.symbols;
    if (!Array.isArray(symbols) || !symbols.length) throw new Error('No Even/Odd markets are available.');
    return {
        multiMarket: true, initialHistoryTicks: settings.lookback, bufferEarlySettlements: true,
        monitorAllContracts: true, prioritizeExecution: true, reportPurchaseBeforeSettlement: true,
        skipBusySignals: true, staleBufferedAnalysisOnly: true,
        createRisk: () => ({ initialStake: settings.stake, stake: settings.stake, totalProfit: 0,
            totalLoss: 0, lossCount: 0, inARow: 0, sameLosses: 0, lastKey: null, blockedKey: null, stopped: false }),
        createDetector: () => ({ markets: new Map(), signalId: 0, scanLimit: Math.min(settings.scanLimit, symbols.length) }),
        evaluate(detector, digit, risk, symbol, timestamp, executable, available = true) {
            if (!Number.isInteger(digit) || digit < 0 || digit > 9 || !Number.isInteger(timestamp)) {
                detector.markets.delete(symbol);
                return null;
            }
            let market = detector.markets.get(symbol);
            if (!market) {
                market = { digits: new Uint8Array(settings.lookback), next: 0, filled: 0, evens: 0, epoch: null };
                detector.markets.set(symbol, market);
            }
            if (market.filled === settings.lookback) market.evens -= market.digits[market.next] % 2 === 0 ? 1 : 0;
            else market.filled += 1;
            market.digits[market.next] = digit;
            market.evens += digit % 2 === 0 ? 1 : 0;
            market.next = (market.next + 1) % settings.lookback;
            market.epoch = timestamp;
            if (!executable || !available) return null;
            // The supplied XML gradually expands its scan from two markets to all markets.
            detector.scanLimit = Math.min(symbols.length, detector.scanLimit + 1);
            const scannedSymbols = symbols.slice(0, detector.scanLimit);
            const readyMarkets = scannedSymbols.map(code => detector.markets.get(code))
                .filter(item => item && item.filled === settings.lookback);
            if (!readyMarkets.length) return null;
            // A newer quote from another market may already have arrived. Compare
            // all available markets against that shared latest epoch, and never
            // place an order from an excessively delayed triggering tick.
            const referenceEpoch = Math.max(...readyMarkets.map(item => item.epoch));
            const triggerMaxAge = (symbol.startsWith('R_') ? 2 : 1) * 3;
            if (referenceEpoch - timestamp > triggerMaxAge) return null;
            let best = null;
            for (const code of scannedSymbols) {
                const item = detector.markets.get(code);
                // A slow or unavailable market must not hold ready markets back.
                if (!item || item.filled !== settings.lookback) continue;
                const maxAge = (code.startsWith('R_') ? 2 : 1) * 3;
                if (referenceEpoch - item.epoch > maxAge) continue;
                const percent = item.evens * 100 / settings.lookback;
                const contractType = percent >= settings.threshold ? 'DIGITODD' :
                    percent <= 100 - settings.threshold ? 'DIGITEVEN' : null;
                if (!contractType || risk.blockedKey === `${code}|${contractType}`) continue;
                const strength = Math.abs(percent - 50);
                if (!best || strength > best.strength) best = { symbol: code, contractType, strength, percent };
            }
            // Only enter when the selected market itself delivered the current tick.
            if (!best || best.symbol !== symbol) return null;
            return { ...best, tickIndex: ++detector.signalId, barrier: null };
        },
        reset(detector, symbol) { if (symbol === undefined) detector.markets.clear(); else detector.markets.delete(symbol); },
        recordSkip() {},
        applySettlement(state, settlement, round) {
            if (!settlement || !['won', 'lost'].includes(settlement.result) || !Number.isFinite(settlement.profit) ||
                (settlement.result === 'won' && settlement.profit < 0) || (settlement.result === 'lost' && settlement.profit >= 0)) {
                throw new Error('A confirmed settlement with a consistent profit is required.');
            }
            state.totalProfit = round(state.totalProfit + settlement.profit);
            if (settlement.result === 'won') {
                state.lossCount = 0; state.inARow = 0; state.sameLosses = 0; state.lastKey = null;
                state.blockedKey = null; state.totalLoss = 0; state.stake = state.initialStake;
            } else {
                const key = `${settlement.signal.symbol}|${settlement.signal.contractType}`;
                state.sameLosses = key === state.lastKey ? state.sameLosses + 1 : 1;
                state.lastKey = key;
                if (state.sameLosses >= settings.maxSameLosses) state.blockedKey = key;
                state.lossCount += 1; state.inARow += 1;
                state.totalLoss = round(state.totalLoss - settlement.profit);
                if (state.lossCount >= settings.maxSteps) { state.lossCount = 0; state.stake = state.initialStake; }
                else state.stake = round(state.stake * settings.multiplier);
            }
            if (!Number.isFinite(state.totalProfit) || !Number.isFinite(state.stake) || state.stake <= 0) {
                state.stopped = true; state.stopReason = 'Invalid calculated stake or profit';
            } else if (state.totalProfit >= settings.takeProfit) {
                state.stopped = true; state.stopReason = 'Take profit reached';
            } else if (state.totalProfit <= -settings.stopLoss) {
                state.stopped = true; state.stopReason = 'Stop loss reached';
            }
        },
        formatPattern: signal => `${signal.contractType === 'DIGITODD' ? 'Odd' : 'Even'}; even digits ${signal.percent.toFixed(1)}%`,
        formatJournal(event, currency) {
            const label = 'Even Odd Multiple 2026';
            const signal = event.signal || event;
            const direction = signal.contractType === 'DIGITODD' ? 'Odd' : signal.contractType === 'DIGITEVEN' ? 'Even' : '';
            if (event.type === 'signal') return { message: `${label} | ${event.status === 'submitted' ? 'BUY REQUEST SENT' : 'SIGNAL SKIPPED'} | ${event.symbol} ${direction} | ${event.percent.toFixed(1)}% even | ${event.reason || ''}`, className: 'journal__text' };
            if (event.type === 'purchase') return { message: `${label} | CONTRACT BOUGHT | ${signal.symbol} ${direction} | ID: ${event.contractId} | Stake: ${event.stake} ${currency}`, className: 'journal__text--success' };
            if (event.type === 'settlement') return { message: `${label} | ${event.result.toUpperCase()} | ${signal.symbol} ${direction} | ID: ${event.contract_id} | Profit/loss: ${event.profit} ${currency} | Total: ${event.totalProfit} ${currency} | Next stake: ${event.nextStake} ${currency}`, className: event.result === 'won' ? 'journal__text--success' : 'journal__text--error' };
            return null;
        },
    };
};
