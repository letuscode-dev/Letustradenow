import type { TradingAccount } from '../engine/types';

/** Monotonically increasing generations invalidate in-flight work after Stop. */
export class SessionManager {
    private account: TradingAccount | null = null;
    private active = false;
    private generation = 0;
    private session_id = '';

    begin(account: TradingAccount) {
        if (this.active) throw new Error('A trading session is already active.');
        this.active = true;
        this.account = account;
        this.generation += 1;
        this.session_id = `strategy-hub-${Date.now()}-${this.generation}`;
        return { generation: this.generation, session_id: this.session_id };
    }

    get active_account() {
        return this.account;
    }

    get is_active() {
        return this.active;
    }

    get current_generation() {
        return this.generation;
    }

    get id() {
        return this.session_id;
    }

    isCurrent(generation: number) {
        return this.active && generation === this.generation;
    }

    stop() {
        this.active = false;
        this.generation += 1;
        this.session_id = '';
        return this.generation;
    }

    set_idle_account(account: TradingAccount) {
        if (this.active) return false;
        this.account = account;
        return true;
    }
}
