/**
 * Execution is intentionally not implemented in Phase 1. This boundary keeps
 * future strategy runners independent from XML/Blockly and prevents UI code
 * from creating purchase requests.
 */
export type StrategyExecutionState = 'idle' | 'ready' | 'running' | 'stopped';

/** This remains false until a directly coded strategy runner is introduced. */
export const IS_STRATEGY_EXECUTION_AVAILABLE = false;
