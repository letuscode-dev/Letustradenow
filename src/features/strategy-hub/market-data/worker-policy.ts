/**
 * The engine's hot path is bounded O(1) work on the API event callback. A
 * Worker would add message-copy latency for this workload, so it is deferred
 * until a future strategy has demonstrably expensive analysis.
 */
export const shouldUseTickWorker = (estimated_analysis_cost_ms: number) => estimated_analysis_cost_ms > 2;
