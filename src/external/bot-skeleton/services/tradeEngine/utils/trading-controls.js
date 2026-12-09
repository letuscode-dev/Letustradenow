const number = (value, label, minimum) => {
    if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) throw new Error(`${label} is invalid.`);
    const result = Number(value);
    if (!Number.isFinite(result) || result < minimum) throw new Error(`${label} is invalid.`);
    return result;
};

export const normalizeTradingControls = ({ takeProfit = 0, stopLoss = 0, martingale = 1 } = {}) => ({
    takeProfit: number(takeProfit, 'Take profit', 0),
    stopLoss: number(stopLoss, 'Stop loss', 0),
    martingale: number(martingale, 'Martingale multiplier (1 disables)', 1),
});

/** Called once for each confirmed settlement, after the strategy records it. */
export const applyTradingControls = (risk, outcome, round, controls, previousStake) => {
    if (controls.takeProfit > 0 && risk.totalProfit >= controls.takeProfit) {
        risk.stopped = true;
        risk.stopReason = 'Take profit reached';
    } else if (controls.stopLoss > 0 && risk.totalProfit <= -controls.stopLoss) {
        risk.stopped = true;
        risk.stopReason = 'Stop loss reached';
    }
    if (controls.martingale <= 1 || risk.stopped) return;
    const stake = outcome.result === 'won' ? risk.initialStake : round(previousStake * controls.martingale);
    if (!Number.isFinite(stake) || stake <= 0) throw new Error('Invalid calculated martingale stake.');
    risk.stake = stake;
};
