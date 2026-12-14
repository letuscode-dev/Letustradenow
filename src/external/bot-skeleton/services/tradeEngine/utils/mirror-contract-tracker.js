/** Track confirmed mirror purchases independently until each contract settles. */
export const createMirrorContractTracker = () => ({ active: new Map(), settled: new Set() });

const contractKey = id => {
    if (id === null || id === undefined || id === '') return null;
    return String(id);
};

const monetaryValue = value => {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

export const registerMirrorPurchase = (tracker, signal, response) => {
    const buy = response?.buy;
    const id = contractKey(buy?.contract_id);
    const stake = monetaryValue(buy?.buy_price);
    const hasNoDigitBarrier = ['DIGITEVEN', 'DIGITODD', 'RESETCALL', 'RESETPUT'].includes(signal?.contractType);
    if (!id || stake === null || stake <= 0 || (!hasNoDigitBarrier && (!Number.isInteger(signal?.barrier) || signal.barrier < 0 || signal.barrier > 9))) {
        return false;
    }
    if (tracker.active.has(id) || tracker.settled.has(id)) return false;
    tracker.active.set(id, { signal, contract_id: buy.contract_id, stake, quotedPayout: monetaryValue(buy.payout) });
    return true;
};

/** Return one record only for a confirmed, fully settled and tracked contract. */
export const recordMirrorSettlement = (tracker, contract) => {
    const id = contractKey(contract?.contract_id);
    const purchase = id && tracker.active.get(id);
    if (!purchase || (contract.status !== 'won' && contract.status !== 'lost')) return null;
    const payout = monetaryValue(contract.sell_price);
    const profit = monetaryValue(contract.profit);
    if (payout === null || payout < 0 || profit === null) return null;

    tracker.active.delete(id);
    tracker.settled.add(id);
    return { ...purchase, result: contract.status, payout, profit, exitSpot: contract.exit_spot,
        exitTime: contract.exit_spot_time ?? contract.exit_tick_time ?? contract.tick_stream?.[contract.tick_stream.length - 1]?.epoch,
        exitTickDisplay: contract.exit_tick_display_value ?? contract.tick_stream?.[contract.tick_stream.length - 1]?.tick_display_value,
        exitTick: contract.exit_tick ?? contract.tick_stream?.[contract.tick_stream.length - 1]?.tick };
};
