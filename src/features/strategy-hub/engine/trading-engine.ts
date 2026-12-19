import { isProposalFresh,prepareDigitContract } from '../contract/contract-preparation';
import { classifyEngineError, type EngineError } from '../error-recovery/error-recovery';
import { RollingTickBuffer } from '../market-data/rolling-tick-buffer';
import { applySettlementToPerformance, EMPTY_SESSION_PERFORMANCE, type LatencyMetrics, LatencyTracker, type SessionPerformance } from '../performance/performance-stats';
import { checkPurchaseRisk } from '../risk/risk-management';
import { SessionManager } from '../session/session-manager';
import { SettlementProcessor } from '../settlement/contract-settlement';
import { SignalProcessor } from '../signal/signal-processor';
import { applyConfirmedSettlementToStake, getInitialStakeState, type StakeState, validateStakeSettings } from '../stake/stake-management';
import { floorStakeLimit, roundStake } from '../stake/stake-precision';
import type { TradeHistoryRecord } from '../trade-history/trade-history';
import { TradingStateMachine } from './state-machine';
import type {
    ContractParameters,
    ContractUpdate,
    EngineEvent,
    EngineSettings,
    EngineState,
    EngineStrategy,
    EngineTick,
    PurchasedContract,
    StrategyRecovery,
    StrategyRecoverySnapshot,
    StrategySignal,
    Subscription,
    TradingAccount,
    TradingGateway,
} from './types';

type ActiveContract = {
    balance_before_purchase: number;
    buy_price_confirmed: boolean;
    contract_type: string;
    id: string;
    is_recovery: boolean;
    journal_prefix: boolean;
    parameters: ContractParameters;
    recovery_plan?: ContractParameters;
    purchased_at: number;
    stake: number;
    strategy_name: string;
    subscription?: Subscription;
};

type ExecutedSignal = {
    at: number;
    barrier?: number;
    contract_type: string;
    strategy_id: string;
};

export type TradingEngineSnapshot = {
    recovery: StrategyRecoverySnapshot | null;
    recovery_account_id: string | null;
    recovery_strategy_id: string | null;
    active_contract: { account_id: string; amount: number; barrier?: number; contract_id: string; contract_type: string; currency: string; duration: number; is_recovery?: boolean; purchased_at: number; symbol: string; strategy_name?: string } | null;
    active_contract_id: string | null;
    instant_recovery_pending: boolean;
    error: string | null;
    events: readonly EngineEvent[];
    history: readonly TradeHistoryRecord[];
    latency: LatencyMetrics;
    last_signal: ExecutedSignal | null;
    performance: SessionPerformance;
    session_id: string | null;
    stake: StakeState;
    state: EngineState;
    strategy_id: string | null;
};

export type TradingEngineOptions = {
    execution_enabled: boolean;
    gateway?: TradingGateway;
    now?: () => number;
    strategies: readonly EngineStrategy[];
    tick_buffer_capacity?: number;
};

const latestEvents = (events: EngineEvent[], event: EngineEvent) => [event, ...events].slice(0, 100);
const elapsed = (from: number, to: number) => Math.max(0, to - from);
const conservativeBalance = (amount: number, currency: string) => {
    const rounded = roundStake(amount, currency);
    return rounded <= amount + Number.EPSILON * Math.max(1, Math.abs(amount)) * 4 ? rounded : floorStakeLimit(amount, currency);
};

/**
 * Centralized, headless trading coordinator. It has no UI, XML, Blockly, or
 * WebSocket ownership: callers feed shared API events directly into it.
 */
export class TradingEngine {
    private active_contract: ActiveContract | null = null;
    private account: TradingAccount | null = null;
    private current_settings: EngineSettings | null = null;
    private current_strategy: EngineStrategy | null = null;
    private pending_strategy_settings: EngineSettings['strategy_settings'] | null = null;
    private recovery: StrategyRecovery | null = null;
    private recovery_account_id: string | null = null;
    private recovery_strategy_id: string | null = null;
    private recovery_balance_cap = 0;
    private error: EngineError | null = null;
    private events: EngineEvent[] = [];
    private history: TradeHistoryRecord[] = [];
    private gateway?: TradingGateway;
    private last_signal: ExecutedSignal | null = null;
    private readonly latency = new LatencyTracker();
    private readonly listeners = new Set<() => void>();
    private readonly now: () => number;
    private pending_purchase = false;
    private instant_recovery_pending = false;
    private deferred_recovery: { parameters: ContractParameters; generation: number; settlement_started_at: number; finish_reporting: () => void } | null = null;
    private defer_notifications = false;
    private notification_pending = false;
    private connection_available = true;
    private connection_generation = 0;
    private performance: SessionPerformance = { ...EMPTY_SESSION_PERFORMANCE };
    private readonly session = new SessionManager();
    private readonly settlements = new SettlementProcessor();
    private readonly signals = new SignalProcessor();
    private stake: StakeState = { ...getInitialStakeState({ initial_stake: 1 }) };
    private readonly state_machine = new TradingStateMachine();
    private stop_requested = false;
    private unresolved_purchase = false;
    private readonly ticks: RollingTickBuffer;

    constructor(private readonly options: TradingEngineOptions) {
        this.gateway = options.gateway;
        this.now = options.now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
        this.ticks = new RollingTickBuffer(options.tick_buffer_capacity || 1000);
    }

    get snapshot(): TradingEngineSnapshot {
        return {
            recovery: this.recovery?.snapshot || null,
            recovery_account_id: this.recovery_account_id,
            recovery_strategy_id: this.recovery_strategy_id,
            active_contract: this.active_contract && (!this.recovery || this.active_contract.buy_price_confirmed) ? {
                account_id: this.account?.loginid || '',
                amount: this.active_contract.stake,
                barrier: this.active_contract.parameters.barrier,
                contract_id: this.active_contract.id,
                contract_type: this.active_contract.contract_type,
                currency: this.active_contract.parameters.currency,
                duration: this.active_contract.parameters.duration,
                is_recovery: this.active_contract.is_recovery,
                purchased_at: this.active_contract.purchased_at,
                symbol: this.active_contract.parameters.symbol,
                strategy_name: this.active_contract.strategy_name,
            } : null,
            active_contract_id: this.active_contract?.id || null,
            instant_recovery_pending: this.instant_recovery_pending,
            error: this.error?.message || null,
            events: this.events,
            history: this.history,
            latency: this.latency.snapshot(),
            last_signal: this.last_signal,
            performance: this.performance,
            session_id: this.session.id || null,
            stake: this.stake,
            state: this.state_machine.state,
            strategy_id: this.current_strategy?.id || null,
        };
    }

    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    get can_start() {
        return (
            this.options.execution_enabled &&
            Boolean(this.gateway) &&
            !this.unresolved_purchase &&
            !this.pending_purchase &&
            !this.active_contract &&
            !this.session.is_active &&
            (this.state_machine.state === 'IDLE' || this.state_machine.state === 'STOPPED')
        );
    }

    /** Rebinds the shared API transport after authorization or a reconnect; never during a purchase. */
    configure_gateway = (gateway?: TradingGateway) => {
        if (this.pending_purchase || this.unresolved_purchase || (!gateway && (this.session.is_active || this.active_contract))) return false;
        this.gateway = gateway;
        this.listeners.forEach(listener => listener());
        return true;
    };

    async start(strategy_id: string, settings: EngineSettings, account: TradingAccount) {
        if (!this.options.execution_enabled) {
            this.record('warning', 'Trading execution is disabled until Phase 3.');
            return false;
        }
        if (!this.gateway) throw new Error('No authorized trading gateway is configured.');
        if (this.unresolved_purchase) throw new Error('A previous purchase outcome is unresolved. Trading remains stopped safely.');
        if (this.pending_purchase || this.active_contract || this.session.is_active) throw new Error('A trading session is already active.');

        const strategy = this.options.strategies.find(candidate => candidate.id === strategy_id);
        if (!strategy) throw new Error('Selected strategy is unavailable.');
        if (strategy.create_recovery) settings = { ...settings, martingale: false, martingale_multiplier: 1, compound_profit: false };
        const stake_error = validateStakeSettings(settings);
        if (stake_error) throw new Error(stake_error);
        const strategy_error = strategy.validate_settings?.(settings.strategy_settings);
        if (strategy_error) throw new Error(strategy_error);
        const next_recovery = strategy.create_recovery?.(settings) || null;
        const initial_risk = checkPurchaseRisk(
            {
                available_balance: account.balance,
                max_consecutive_losses: settings.max_consecutive_losses,
                max_trade_exposure: settings.max_trade_exposure,
                maximum_stake: settings.max_stake,
                session_stop_loss: settings.session_stop_loss,
                session_take_profit: settings.session_take_profit,
            },
            { active_exposure: 0, consecutive_losses: 0, session_profit_loss: 0 },
            getInitialStakeState(settings).current_stake
        );
        if (!initial_risk.allowed) throw new Error(initial_risk.reason || 'Initial stake does not meet risk limits.');

        this.transition('CONNECTING');
        this.account = account;
        this.current_settings = settings;
        this.pending_strategy_settings = null;
        this.current_strategy = strategy;
        this.recovery = next_recovery;
        this.recovery_account_id = this.recovery ? account.loginid : null;
        this.recovery_strategy_id = this.recovery ? strategy.id : null;
        this.recovery_balance_cap = account.balance;
        this.error = null;
        this.performance = { ...EMPTY_SESSION_PERFORMANCE };
        this.history = [];
        this.last_signal = null;
        this.stake = getInitialStakeState(settings);
        this.stop_requested = false;
        this.ticks.clear();
        this.signals.clear();
        const { generation } = this.session.begin(account);

        try {
            await strategy.initialize?.({ account, settings, ticks: this.ticks.to_array() });
            if (!this.session.isCurrent(generation) || this.stop_requested) return false;
            this.transition('READY');
            this.transition('ANALYSING');
            this.record('success', `${strategy.name} is analysing live ticks.`);
            return true;
        } catch (error) {
            this.fail(error, false);
            return false;
        }
    }

    /** Receives a tick in the API event path; it never waits for React rendering. */
    ingest_tick = (tick: EngineTick) => {
        if (this.unresolved_purchase) return;
        if (this.current_strategy?.require_latest_tick && this.state_machine.state === 'RECONNECTING') return;
        const previous_tick = this.ticks.last();
        if (this.current_strategy?.require_latest_tick && previous_tick && tick.epoch < previous_tick.epoch) return;
        if (!this.ticks.push(tick)) return;
        if (this.state_machine.state !== 'ANALYSING' || !this.current_strategy || !this.current_settings || !this.account) return;
        if (this.ticks.size < this.current_strategy.required_tick_history || this.pending_purchase || this.active_contract) return;

        if (this.pending_strategy_settings) {
            if (this.current_strategy.validate_settings?.(this.pending_strategy_settings)) return;
            this.current_settings = { ...this.current_settings, strategy_settings: this.pending_strategy_settings };
            this.pending_strategy_settings = null;
        }

        let signal: StrategySignal | null = null;
        try {
            signal = this.current_strategy.evaluate_signal({
                account: this.account,
                settings: this.current_settings,
                ticks: this.ticks.to_array(this.current_strategy.get_tick_history_limit?.(this.current_settings.strategy_settings) ?? this.current_strategy.tick_history_limit),
            });
        } catch (error) {
            this.fail(error, false);
            return;
        }
        if (!signal || !this.signals.accept(this.current_strategy.id, tick, signal)) return;

        const already_deferring = this.defer_notifications;
        if (this.current_strategy.defer_signal_notifications) this.defer_notifications = true;
        try {
            this.transition('SIGNAL_DETECTED');
            const risk_started_at = this.now();
            const risk = this.recovery?.enabled && this.recovery.snapshot.outstanding_loss > 0 ? { allowed: true, reason: undefined } : checkPurchaseRisk(
                {
                    available_balance: this.account.balance,
                    max_consecutive_losses: this.current_settings.max_consecutive_losses,
                    max_martingale_steps: this.current_settings.max_martingale_steps,
                    max_trade_exposure: this.current_settings.max_trade_exposure,
                    maximum_stake: this.current_settings.max_stake,
                    session_stop_loss: this.current_settings.session_stop_loss,
                    session_take_profit: this.current_settings.session_take_profit,
                },
                {
                    active_exposure: this.active_contract?.stake || 0,
                    consecutive_losses: this.performance.consecutive_losses,
                    session_profit_loss: this.performance.session_profit_loss,
                },
                this.stake.current_stake
            );
            this.latency.record_local(elapsed(tick.received_at, this.now()));
            if (!risk.allowed) {
                this.record('warning', risk.reason || 'Risk validation rejected the signal.');
                this.transition('ANALYSING');
                return;
            }
            const name = this.current_strategy.get_reporting_name?.(this.current_settings.strategy_settings);
            this.record('info', `${name ? `${name} | ` : ''}Signal accepted: ${signal.contract_type} barrier ${signal.barrier ?? 'none'} after ${elapsed(risk_started_at, this.now()).toFixed(2)} ms of risk validation.`);
            void this.purchase(signal, this.session.current_generation, tick);
        } finally {
            if (!already_deferring && this.defer_notifications && !this.deferred_recovery) this.flushNotifications();
        }
    };

    /** Stop invalidates all not-yet-sent work; an already purchased contract is settled safely. */
    async stop(reason = 'Trading stopped by user.') {
        this.stop_requested = true;
        if (this.state_machine.state === 'IDLE') this.transition('STOPPED');
        else if (this.state_machine.state === 'ERROR' && !this.unresolved_purchase) this.transition('STOPPED');
        else if (this.state_machine.state !== 'STOPPED' && this.state_machine.state !== 'ERROR') this.transition('STOPPING');

        this.session.stop();
        if (!this.active_contract && !this.pending_purchase) {
            await this.cleanupStrategy();
            if (this.state_machine.state === 'STOPPING') this.transition('STOPPED');
        }
        this.record('info', reason);
    }

    /** Account changes never migrate a live session or resume trading automatically. */
    async set_account(account: TradingAccount) {
        if (this.account?.loginid && this.account.loginid !== account.loginid && (this.active_contract || this.pending_purchase || this.session.is_active)) {
            await this.stop('Account changed; the trading session was stopped safely.');
            return false;
        }
        this.account = account;
        this.session.set_idle_account(account);
        return true;
    }

    /** A market switch clears analysis when idle and safely stops an active session. */
    async set_market(symbol: string) {
        if (this.current_settings?.symbol === symbol) return true;
        if (this.session.is_active || this.active_contract || this.pending_purchase) {
            await this.stop('Market changed; the trading session was stopped safely.');
            return false;
        }
        this.ticks.clear();
        if (this.current_settings) this.current_settings = { ...this.current_settings, symbol };
        return true;
    }

    /** The shared API owner calls this after connection changes. Purchases are never replayed. */
    async on_connection_change(connected: boolean) {
        if (!connected && this.connection_available) this.connection_generation += 1;
        this.connection_available = connected;
        if (this.unresolved_purchase) return;
        if ((!this.session.is_active && !this.active_contract) || this.state_machine.state === 'STOPPED') return;
        if (!connected) {
            if (this.current_strategy?.require_latest_tick) this.ticks.clear();
            this.transition('RECONNECTING');
            this.record('warning', 'Connection interrupted; waiting to reconcile the active contract.');
            return;
        }
        if (!this.gateway) return;

        try {
            if (this.active_contract) {
                const update = await this.gateway.reconcile_contract(this.active_contract.id);
                if (update) this.handle_contract_update(update);
                if (this.active_contract) {
                    this.subscribe_to_contract(this.active_contract.id);
                    if (this.state_machine.state === 'RECONNECTING') this.transition('CONTRACT_ACTIVE');
                    if (this.stop_requested) this.transition('STOPPING');
                }
            } else if (!this.stop_requested && this.state_machine.state === 'RECONNECTING') {
                this.transition('ANALYSING');
            }
        } catch (error) {
            this.fail(error, false);
        }
    }

    dispose = () => {
        this.active_contract?.subscription?.unsubscribe();
        this.active_contract = null;
        void this.cleanupStrategy();
        this.listeners.clear();
    };

    reset_session = () => {
        if (this.session.is_active || this.active_contract || this.pending_purchase) return false;
        this.error = null;
        this.events = [];
        this.history = [];
        this.last_signal = null;
        this.performance = { ...EMPTY_SESSION_PERFORMANCE };
        this.stake = this.current_settings ? getInitialStakeState(this.current_settings) : { current_stake: 0, martingale_level: 0 };
        this.listeners.forEach(listener => listener());
        return true;
    };

    /** Dashboard controls may update inactive settings, but never start or alter a live session. */
    configure_idle = (settings: EngineSettings) => {
        if (this.session.is_active || this.active_contract || this.pending_purchase || this.unresolved_purchase) return false;
        this.current_settings = settings;
        this.stake = getInitialStakeState(settings);
        this.listeners.forEach(listener => listener());
        return true;
    };

    /** Queue permitted live changes; the next eligible tick applies them without restarting recovery or the session. */
    update_live_strategy_settings = (changes: EngineSettings['strategy_settings']) => {
        if (!this.session.is_active || !this.current_strategy || !this.current_settings || !this.current_strategy.live_setting_ids) return false;
        if (Object.keys(changes).some(key => !this.current_strategy!.live_setting_ids!.includes(key))) return false;
        const next = { ...(this.pending_strategy_settings || this.current_settings.strategy_settings), ...changes };
        const previous = this.pending_strategy_settings || this.current_settings.strategy_settings;
        if (Object.keys(changes).every(key => previous[key] === next[key])) return true;
        this.pending_strategy_settings = next;
        this.last_signal = null;
        const name = this.current_strategy.get_reporting_name?.(next) || this.current_strategy.name;
        this.record('info', `${name} settings changed; new entries will use the updated settings on a fresh tick.`);
        return true;
    };

    private async purchase(signal: StrategySignal, generation: number, signal_tick?: EngineTick, prepared?: ContractParameters, is_recovery = false) {
        if (!this.gateway || !this.current_settings || !this.session.isCurrent(generation) || this.stop_requested || this.pending_purchase || this.unresolved_purchase) return;

        this.pending_purchase = true;
        this.instant_recovery_pending = is_recovery;
        this.transition('PURCHASING');
        let purchase_sent = false;
        const balance_before_purchase = this.account?.balance ?? 0;
        const is_payout_recovery = Boolean(this.recovery?.enabled && this.recovery.snapshot.outstanding_loss > 0);
        try {
            let parameters = prepared || prepareDigitContract(this.current_settings, signal, this.stake.current_stake);
            let purchased: PurchasedContract | null;
            if (is_payout_recovery) {
                const result = await this.executePayoutRecovery(parameters, generation, signal_tick, () => { purchase_sent = true; });
                if (!result) return;
                purchased = result.purchased;
                parameters = result.parameters;
                this.recovery?.onRecoveryPurchased();
            } else {
                purchased = await this.execute_purchase(parameters, generation, signal_tick, () => { purchase_sent = true; });
            }
            if (!purchased) return;
            this.attach_contract(purchased, parameters, balance_before_purchase, is_recovery);
        } catch (error) {
            if (is_payout_recovery && !purchase_sent) {
                await this.stop(`Recovery stopped: ${error instanceof Error ? error.message : 'Unable to obtain a valid payout.'}`);
            } else {
                this.fail(error, purchase_sent);
            }
        } finally {
            this.pending_purchase = false;
            this.instant_recovery_pending = false;
            const deferred = this.deferred_recovery;
            this.deferred_recovery = null;
            if (deferred && !this.stop_requested && this.session.isCurrent(deferred.generation) && this.state_machine.state === 'SETTLING') {
                void this.purchase({ contract_type: deferred.parameters.contract_type, barrier: deferred.parameters.barrier }, deferred.generation, undefined, deferred.parameters, true);
                this.record('info', `Instant recovery request dispatched in ${elapsed(deferred.settlement_started_at, this.now()).toFixed(3)} ms of local processing.`);
            }
            deferred?.finish_reporting();
            if (this.defer_notifications && !this.deferred_recovery) this.flushNotifications();
            if (!this.pending_purchase && !this.active_contract && !this.stop_requested && this.state_machine.state === 'PURCHASING') this.transition('ANALYSING');
            if (!this.pending_purchase && !this.active_contract && this.stop_requested && this.state_machine.state === 'STOPPING') {
                await this.cleanupStrategy();
                this.transition('STOPPED');
            }
        }
    }

    private async execute_purchase(parameters: ContractParameters, generation: number, signal_tick: EngineTick | undefined, on_purchase_sent: () => void): Promise<PurchasedContract | null> {
        if (!this.gateway || !this.current_settings) return null;
        if (!signal_tick && !this.connection_available) return null;
        const connection_generation = this.connection_generation;
        const max_price = this.current_settings.max_purchase_price || parameters.amount;
        if (this.gateway.supports_direct_purchase && this.gateway.purchase_direct) {
            if (!this.session.isCurrent(generation) || this.stop_requested) return null;
            on_purchase_sent();
            const sent_at = this.now();
            const purchased = await this.gateway.purchase_direct(parameters, max_price);
            this.latency.record_purchase_network(elapsed(sent_at, this.now()));
            return purchased;
        }

        const proposal = await this.gateway.request_proposal(parameters);
        if (signal_tick && this.current_strategy?.require_latest_tick && this.ticks.last() !== signal_tick) {
            this.record('info', 'Signal expired before the proposal arrived; waiting for a fresh tick.');
            return null;
        }
        if (!isProposalFresh(proposal.expires_at, Date.now())) throw Object.assign(new Error('Proposal has expired.'), { code: 'ProposalExpired' });
        if (proposal.ask_price > max_price) throw new Error('Proposal price exceeds the maximum purchase price.');
        if (!signal_tick && (!this.connection_available || connection_generation !== this.connection_generation)) return null;
        if (!this.session.isCurrent(generation) || this.stop_requested) return null;

        on_purchase_sent();
        const sent_at = this.now();
        const purchased = await this.gateway.purchase(proposal.id, max_price);
        this.latency.record_purchase_network(elapsed(sent_at, this.now()));
        return purchased;
    }

    /** Quotes the selected contract, then validates a fresh quote at the calculated stake. */
    private async executePayoutRecovery(parameters: ContractParameters, generation: number, signal_tick: EngineTick | undefined, on_purchase_sent: () => void) {
        const gateway = this.gateway;
        const recovery = this.recovery;
        const settings = this.current_settings;
        if (!gateway || !recovery || !settings || !this.account) throw new Error('Recovery execution is unavailable.');
        const reporting_name = this.current_strategy?.get_reporting_name?.(settings.strategy_settings);
        const reporting_prefix = reporting_name ? `${reporting_name} | ` : '';
        if (settings.max_martingale_steps != null && recovery.snapshot.step >= settings.max_martingale_steps) {
            await this.stop('Maximum recovery steps reached.');
            return null;
        }
        const connection_generation = this.connection_generation;
        const stillValid = () => this.session.isCurrent(generation) && !this.stop_requested && this.connection_available &&
            connection_generation === this.connection_generation && (!signal_tick || !this.current_strategy?.require_latest_tick || this.ticks.last() === signal_tick);
        const quote_started_at = this.now();
        const quoted = await gateway.request_proposal(parameters);
        if (!stillValid()) return null;
        if (!quoted.id || !isProposalFresh(quoted.expires_at, Date.now())) throw new Error('Recovery proposal is missing or expired.');
        let amount = recovery.calculate(quoted);
        const checkRecoveryRisk = (stake: number) => {
            if (!this.account || !Number.isFinite(this.account.balance) || !Number.isFinite(this.recovery_balance_cap)) {
                return { allowed: false, reason: 'Account balance is unavailable; recovery was stopped.' };
            }
            return checkPurchaseRisk({
                available_balance: Math.min(this.account.balance, this.recovery_balance_cap),
                max_consecutive_losses: settings.max_consecutive_losses,
                max_trade_exposure: settings.max_trade_exposure,
                maximum_stake: settings.max_stake,
                session_stop_loss: settings.session_stop_loss,
                session_take_profit: settings.session_take_profit,
            }, { active_exposure: 0, consecutive_losses: this.performance.consecutive_losses, session_profit_loss: this.performance.session_profit_loss }, stake);
        };
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const risk = checkRecoveryRisk(amount);
            if (!risk.allowed) {
                await this.stop(`Recovery stopped: ${risk.reason || 'Stake exceeds a risk limit.'}`);
                return null;
            }
            const final_parameters = { ...parameters, amount };
            const final_quote = await gateway.request_proposal(final_parameters);
            const final_quote_received_at = this.now();
            if (!stillValid()) return null;
            if (!final_quote.id || !isProposalFresh(final_quote.expires_at, Date.now())) throw new Error('Recovery proposal is missing or expired.');
            if (!Number.isFinite(final_quote.ask_price) || final_quote.ask_price <= 0 || final_quote.ask_price > amount ||
                (settings.max_purchase_price != null && final_quote.ask_price > settings.max_purchase_price)) throw new Error('Recovery proposal exceeds the permitted price.');
            const covers = recovery.coversLoss(final_quote);
            const revised = recovery.calculate(final_quote);
            if (covers && revised === amount) {
                const finalRisk = checkRecoveryRisk(amount);
                if (!finalRisk.allowed) {
                    await this.stop(`Recovery stopped: ${finalRisk.reason || 'Stake exceeds a risk limit.'}`);
                    return null;
                }
                on_purchase_sent();
                const purchase_started_at = this.now();
                const pending = gateway.purchase(final_quote.id, final_quote.ask_price);
                this.record('info', `${reporting_prefix}Payout recovery ${parameters.contract_type} barrier ${parameters.barrier}: ${(recovery.snapshot.quoted_rate! * 100).toFixed(2)}% net, stake ${amount} ${settings.currency}, step ${recovery.snapshot.step + 1}; outstanding ${recovery.snapshot.outstanding_loss} ${settings.currency}.`);
                this.record('info', `Recovery final-quote calculation took ${elapsed(final_quote_received_at, purchase_started_at).toFixed(3)} ms locally; quote-to-purchase request took ${elapsed(quote_started_at, purchase_started_at).toFixed(3)} ms including proposal latency.`);
                const purchased = await pending;
                this.latency.record_purchase_network(elapsed(purchase_started_at, this.now()));
                return { parameters: final_parameters, purchased };
            }
            if (revised === amount) throw new Error('Recovery proposal does not cover the outstanding loss.');
            amount = revised;
        }
        throw new Error('Recovery payout changed repeatedly; trading stopped without a purchase.');
    }

    private attach_contract(purchased: PurchasedContract, parameters: ContractParameters, balance_before_purchase: number, is_recovery: boolean) {
        if (this.state_machine.state === 'STOPPING') {
            this.transition('CONTRACT_ACTIVE');
        } else {
            this.transition('CONTRACT_ACTIVE');
        }
        let recovery_plan: ContractParameters | undefined;
        const setting = this.current_strategy?.instant_recovery_setting;
        if (!is_recovery && setting && this.current_settings && this.current_settings.strategy_settings[setting] !== false && (!this.recovery || this.recovery.enabled)) {
            try {
                if (this.recovery) recovery_plan = { ...parameters, amount: this.current_settings.initial_stake };
                else {
                    const next = applyConfirmedSettlementToStake(this.stake, { profit_loss: 0, status: 'lost' }, this.current_settings);
                    if (!next.error) recovery_plan = prepareDigitContract(this.current_settings, { barrier: parameters.barrier, contract_type: parameters.contract_type }, next.state.current_stake);
                }
            } catch {
                this.record('warning', 'Instant recovery could not be prepared; the active contract will continue to be monitored.');
            }
        }
        this.active_contract = {
            balance_before_purchase,
            buy_price_confirmed: Number.isFinite(purchased.buy_price) && purchased.buy_price > 0,
            contract_type: parameters.contract_type,
            id: purchased.contract_id,
            is_recovery,
            journal_prefix: Boolean(this.current_strategy?.get_reporting_name),
            parameters,
            recovery_plan,
            purchased_at: purchased.purchase_time,
            stake: parameters.amount,
            strategy_name: (this.current_strategy && this.current_settings && this.current_strategy.get_reporting_name?.(this.current_settings.strategy_settings)) || this.current_strategy?.name || 'Unknown strategy',
        };
        if (this.recovery) {
            const actual = Number.isFinite(purchased.buy_price) && purchased.buy_price > 0 ? purchased.buy_price : parameters.amount;
            if (this.recovery.enabled) this.recovery_balance_cap = conservativeBalance(this.recovery_balance_cap - actual, parameters.currency);
            this.active_contract.stake = actual;
        }
        this.last_signal = {
            at: Date.now(),
            barrier: parameters.barrier,
            contract_type: parameters.contract_type,
            strategy_id: this.current_strategy?.id || '',
        };
        const strategy_name = this.active_contract.strategy_name;
        this.subscribe_to_contract(purchased.contract_id);
        if (this.stop_requested) this.transition('STOPPING');
        this.record('success', `${this.current_strategy?.get_reporting_name ? `${strategy_name} | ` : ''}Contract ${purchased.contract_id} purchased.`);
    }

    private subscribe_to_contract(contract_id: string) {
        if (!this.gateway || !this.active_contract) return;
        const active = this.active_contract;
        active.subscription?.unsubscribe();
        const subscription = this.gateway.subscribe_contract(contract_id, this.handle_contract_update);
        if (this.active_contract === active) active.subscription = subscription;
        else subscription.unsubscribe();
    }

    private handle_contract_update = (update: ContractUpdate) => {
        if (!this.active_contract || update.contract_id !== this.active_contract.id) return;
        const started_at = this.now();
        const active = this.active_contract;
        const setting = this.current_strategy?.instant_recovery_setting;
        const instant_enabled = Boolean(setting && this.current_settings?.strategy_settings[setting] !== false && (!this.recovery || this.recovery.enabled));
        if (instant_enabled && !this.connection_available && this.state_machine.state === 'RECONNECTING') return;
        const update_status = update.status?.toLowerCase();
        const is_finished = update_status === 'won' || update_status === 'lost' || update_status === 'sold';
        if (this.recovery && !active.buy_price_confirmed && Number.isFinite(update.buy_price) && Number(update.buy_price) > 0) {
            const actual = Number(update.buy_price);
            if (this.recovery.enabled) this.recovery_balance_cap = conservativeBalance(this.recovery_balance_cap + active.stake - actual, active.parameters.currency);
            active.stake = actual;
            active.buy_price_confirmed = true;
            if (!is_finished) this.notifyListeners();
        }
        if (this.recovery && is_finished && !active.buy_price_confirmed) return;
        if ((instant_enabled || this.recovery) && is_finished && !Number.isFinite(update.profit)) return;
        if (instant_enabled && !this.recovery && is_finished && !Number.isFinite(update.payout)) return;
        if ((instant_enabled || this.recovery) && is_finished && !update.is_sold) return;
        if ((instant_enabled || this.recovery) && ((update_status === 'lost' && Number(update.profit) >= 0) || (update_status === 'won' && Number(update.profit) < 0))) return;
        const settlement = this.settlements.accept(update);
        if (!settlement) return;

        if (instant_enabled) this.defer_notifications = true;
        this.transition('SETTLING');
        const status = settlement.status === 'won' || settlement.status === 'lost'
            ? settlement.status
            : settlement.profit_loss >= 0 ? 'won' : 'lost';
        const net_return = this.recovery ? Number((active.stake + settlement.profit_loss).toFixed(12)) : settlement.payout;
        const actual_payout = this.recovery ? Math.max(0, net_return) : settlement.payout;
        this.performance = applySettlementToPerformance(this.performance, {
            payout: actual_payout,
            profit_loss: settlement.profit_loss,
            stake: this.active_contract.stake,
            status,
        });
        const settings = this.current_settings;
        if (settings) {
            const before = this.recovery?.snapshot.outstanding_loss || 0;
            if (this.recovery?.enabled) this.recovery_balance_cap = conservativeBalance(this.recovery_balance_cap + net_return, settings.currency);
            try {
                this.recovery?.onSettlement(settlement.profit_loss);
            } catch (error) {
                this.stop_requested = true;
                this.record('error', error instanceof Error ? error.message : 'Recovery accounting failed; trading stopped.');
            }
            if (this.recovery?.enabled) {
                const after = this.recovery.snapshot.outstanding_loss;
                this.record('info', `${active.journal_prefix ? `${active.strategy_name} | ` : ''}Recovery: ${status}, net ${settlement.profit_loss} ${settings.currency}; outstanding loss ${after} ${settings.currency}, step ${this.recovery.snapshot.step}.`);
                if (before > after) this.record('info', `Recovered ${Math.min(before, Math.max(0, settlement.profit_loss))} ${settings.currency}; remaining loss ${after} ${settings.currency}.`);
                if (before > 0 && after === 0) this.record('success', 'Outstanding recovery loss fully recovered.');
            }
            const next_stake = applyConfirmedSettlementToStake(this.stake, { profit_loss: settlement.profit_loss, status }, settings);
            this.stake = next_stake.state;
            if (settings.martingale) this.record('info', `Martingale stake is ${this.stake.current_stake} ${settings.currency} after ${status}.`);
            this.performance = { ...this.performance, current_martingale_level: this.stake.martingale_level };
            if (next_stake.error) {
                this.stop_requested = true;
                this.record('warning', next_stake.error);
            }
            if (this.reachedSessionLimit(settings)) {
                this.stop_requested = true;
                this.record('warning', 'A session risk limit was reached; no further entries will be sent.');
            }
        }
        const finish_reporting = () => {
            this.history = [
                {
                    account_id: this.account?.loginid,
                    barrier: active.parameters.barrier == null ? '' : String(active.parameters.barrier),
                    contract_id: settlement.contract_id,
                    contract_type: active.contract_type,
                    currency: active.parameters.currency,
                    duration: `${active.parameters.duration} ticks`,
                    entry_spot: settlement.entry_spot == null ? '' : String(settlement.entry_spot),
                    exit_spot: settlement.exit_spot == null ? '' : String(settlement.exit_spot),
                    market: active.parameters.symbol,
                    payout: String(actual_payout),
                    profit_loss: String(settlement.profit_loss),
                    purchased_at: active.purchased_at,
                    stake: String(active.stake),
                    status,
                    strategy_name: active.strategy_name,
                    timestamp: new Date(settlement.settled_at * 1000).toISOString(),
                },
                ...this.history,
            ].slice(0, 500);
            this.latency.record_settlement_processing(elapsed(started_at, this.now()));
            this.record('success', `${active.journal_prefix ? `${active.strategy_name} | ` : ''}Contract ${settlement.contract_id} settled ${status} with ${settlement.profit_loss.toFixed(2)} P/L.`);
        };
        this.active_contract = null;

        let recovery_started = false;
        if (instant_enabled && settlement.status === 'lost' && (!this.account || !Number.isFinite(this.account.balance) || !Number.isFinite(active.balance_before_purchase))) {
            this.stop_requested = true;
            this.record('warning', 'Account balance is unavailable; instant recovery and further entries are stopped.');
        }
        if (instant_enabled && !active.is_recovery && settlement.status === 'lost' && settlement.profit_loss < 0 && active.recovery_plan && !this.stop_requested && this.connection_available && this.session.is_active && this.current_settings && this.account && Number.isFinite(this.account.balance) && Number.isFinite(active.balance_before_purchase) && (this.recovery?.enabled || active.recovery_plan.amount === this.stake.current_stake)) {
            const settings = this.current_settings;
            const risk = this.recovery?.enabled ? { allowed: true, reason: undefined } : checkPurchaseRisk({
                available_balance: Math.min(this.account.balance, roundStake(active.balance_before_purchase - active.stake, settings.currency)),
                max_consecutive_losses: settings.max_consecutive_losses,
                max_trade_exposure: settings.max_trade_exposure,
                maximum_stake: settings.max_stake,
                session_stop_loss: settings.session_stop_loss,
                session_take_profit: settings.session_take_profit,
            }, {
                active_exposure: 0,
                consecutive_losses: this.performance.consecutive_losses,
                session_profit_loss: this.performance.session_profit_loss,
            }, active.recovery_plan.amount);
            if (risk.allowed) {
                const generation = this.session.current_generation;
                this.record('info', `${active.journal_prefix ? `${active.strategy_name} | ` : ''}Instant recovery: ${active.recovery_plan.contract_type} barrier ${active.recovery_plan.barrier}, stake ${active.recovery_plan.amount} ${settings.currency}.`);
                if (this.pending_purchase) this.deferred_recovery = { finish_reporting, generation, parameters: active.recovery_plan, settlement_started_at: started_at };
                else {
                    void this.purchase({ barrier: active.recovery_plan.barrier, contract_type: active.recovery_plan.contract_type }, generation, undefined, active.recovery_plan, true);
                    this.record('info', `Instant recovery request dispatched in ${elapsed(started_at, this.now()).toFixed(3)} ms of local processing.`);
                }
                recovery_started = true;
            } else {
                this.record('warning', risk.reason || 'Risk validation rejected instant recovery.');
            }
        }
        if (!this.deferred_recovery) finish_reporting();
        active.subscription?.unsubscribe();
        if (this.stop_requested) {
            void this.cleanupStrategy().then(() => this.transition('STOPPED'));
        } else if (!recovery_started) {
            this.transition('ANALYSING');
        }
        if (instant_enabled && !this.deferred_recovery) this.flushNotifications();
    };

    private reachedSessionLimit(settings: EngineSettings) {
        return (
            (settings.session_take_profit != null && this.performance.session_profit_loss >= settings.session_take_profit) ||
            (settings.session_stop_loss != null && this.performance.session_profit_loss <= -settings.session_stop_loss) ||
            (settings.max_consecutive_losses != null && this.performance.consecutive_losses >= settings.max_consecutive_losses)
        );
    }

    private async cleanupStrategy() {
        const strategy = this.current_strategy;
        this.current_strategy = null;
        this.current_settings = null;
        this.pending_strategy_settings = null;
        this.session.stop();
        await strategy?.cleanup?.();
    }

    private fail(error: unknown, during_purchase: boolean) {
        this.error = classifyEngineError(error, during_purchase);
        if (this.error.kind === 'unknown_purchase_outcome') this.unresolved_purchase = true;
        if (this.state_machine.state !== 'ERROR') this.transition('ERROR');
        this.record('error', this.error.message);
    }

    private record(level: EngineEvent['level'], detail: string) {
        this.events = latestEvents(this.events, { at: Date.now(), detail, level });
        this.notifyListeners();
    }

    private transition(next: EngineState) {
        this.state_machine.transition(next);
        this.notifyListeners();
    }

    private notifyListeners() {
        if (this.defer_notifications) this.notification_pending = true;
        else this.listeners.forEach(listener => listener());
    }

    private flushNotifications() {
        this.defer_notifications = false;
        if (!this.notification_pending) return;
        this.notification_pending = false;
        this.listeners.forEach(listener => listener());
    }
}
