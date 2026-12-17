export type RiskLimits = {
    available_balance?: number;
    max_consecutive_losses?: number;
    max_martingale_steps?: number;
    max_trade_exposure?: number;
    maximum_stake?: number;
    session_stop_loss?: number;
    session_take_profit?: number;
    stop_loss?: number;
    take_profit?: number;
};

export type RiskSnapshot = {
    active_exposure: number;
    consecutive_losses: number;
    session_profit_loss: number;
};

export type RiskCheck = { allowed: boolean; reason?: string };

/** No arbitrary balance floor: each check is based on actual stake and configured exposure. */
export const checkPurchaseRisk = (limits: RiskLimits, snapshot: RiskSnapshot, stake: number): RiskCheck => {
    if (!Number.isFinite(stake) || stake <= 0) return { allowed: false, reason: 'Stake must be positive.' };
    if (limits.available_balance != null && stake > limits.available_balance) {
        return { allowed: false, reason: 'Insufficient available balance.' };
    }
    if (limits.maximum_stake != null && stake > limits.maximum_stake) {
        return { allowed: false, reason: 'Maximum stake limit reached.' };
    }
    if (limits.max_trade_exposure != null && snapshot.active_exposure + stake > limits.max_trade_exposure) {
        return { allowed: false, reason: 'Maximum trade exposure would be exceeded.' };
    }
    if (limits.session_take_profit != null && snapshot.session_profit_loss >= limits.session_take_profit) {
        return { allowed: false, reason: 'Session take-profit reached.' };
    }
    if (limits.session_stop_loss != null && snapshot.session_profit_loss - stake < -limits.session_stop_loss) {
        return { allowed: false, reason: 'Potential loss would exceed the session stop-loss.' };
    }
    if (limits.max_consecutive_losses != null && snapshot.consecutive_losses >= limits.max_consecutive_losses) {
        return { allowed: false, reason: 'Maximum consecutive losses reached.' };
    }
    return { allowed: true };
};
