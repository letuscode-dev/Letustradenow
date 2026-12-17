export type SessionPerformance = {
    consecutive_losses: number;
    consecutive_wins: number;
    current_martingale_level: number;
    maximum_drawdown: number;
    session_profit_loss: number;
    total_losses: number;
    total_payout: number;
    total_stake: number;
    total_trades: number;
    total_wins: number;
};

export const EMPTY_SESSION_PERFORMANCE: SessionPerformance = {
    consecutive_losses: 0,
    consecutive_wins: 0,
    current_martingale_level: 0,
    maximum_drawdown: 0,
    session_profit_loss: 0,
    total_losses: 0,
    total_payout: 0,
    total_stake: 0,
    total_trades: 0,
    total_wins: 0,
};

export const getWinRate = ({ total_trades, total_wins }: SessionPerformance) =>
    total_trades ? (total_wins / total_trades) * 100 : 0;
