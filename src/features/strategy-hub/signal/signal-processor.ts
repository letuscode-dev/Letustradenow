import type { EngineTick, StrategySignal } from '../engine/types';

/** Bounded signal keys stop duplicate strategy output from triggering a second order. */
export class SignalProcessor {
    private readonly handled = new Set<string>();
    private readonly ordered_keys: string[] = [];

    constructor(private readonly capacity = 2000) {}

    clear() {
        this.handled.clear();
        this.ordered_keys.length = 0;
    }

    accept(strategy_id: string, tick: EngineTick, signal: StrategySignal) {
        const key = signal.id || `${strategy_id}:${tick.epoch}:${tick.quote}:${signal.contract_type}:${signal.barrier ?? ''}`;
        if (this.handled.has(key)) return false;

        this.handled.add(key);
        this.ordered_keys.push(key);
        if (this.ordered_keys.length > this.capacity) {
            const oldest = this.ordered_keys.shift();
            if (oldest) this.handled.delete(oldest);
        }
        return true;
    }
}
