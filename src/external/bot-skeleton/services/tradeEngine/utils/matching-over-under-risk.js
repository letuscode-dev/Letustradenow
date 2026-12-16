export const createMatchingOverUnderRisk = (stopLoss, martingale, multiplier, baseStake) => {
    const stop = Number(stopLoss), factor = Number(multiplier), base = Number(baseStake);
    if (!Number.isFinite(stop) || stop < 0 || !Number.isFinite(factor) || factor < 1 ||
        !Number.isFinite(base) || base <= 0 || typeof martingale !== 'boolean') {
        throw new Error('Invalid Matching Pair stop loss, Martingale or stake setting.');
    }
    return { stopLoss: stop, martingale, multiplier: factor, baseStake: base, realizedProfit: 0,
        lastContractId: null, lastSettledId: null, settlementError: false };
};

export const matchingOverUnderProfit = risk => {
    if (!risk || risk.settlementError || !Number.isFinite(risk.realizedProfit)) {
        throw new Error('Matching Pair session profit is unavailable.');
    }
    return risk.realizedProfit;
};

export const matchingOverUnderStake = (risk, contract, legacyStake, decimalPlaces) => {
    if (!risk) throw new Error('Matching Pair risk settings are unavailable.');
    if (!risk.martingale) return Number(legacyStake);
    if (!Number.isInteger(decimalPlaces) || decimalPlaces < 0 || decimalPlaces > 20) {
        throw new Error('Matching Pair currency precision is invalid.');
    }
    const base = Number(risk.baseStake.toFixed(decimalPlaces));
    if (risk.lastContractId == null) return base;
    if (!contract?.is_sold || String(contract.contract_id) !== String(risk.lastContractId)) {
        throw new Error('Matching Pair is waiting for the last contract to settle.');
    }
    const buy = Number(contract.buy_price), sell = Number(contract.sell_price);
    if (contract.buy_price == null || contract.sell_price == null || !Number.isFinite(buy) || buy <= 0 || !Number.isFinite(sell) || sell < 0) {
        throw new Error('Matching Pair settlement or currency precision is invalid.');
    }
    return sell < buy ? Number((buy * risk.multiplier).toFixed(decimalPlaces)) : base;
};
