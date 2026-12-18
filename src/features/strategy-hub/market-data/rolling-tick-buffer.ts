import type { EngineTick } from '../engine/types';

const getPipDecimals = (pip?: number) => {
    if (!pip) return 2;
    const [coefficient, exponent = '0'] = String(pip).toLowerCase().split('e');
    return Math.max(0, Math.min(8, (coefficient.split('.')[1]?.length ?? 0) - Number(exponent)));
};

/** Preserves trailing zero precision, such as 100.20 -> digit 0. */
export const extractTickDigit = (quote: number, pip?: number) => {
    const price = Number(quote);
    if (!Number.isFinite(price)) return 0;
    const digits = price.toFixed(getPipDecimals(pip)).replace(/\D/g, '');
    return Number(digits[digits.length - 1] ?? 0);
};

/** A fixed-capacity ring buffer keeps the hot tick path O(1) and allocation-light. */
export class RollingTickBuffer {
    private readonly buffer: Array<EngineTick | undefined>;
    private count = 0;
    private last_key = '';
    private next = 0;

    constructor(readonly capacity = 1000) {
        if (!Number.isInteger(capacity) || capacity < 1) throw new Error('Tick buffer capacity must be positive.');
        this.buffer = new Array<EngineTick | undefined>(capacity);
    }

    clear() {
        this.buffer.fill(undefined);
        this.count = 0;
        this.last_key = '';
        this.next = 0;
    }

    get size() {
        return this.count;
    }

    last() {
        if (!this.count) return undefined;
        return this.buffer[(this.next - 1 + this.capacity) % this.capacity];
    }

    push(tick: EngineTick) {
        if (!Number.isFinite(tick.epoch) || !Number.isFinite(tick.quote)) return false;
        const key = `${tick.epoch}:${tick.quote}`;
        if (key === this.last_key) return false;

        this.buffer[this.next] = tick;
        this.next = (this.next + 1) % this.capacity;
        this.count = Math.min(this.count + 1, this.capacity);
        this.last_key = key;
        return true;
    }

    to_array(limit = this.count): EngineTick[] {
        const count = Math.min(this.count, Math.max(0, limit));
        const start = (this.next - count + this.capacity) % this.capacity;
        const ticks: EngineTick[] = [];
        for (let index = 0; index < count; index += 1) {
            const tick = this.buffer[(start + index) % this.capacity];
            if (tick) ticks.push(tick);
        }
        return ticks;
    }
}
