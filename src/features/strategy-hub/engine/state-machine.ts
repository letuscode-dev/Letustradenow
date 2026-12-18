import type { EngineState } from './types';

const ALLOWED_TRANSITIONS: Record<EngineState, EngineState[]> = {
    ANALYSING: ['SIGNAL_DETECTED', 'STOPPING', 'ERROR', 'RECONNECTING'],
    CONNECTING: ['READY', 'STOPPING', 'ERROR', 'RECONNECTING'],
    CONTRACT_ACTIVE: ['SETTLING', 'STOPPING', 'ERROR', 'RECONNECTING'],
    ERROR: ['STOPPED', 'RECONNECTING'],
    IDLE: ['CONNECTING', 'STOPPED'],
    PURCHASING: ['CONTRACT_ACTIVE', 'ANALYSING', 'STOPPING', 'ERROR', 'RECONNECTING'],
    READY: ['ANALYSING', 'STOPPING', 'ERROR', 'RECONNECTING'],
    RECONNECTING: ['ANALYSING', 'CONTRACT_ACTIVE', 'SETTLING', 'STOPPING', 'ERROR'],
    SETTLING: ['ANALYSING', 'PURCHASING', 'STOPPING', 'STOPPED', 'ERROR'],
    SIGNAL_DETECTED: ['PURCHASING', 'ANALYSING', 'STOPPING', 'ERROR'],
    STOPPED: ['CONNECTING', 'IDLE'],
    STOPPING: ['CONTRACT_ACTIVE', 'SETTLING', 'STOPPED', 'ERROR', 'RECONNECTING'],
};

export const canTransition = (from: EngineState, to: EngineState) => from === to || ALLOWED_TRANSITIONS[from].includes(to);

export class TradingStateMachine {
    private current: EngineState = 'IDLE';

    get state() {
        return this.current;
    }

    transition(next: EngineState) {
        if (!canTransition(this.current, next)) {
            throw new Error(`Invalid trading state transition: ${this.current} -> ${next}`);
        }
        this.current = next;
        return this.current;
    }
}
