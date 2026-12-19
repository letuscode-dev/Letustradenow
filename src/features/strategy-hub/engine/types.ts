import type { StrategyConfigurationField } from '../strategies/registry';

export const DIGIT_CONTRACT_TYPES = ['DIGITOVER', 'DIGITUNDER', 'DIGITEVEN', 'DIGITODD', 'DIGITDIFF', 'DIGITMATCH'] as const;

export type DigitContractType = (typeof DIGIT_CONTRACT_TYPES)[number];
export type EngineState =
    | 'IDLE'
    | 'CONNECTING'
    | 'READY'
    | 'ANALYSING'
    | 'SIGNAL_DETECTED'
    | 'PURCHASING'
    | 'CONTRACT_ACTIVE'
    | 'SETTLING'
    | 'STOPPING'
    | 'STOPPED'
    | 'ERROR'
    | 'RECONNECTING';

export type EngineTick = {
    digit: number;
    epoch: number;
    quote: number;
    received_at: number;
};

export type TradingAccount = {
    balance: number;
    currency: string;
    is_virtual: boolean;
    loginid: string;
};

export type EngineSettings = {
    compound_profit: boolean;
    currency: string;
    duration: number;
    duration_unit: 't';
    initial_stake: number;
    martingale: boolean;
    martingale_multiplier: number;
    max_consecutive_losses?: number;
    max_martingale_steps?: number;
    max_purchase_price?: number;
    max_stake?: number;
    max_trade_exposure?: number;
    session_stop_loss?: number;
    session_take_profit?: number;
    symbol: string;
    strategy_settings: Record<string, boolean | string>;
};

export type StrategySignal = {
    barrier?: number;
    contract_type: DigitContractType;
    id?: string;
    metadata?: Record<string, unknown>;
};

export type StrategyContext = {
    account: TradingAccount;
    settings: EngineSettings;
    ticks: readonly EngineTick[];
};

export type StrategyRecoverySnapshot = { outstanding_loss: number; step: number; quoted_rate: number | null; calculated_stake: number | null };
export type StrategyRecovery = {
    readonly enabled: boolean;
    readonly snapshot: StrategyRecoverySnapshot;
    onSettlement: (profit: number) => void;
    calculate: (quote: ProposalQuote) => number;
    coversLoss: (quote: ProposalQuote) => boolean;
    onRecoveryPurchased: () => void;
};

export type EngineStrategy = {
    configuration_fields?: StrategyConfigurationField[];
    defer_signal_notifications?: boolean;
    description: string;
    evaluate_signal: (context: StrategyContext) => StrategySignal | null;
    get_tick_history_limit?: (settings: EngineSettings['strategy_settings']) => number;
    get_reporting_name?: (settings: EngineSettings['strategy_settings']) => string;
    live_setting_ids?: readonly string[];
    id: string;
    instant_recovery_setting?: string;
    create_recovery?: (settings: EngineSettings) => StrategyRecovery;
    initialize?: (context: StrategyContext) => void | Promise<void>;
    name: string;
    required_tick_history: number;
    tick_history_limit?: number;
    require_latest_tick?: boolean;
    reset?: () => void;
    validate_settings?: (settings: EngineSettings['strategy_settings']) => string | null;
    cleanup?: () => void | Promise<void>;
};

export type ContractParameters = {
    amount: number;
    barrier?: number;
    basis: 'stake';
    contract_type: DigitContractType;
    currency: string;
    duration: number;
    duration_unit: 't';
    symbol: string;
};

export type ProposalQuote = {
    ask_price: number;
    expires_at: number;
    id: string;
    payout: number;
};

export type PurchasedContract = {
    buy_price: number;
    contract_id: string;
    payout: number;
    purchase_time: number;
};

export type ContractUpdate = {
    buy_price?: number;
    contract_id: string;
    date_expiry?: number;
    entry_spot?: number;
    exit_spot?: number;
    is_sold?: boolean | number;
    payout?: number;
    profit?: number;
    status?: string;
};

export type Subscription = { unsubscribe: () => void };

/**
 * This interface is the only execution boundary. The dashboard injects a
 * Deriv-backed instance only after the user has authenticated.
 */
export type TradingGateway = {
    purchase: (proposal_id: string, max_price: number) => Promise<PurchasedContract>;
    purchase_direct?: (parameters: ContractParameters, max_price: number) => Promise<PurchasedContract>;
    reconcile_contract: (contract_id: string) => Promise<ContractUpdate | null>;
    request_proposal: (parameters: ContractParameters) => Promise<ProposalQuote>;
    subscribe_contract: (contract_id: string, on_update: (update: ContractUpdate) => void) => Subscription;
    supports_direct_purchase?: boolean;
};

export type EngineEvent = {
    at: number;
    detail: string;
    level: 'error' | 'info' | 'success' | 'warning';
};
