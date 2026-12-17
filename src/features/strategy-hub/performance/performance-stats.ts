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

export type LatencyMetrics = {
    average_local_processing_ms: number | null;
    average_purchase_network_ms: number | null;
    average_settlement_processing_ms: number | null;
    p95_local_processing_ms: number | null;
    p95_purchase_network_ms: number | null;
    p95_settlement_processing_ms: number | null;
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

export const EMPTY_LATENCY_METRICS: LatencyMetrics = {
    average_local_processing_ms: null,
    average_purchase_network_ms: null,
    average_settlement_processing_ms: null,
    p95_local_processing_ms: null,
    p95_purchase_network_ms: null,
    p95_settlement_processing_ms: null,
};

const calculatePercentile = (samples: number[]) => {
    if (!samples.length) return null;
    const sorted = [...samples].sort((left, right) => left - right);
    return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
};

const average = (samples: number[]) =>
    samples.length ? samples.reduce((total, sample) => total + sample, 0) / samples.length : null;

/** Bounded, real measured timings only; no values are inferred for unavailable stages. */
export class LatencyTracker {
    private readonly local_samples: number[] = [];
    private readonly purchase_samples: number[] = [];
    private readonly settlement_samples: number[] = [];

    constructor(private readonly capacity = 200) {}

    record_local(duration_ms: number) {
        this.record(this.local_samples, duration_ms);
    }

    record_purchase_network(duration_ms: number) {
        this.record(this.purchase_samples, duration_ms);
    }

    record_settlement_processing(duration_ms: number) {
        this.record(this.settlement_samples, duration_ms);
    }

    snapshot(): LatencyMetrics {
        return {
            average_local_processing_ms: average(this.local_samples),
            average_purchase_network_ms: average(this.purchase_samples),
            average_settlement_processing_ms: average(this.settlement_samples),
            p95_local_processing_ms: calculatePercentile(this.local_samples),
            p95_purchase_network_ms: calculatePercentile(this.purchase_samples),
            p95_settlement_processing_ms: calculatePercentile(this.settlement_samples),
        };
    }

    private record(samples: number[], duration_ms: number) {
        if (!Number.isFinite(duration_ms) || duration_ms < 0) return;
        samples.push(duration_ms);
        if (samples.length > this.capacity) samples.shift();
    }
}

export const applySettlementToPerformance = (
    performance: SessionPerformance,
    settlement: { payout: number; profit_loss: number; stake: number; status: 'lost' | 'won' }
): SessionPerformance => {
    const won = settlement.status === 'won';
    const session_profit_loss = performance.session_profit_loss + settlement.profit_loss;
    const maximum_drawdown = Math.max(performance.maximum_drawdown, Math.max(0, -session_profit_loss));

    return {
        ...performance,
        consecutive_losses: won ? 0 : performance.consecutive_losses + 1,
        consecutive_wins: won ? performance.consecutive_wins + 1 : 0,
        maximum_drawdown,
        session_profit_loss,
        total_losses: performance.total_losses + (won ? 0 : 1),
        total_payout: performance.total_payout + settlement.payout,
        total_stake: performance.total_stake + settlement.stake,
        total_trades: performance.total_trades + 1,
        total_wins: performance.total_wins + (won ? 1 : 0),
    };
};
