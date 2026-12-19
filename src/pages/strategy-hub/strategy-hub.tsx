import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import { api_base, LogTypes, MessageTypes } from '@/external/bot-skeleton';
import { CONNECTION_STATUS } from '@/external/bot-skeleton/services/api/observables/connection-status-stream';
import { toEngineSettings } from '@/features/strategy-hub/config/engine-settings';
import {
    DEFAULT_STRATEGY_HUB_CONFIG,
    isPayoutRecoveryStrategy,
    isStrategyHubConfigValid,
    loadStrategyHubPreferences,
    saveStrategyHubPreferences,
    type StrategyHubConfig,
    validateStrategyHubConfig,
} from '@/features/strategy-hub/config/strategy-config';
import { strategyHubEngine, useStrategyHubEngine } from '@/features/strategy-hub/engine/engine-store';
import { createDerivTradingGateway, type DerivApi, IS_STRATEGY_EXECUTION_AVAILABLE } from '@/features/strategy-hub/execution/strategy-execution';
import {
    buildTickChartPoints,
    calculateBarrierAnalysis,
    calculateCurrentDigitStreak,
    clampDigitBarrier,
} from '@/features/strategy-hub/market-data/market-analysis';
import { checkPurchaseRisk } from '@/features/strategy-hub/risk/risk-management';
import { getStakeDecimalPlaces, roundStake } from '@/features/strategy-hub/stake/stake-precision';
import { COMBINED_DIGIT_MOMENTUM_ID, getMomentumAnalysis, getMomentumMode, momentumModeLabel } from '@/features/strategy-hub/strategies/combined-digit-momentum';
import { getIdenticalDigitProAnalysis, IDENTICAL_DIGIT_PRO_ID } from '@/features/strategy-hub/strategies/identical-digit-pro';
import { getOverUnderAnalysis, OVER_UNDER_BOT_ID } from '@/features/strategy-hub/strategies/over-under-bot';
import { STRATEGY_REGISTRY } from '@/features/strategy-hub/strategies/registry';
import { toOpenStrategyHubTransaction, toStrategyHubTransaction } from '@/features/strategy-hub/transaction-bridge';
import { useApiBase } from '@/hooks/useApiBase';
import { useStore } from '@/hooks/useStore';
import { formatAnalysisPrice } from '@/pages/analysis/analysis-engine';
import { computeDigitDistribution } from '@/pages/analysis/digit-distribution';
import { useAnalysisMarketData } from '@/pages/analysis/use-analysis-market-data';
import './strategy-hub.scss';

const ANALYSIS_WINDOWS = [25, 50, 100, 250, 500, 1000];
const rememberPublished = (ids: Set<string>, id: string) => {
    ids.add(id);
    if (ids.size > 2000) ids.delete(ids.values().next().value as string);
};

const formatPercent = (value: number) => `${value.toFixed(1)}%`;
const titleize = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());

const signalLabel = (signal: { barrier?: number; contract_type: string } | null) => {
    if (!signal) return 'No signal';
    const direction = signal.contract_type === 'DIGITOVER' ? 'Digit Over' : 'Digit Under';
    const comparator = signal.contract_type === 'DIGITOVER' ? '>' : '<';
    return signal.barrier == null ? direction : `${direction} ${comparator} ${signal.barrier}`;
};

const strategyDefaults = (strategyId: string) => Object.fromEntries(
    (STRATEGY_REGISTRY.find(strategy => strategy.id === strategyId)?.configuration_fields || []).map(field => [
        field.id,
        field.default_value ?? (field.type === 'toggle' ? false : ''),
    ])
);

const TickChart = ({ points }: { points: string }) => (
    <div className='strategy-hub__tick-chart' aria-label='Live tick chart'>
        {points ? (
            <svg viewBox='0 0 640 180' preserveAspectRatio='none' role='img' aria-label='Live market price movement'>
                <defs>
                    <linearGradient id='strategy-hub-chart-fill' x1='0' x2='0' y1='0' y2='1'>
                        <stop offset='0%' stopColor='var(--brand-blue, #377cfc)' stopOpacity='0.28' />
                        <stop offset='100%' stopColor='var(--brand-blue, #377cfc)' stopOpacity='0' />
                    </linearGradient>
                </defs>
                <polyline className='strategy-hub__tick-area' points={`0,180 ${points} 640,180`} />
                <polyline className='strategy-hub__tick-line' points={points} />
            </svg>
        ) : (
            <p>Waiting for live market data.</p>
        )}
    </div>
);

const StrategyHub = () => {
    const { client, journal, summary_card, transactions } = useStore();
    const { connectionStatus, isAuthorized } = useApiBase();
    const engineSnapshot = useStrategyHubEngine();
    const [config, setConfig] = useState<StrategyHubConfig>(loadStrategyHubPreferences);
    const [analysisWindow, setAnalysisWindow] = useState(100);
    const [barrier, setBarrier] = useState(4);
    const [modeChangeTick, setModeChangeTick] = useState<string | null>(null);
    const lastLoggedStatus = useRef('');
    const publishedEventIds = useRef(new Set<string>());
    const publishedSettlementIds = useRef(new Set<string>());
    const publishedPurchaseIds = useRef(new Set<string>());
    const processEngineTick = useCallback((tick: { digit: number; epoch: number; quote: number }, receivedAt: number) => {
        strategyHubEngine.ingest_tick({ ...tick, received_at: receivedAt });
    }, []);
    const {
        error,
        lastUpdated,
        refresh,
        selectedSymbol,
        selectedSymbolInfo,
        setSelectedSymbol,
        status,
        symbols,
        ticks,
    } = useAnalysisMarketData(config.market || undefined, processEngineTick);

    useEffect(() => {
        saveStrategyHubPreferences(config);
    }, [config]);

    useEffect(() => {
        if (!selectedSymbol || config.market === selectedSymbol) return;
        setConfig(current => ({ ...current, market: selectedSymbol }));
    }, [config.market, selectedSymbol]);

    useEffect(() => {
        if (!client.is_logged_in) {
            if (!['IDLE', 'STOPPED'].includes(strategyHubEngine.snapshot.state)) {
                void strategyHubEngine.stop('Authentication is no longer available; trading was stopped safely.');
            }
            return;
        }
        void strategyHubEngine.set_account({
            balance: Number(client.balance),
            currency: client.currency || 'USD',
            is_virtual: Boolean(client.is_virtual),
            loginid: client.loginid || '',
        });
    }, [client.balance, client.currency, client.is_logged_in, client.is_virtual, client.loginid]);

    useEffect(() => {
        if (!isAuthorized && !['IDLE', 'STOPPED'].includes(strategyHubEngine.snapshot.state)) {
            void strategyHubEngine.stop('Authorization ended; trading was stopped safely.');
        }
    }, [isAuthorized]);

    useEffect(() => {
        const api = api_base.api as unknown as DerivApi | undefined;
        if (!isAuthorized || !client.is_logged_in || connectionStatus !== CONNECTION_STATUS.OPENED || !api) {
            strategyHubEngine.configure_gateway(undefined);
            return;
        }
        strategyHubEngine.configure_gateway(createDerivTradingGateway(api));
    }, [client.is_logged_in, connectionStatus, isAuthorized]);

    useEffect(() => {
        void strategyHubEngine.on_connection_change(connectionStatus === CONNECTION_STATUS.OPENED);
    }, [connectionStatus]);

    useEffect(() => {
        if (selectedSymbol) void strategyHubEngine.set_market(selectedSymbol);
    }, [selectedSymbol]);

    useEffect(() => {
        if (!selectedSymbol || (status !== 'live' && status !== 'error')) return;
        const signature = `${status}:${selectedSymbol}:${error}`;
        if (signature === lastLoggedStatus.current) return;
        lastLoggedStatus.current = signature;
        journal.pushMessage(
            status === 'live'
                ? `${selectedSymbolInfo?.displayName || selectedSymbol} live data stream connected.`
                : error || `${selectedSymbolInfo?.displayName || selectedSymbol} live data stream needs attention.`,
            status === 'error' ? MessageTypes.ERROR : MessageTypes.NOTIFY
        );
    }, [error, journal, selectedSymbol, selectedSymbolInfo?.displayName, status]);

    const selectedStrategy = useMemo(
        () => STRATEGY_REGISTRY.find(strategy => strategy.id === config.strategy_id),
        [config.strategy_id]
    );
    const isCombinedStrategy = selectedStrategy?.id === COMBINED_DIGIT_MOMENTUM_ID;
    const isOverUnderStrategy = selectedStrategy?.id === OVER_UNDER_BOT_ID;
    const isPayoutStrategy = isPayoutRecoveryStrategy(selectedStrategy?.id || '');
    const momentumModeField = isCombinedStrategy ? selectedStrategy?.configuration_fields?.find(field => field.id === 'momentum_mode') : undefined;
    const overUnderContractField = isOverUnderStrategy ? selectedStrategy?.configuration_fields?.find(field => field.id === 'contract_selection') : undefined;
    const recoveryConfigLocked = isPayoutRecoveryStrategy(engineSnapshot.strategy_id || '') && !['IDLE', 'STOPPED'].includes(engineSnapshot.state);
    const recoveryInfo = engineSnapshot.recovery_account_id === client.loginid && engineSnapshot.recovery_strategy_id === selectedStrategy?.id ? engineSnapshot.recovery : null;
    const engineSettings = useMemo(() => toEngineSettings(config, client.currency || 'USD'), [client.currency, config]);
    const stakeDecimals = getStakeDecimalPlaces(client.currency || 'USD');
    const validation = validateStrategyHubConfig(config, client.currency || 'USD');
    const configIsValid = isStrategyHubConfigValid(config, client.currency || 'USD');
    const strategySettingsError = selectedStrategy?.validate_settings?.(config.strategy_settings) || null;
    const distribution = useMemo(() => computeDigitDistribution(ticks, analysisWindow), [analysisWindow, ticks]);
    const barrierAnalysis = useMemo(
        () => calculateBarrierAnalysis(ticks, analysisWindow, barrier),
        [analysisWindow, barrier, ticks]
    );
    const streak = useMemo(() => calculateCurrentDigitStreak(ticks), [ticks]);
    const chartPoints = useMemo(() => buildTickChartPoints(ticks.slice(-80)), [ticks]);
    const latestDigits = useMemo(() => ticks.slice(-20), [ticks]);
    const identicalDigitAnalysis = useMemo(
        () => selectedStrategy?.id === IDENTICAL_DIGIT_PRO_ID ? getIdenticalDigitProAnalysis(ticks, config.strategy_settings) : null,
        [config.strategy_settings, selectedStrategy?.id, ticks]
    );
    const momentumAnalysis = useMemo(
        () => selectedStrategy?.id === COMBINED_DIGIT_MOMENTUM_ID ? getMomentumAnalysis(ticks, config.strategy_settings) : null,
        [config.strategy_settings, selectedStrategy?.id, ticks]
    );
    const overUnderAnalysis = useMemo(
        () => isOverUnderStrategy ? getOverUnderAnalysis(ticks, config.strategy_settings) : null,
        [config.strategy_settings, isOverUnderStrategy, ticks]
    );
    const overUnderStatus = (() => {
        if (engineSnapshot.strategy_id !== OVER_UNDER_BOT_ID) return overUnderAnalysis?.status;
        if (engineSnapshot.instant_recovery_pending || engineSnapshot.active_contract?.is_recovery) return 'Instant recovery active.';
        if (engineSnapshot.active_contract_id) return 'Contract active.';
        if (engineSnapshot.state === 'PURCHASING') return 'Submitting contract.';
        if (engineSnapshot.history[0]?.strategy_name === 'Over/Under Bot' && engineSnapshot.events.slice(0, 2).some(event => event.detail === 'Outstanding recovery loss fully recovered.')) return 'Recovery completed.';
        return overUnderAnalysis?.status;
    })();
    const latestMomentumTick = ticks[ticks.length - 1];
    const momentumSignal = modeChangeTick && latestMomentumTick && modeChangeTick === `${latestMomentumTick.epoch}:${latestMomentumTick.quote}` ? null : momentumAnalysis?.signal || null;
    const currentPrice = formatAnalysisPrice(distribution.lastPrice, selectedSymbolInfo?.pip);
    const accountBalance = client.is_logged_in ? Number(client.balance) : Number.NaN;
    const currentMarketName = selectedSymbolInfo?.displayName || selectedSymbol || 'Loading markets';
    const initialRisk = checkPurchaseRisk(
        {
            available_balance: accountBalance,
            max_consecutive_losses: engineSettings.max_consecutive_losses,
            max_trade_exposure: engineSettings.max_trade_exposure,
            maximum_stake: engineSettings.max_stake,
            session_stop_loss: engineSettings.session_stop_loss,
            session_take_profit: engineSettings.session_take_profit,
        },
        { active_exposure: 0, consecutive_losses: 0, session_profit_loss: 0 },
        roundStake(engineSettings.initial_stake, engineSettings.currency)
    );
    const authenticatedAccount = isAuthorized && client.is_logged_in && connectionStatus === CONNECTION_STATUS.OPENED && Number.isFinite(accountBalance);
    const marketIsReady = Boolean(selectedSymbol && selectedSymbolInfo?.exchangeIsOpen);
    const recoveryMessage = isPayoutStrategy && engineSnapshot.state === 'STOPPED'
        ? engineSnapshot.events.find(event => /recovery|limit|balance|stake/i.test(event.detail))?.detail
        : undefined;
    const canStart = IS_STRATEGY_EXECUTION_AVAILABLE
        && strategyHubEngine.can_start
        && Boolean(selectedStrategy)
        && configIsValid
        && !strategySettingsError
        && authenticatedAccount
        && marketIsReady
        && initialRisk.allowed;
    const canStop = !['IDLE', 'STOPPED'].includes(engineSnapshot.state);
    const controlNote = !selectedStrategy
        ? 'Select a directly coded strategy to configure this session.'
        : !authenticatedAccount
          ? 'Sign in to an authorized Deriv account before starting.'
          : !marketIsReady
            ? 'Select an open market that can provide a live tick stream.'
            : !validation.initial_stake
              ? `Enter a positive initial stake with no more than ${stakeDecimals} decimal places.`
              : !configIsValid
                ? 'Correct the highlighted configuration values before starting.'
                : strategySettingsError
                  ? strategySettingsError
                  : !initialRisk.allowed
                    ? initialRisk.reason || 'Initial stake does not meet the configured risk limits.'
                    : engineSnapshot.error || recoveryMessage || (recoveryConfigLocked ? isCombinedStrategy ? 'Momentum settings can be changed while running; stop the strategy to edit risk settings.' : 'Stop the strategy to edit its settings.' : 'Start sends genuine contracts only after your explicit confirmation.');
    const latestRiskWarning = engineSnapshot.events.find(event =>
        event.level === 'warning' && /(risk|limit|maximum|stop-loss|take-profit)/i.test(event.detail)
    );
    const strategyStatus = useMemo(() => {
        if (!identicalDigitAnalysis) return 'Select Identical Digit Pro to inspect its live conditions.';
        if (engineSnapshot.active_contract_id) return 'Contract active — waiting for settlement.';
        if (engineSnapshot.state === 'STOPPING') return 'Stopping new entries — monitoring the active contract.';
        if (engineSnapshot.error) return engineSnapshot.error;
        if (latestRiskWarning) return `Blocked by risk limits — ${latestRiskWarning.detail}`;
        if (identicalDigitAnalysis.signal) return `${signalLabel(identicalDigitAnalysis.signal)} signal ready.`;
        return identicalDigitAnalysis.waiting_condition;
    }, [engineSnapshot.active_contract_id, engineSnapshot.error, engineSnapshot.state, identicalDigitAnalysis, latestRiskWarning]);

    useEffect(() => {
        strategyHubEngine.configure_idle(engineSettings);
    }, [engineSettings]);

    useEffect(() => {
        const active = engineSnapshot.active_contract;
        if (!active || publishedPurchaseIds.current.has(active.contract_id)) return;
        rememberPublished(publishedPurchaseIds.current, active.contract_id);
        const contract = toOpenStrategyHubTransaction(active);
        transactions.pushTransaction(contract, active.account_id);
        if (active.account_id === client.loginid) summary_card.onBotContractEvent(contract);
    }, [client.loginid, engineSnapshot.active_contract, summary_card, transactions]);

    useEffect(() => {
        engineSnapshot.history.forEach(record => {
            const settlementId = `${record.contract_id}:${record.timestamp}`;
            if (publishedSettlementIds.current.has(settlementId)) return;
            rememberPublished(publishedSettlementIds.current, settlementId);

            const contract = toStrategyHubTransaction(record, record.currency || client.currency || 'USD');
            transactions.pushTransaction(contract, record.account_id);
            if (!record.account_id || record.account_id === client.loginid) summary_card.onBotContractEvent(contract);
            journal.onLogSuccess({
                extra: { currency: record.currency || client.currency || 'USD', profit: Number(record.profit_loss) || 0 },
                log_type: record.status === 'won' ? LogTypes.PROFIT : LogTypes.LOST,
            });
        });
    }, [client.currency, client.loginid, engineSnapshot.history, journal, summary_card, transactions]);

    useEffect(() => {
        engineSnapshot.events.forEach(event => {
            const eventId = `${event.at}:${event.level}:${event.detail}`;
            if (publishedEventIds.current.has(eventId)) return;
            rememberPublished(publishedEventIds.current, eventId);
            journal.pushMessage(event.detail, event.level === 'error' ? MessageTypes.ERROR : MessageTypes.NOTIFY);
        });
    }, [engineSnapshot.events, journal]);

    const updateConfig = <Key extends keyof StrategyHubConfig>(key: Key, value: StrategyHubConfig[Key]) => {
        setConfig(current => ({ ...current, [key]: value }));
    };

    const updateStrategyField = (id: string, value: boolean | string) => {
        if (isCombinedStrategy && ['momentum_mode', 'cluster_window', 'cluster_minimum'].includes(id)) {
            const last = ticks[ticks.length - 1];
            setModeChangeTick(last ? `${last.epoch}:${last.quote}` : null);
            const queued = strategyHubEngine.update_live_strategy_settings({ [id]: value });
            if (id === 'momentum_mode' && !queued) journal.pushMessage(`Combined Digit Momentum | ${momentumModeLabel({ ...config.strategy_settings, [id]: value })} selected.`, MessageTypes.NOTIFY);
        }
        setConfig(current => ({ ...current, strategy_settings: { ...current.strategy_settings, [id]: value } }));
    };

    const selectMarket = (market: string) => {
        updateConfig('market', market);
        setSelectedSymbol(market);
    };

    const selectStrategy = (strategyId: string) => {
        setConfig(current => ({
            ...current,
            strategy_id: strategyId,
            strategy_settings: strategyDefaults(strategyId),
        }));
    };

    const resetSettings = () => {
        setConfig({ ...DEFAULT_STRATEGY_HUB_CONFIG, market: selectedSymbol });
    };

    const startTrading = async () => {
        if (!canStart || !selectedStrategy) return;
        const api = api_base.api as unknown as DerivApi | undefined;
        if (!api) return;
        strategyHubEngine.configure_gateway(createDerivTradingGateway(api));
        try {
            const started = await strategyHubEngine.start(selectedStrategy.id, engineSettings, {
                balance: accountBalance,
                currency: client.currency || 'USD',
                is_virtual: Boolean(client.is_virtual),
                loginid: client.loginid || '',
            });
            if (!started) {
                journal.pushMessage('Strategy session did not start.', MessageTypes.NOTIFY);
            }
        } catch (startError) {
            journal.onError(startError instanceof Error ? startError : 'Unable to start the strategy session.');
        }
    };

    const stopTrading = () => {
        void strategyHubEngine.stop();
    };

    return (
        <main className='strategy-hub' aria-label='Strategy Hub'>
            <header className='strategy-hub__header'>
                <div>
                    <p className='strategy-hub__eyebrow'>Execution-ready workspace</p>
                    <h1>Strategy Hub</h1>
                    <p>Monitor live market data and run directly coded strategies through the centralized engine after explicit Start. Contracts and activity appear in the shared Summary, Transactions, and Journal panel.</p>
                </div>
                <div className={classNames('strategy-hub__connection', `strategy-hub__connection--${status}`)}>
                    <span aria-hidden='true' />
                    <div>
                        <strong>{status === 'live' ? 'Live market data' : titleize(status)}</strong>
                        <small>{titleize(String(connectionStatus || 'unknown'))}</small>
                    </div>
                </div>
            </header>

            <section className='strategy-hub__workspace'>
                <aside className='strategy-hub__panel strategy-hub__configuration'>
                    <div className='strategy-hub__panel-heading'>
                        <div>
                            <p className='strategy-hub__eyebrow'>Configuration</p>
                            <h2>Trading configuration</h2>
                        </div>
                        <span className='strategy-hub__currency'>{client.currency || '—'}</span>
                    </div>

                    <div className='strategy-hub__form'>
                        <label>
                            <span>Strategy</span>
                            <select
                                aria-label='Strategy selection'
                                disabled={recoveryConfigLocked}
                                value={config.strategy_id}
                                onChange={event => selectStrategy(event.target.value)}
                            >
                                <option value=''>No strategy selected</option>
                                {STRATEGY_REGISTRY.map(strategy => (
                                    <option key={strategy.id} value={strategy.id}>
                                        {strategy.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {!selectedStrategy ? <p className='strategy-hub__field-hint'>Choose Combined Digit Momentum above for momentum modes, or Over/Under Bot for crossover entries.</p> : null}
                        {momentumModeField ? (
                            <label>
                                <span>{momentumModeField.label}</span>
                                <select
                                    value={String(config.strategy_settings[momentumModeField.id] ?? momentumModeField.default_value ?? '')}
                                    onChange={event => updateStrategyField(momentumModeField.id, event.target.value)}
                                >
                                    {momentumModeField.values?.map(value => <option key={value.value} value={value.value}>{value.label}</option>)}
                                </select>
                            </label>
                        ) : null}
                        {overUnderContractField ? (
                            <label>
                                <span>{overUnderContractField.label}</span>
                                <select
                                    disabled={recoveryConfigLocked}
                                    value={String(config.strategy_settings[overUnderContractField.id] ?? overUnderContractField.default_value ?? '')}
                                    onChange={event => updateStrategyField(overUnderContractField.id, event.target.value)}
                                >
                                    {overUnderContractField.values?.map(value => <option key={value.value} value={value.value}>{value.label}</option>)}
                                </select>
                            </label>
                        ) : null}

                        <label>
                            <span>Market</span>
                            <select
                                aria-label='Market selection'
                                disabled={!symbols.length || recoveryConfigLocked}
                                value={selectedSymbol}
                                onChange={event => selectMarket(event.target.value)}
                            >
                                {!symbols.length ? <option value=''>Loading available markets…</option> : null}
                                {symbols.map(symbol => (
                                    <option key={symbol.symbol} value={symbol.symbol}>
                                        {symbol.displayName}{symbol.exchangeIsOpen ? '' : ' (closed)'}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <div className='strategy-hub__form-grid'>
                            <label>
                                <span>Initial stake</span>
                                <div className='strategy-hub__input-with-suffix'>
                                    <input
                                        aria-invalid={!validation.initial_stake}
                                        disabled={recoveryConfigLocked}
                                        inputMode='decimal'
                                        min={10 ** -stakeDecimals}
                                        step={10 ** -stakeDecimals}
                                        type='number'
                                        value={config.initial_stake}
                                        onChange={event => updateConfig('initial_stake', event.target.value)}
                                    />
                                    <small>{client.currency || 'USD'}</small>
                                </div>
                            </label>
                            <label>
                                <span>Duration</span>
                                <div className='strategy-hub__input-with-suffix'>
                                    <input
                                        aria-invalid={!validation.duration}
                                        disabled={recoveryConfigLocked}
                                        inputMode='numeric'
                                        min='1'
                                        step='1'
                                        type='number'
                                        value={config.duration}
                                        onChange={event => updateConfig('duration', event.target.value)}
                                    />
                                    <small>ticks</small>
                                </div>
                            </label>
                        </div>

                        <div className='strategy-hub__form-grid'>
                            <label>
                                <span>Take profit</span>
                                <div className='strategy-hub__input-with-suffix'>
                                    <input
                                        aria-invalid={!validation.take_profit}
                                        disabled={recoveryConfigLocked}
                                        inputMode='decimal'
                                        min='0'
                                        placeholder='No limit'
                                        step='0.01'
                                        type='number'
                                        value={config.take_profit}
                                        onChange={event => updateConfig('take_profit', event.target.value)}
                                    />
                                    <small>{client.currency || 'USD'}</small>
                                </div>
                            </label>
                            <label>
                                <span>Stop loss</span>
                                <div className='strategy-hub__input-with-suffix'>
                                    <input
                                        aria-invalid={!validation.stop_loss}
                                        disabled={recoveryConfigLocked}
                                        inputMode='decimal'
                                        min='0'
                                        placeholder='No limit'
                                        step='0.01'
                                        type='number'
                                        value={config.stop_loss}
                                        onChange={event => updateConfig('stop_loss', event.target.value)}
                                    />
                                    <small>{client.currency || 'USD'}</small>
                                </div>
                            </label>
                        </div>

                        <fieldset className='strategy-hub__toggle-group'>
                            <legend>Risk controls</legend>
                            {!isPayoutStrategy ? <label className='strategy-hub__toggle'>
                                <span>
                                    <strong>Martingale</strong>
                                    <small>Increase stake after a loss</small>
                                </span>
                                <input
                                    checked={config.martingale}
                                    type='checkbox'
                                    onChange={event => updateConfig('martingale', event.target.checked)}
                                />
                            </label> : null}
                            <div className='strategy-hub__form-grid'>
                                {!isPayoutStrategy ? <label>
                                    <span>Multiplier</span>
                                    <input
                                        aria-invalid={!validation.martingale_multiplier}
                                        disabled={!config.martingale}
                                        min='1'
                                        step='0.1'
                                        type='number'
                                        value={config.martingale_multiplier}
                                        onChange={event => updateConfig('martingale_multiplier', event.target.value)}
                                    />
                                </label> : null}
                                <label>
                                    <span>{isPayoutStrategy ? 'Maximum recovery steps' : 'Maximum steps'}</span>
                                    <input
                                        aria-invalid={!validation.max_martingale_steps}
                                        disabled={recoveryConfigLocked || (isPayoutStrategy ? config.strategy_settings.payout_recovery === false : !config.martingale)}
                                        min='0'
                                        placeholder='No limit'
                                        step='1'
                                        type='number'
                                        value={config.max_martingale_steps}
                                        onChange={event => updateConfig('max_martingale_steps', event.target.value)}
                                    />
                                </label>
                            </div>
                            <div className='strategy-hub__form-grid'>
                                <label>
                                    <span>Maximum stake</span>
                                    <div className='strategy-hub__input-with-suffix'>
                                        <input
                                            aria-invalid={!validation.maximum_stake}
                                            disabled={recoveryConfigLocked}
                                            inputMode='decimal'
                                            min='0'
                                            placeholder='No limit'
                                            step='0.01'
                                            type='number'
                                            value={config.maximum_stake}
                                            onChange={event => updateConfig('maximum_stake', event.target.value)}
                                        />
                                        <small>{client.currency || 'USD'}</small>
                                    </div>
                                </label>
                                <label>
                                    <span>Max consecutive losses</span>
                                    <input
                                        aria-invalid={!validation.maximum_consecutive_losses}
                                        disabled={recoveryConfigLocked}
                                        inputMode='numeric'
                                        min='1'
                                        placeholder='No limit'
                                        step='1'
                                        type='number'
                                        value={config.maximum_consecutive_losses}
                                        onChange={event => updateConfig('maximum_consecutive_losses', event.target.value)}
                                    />
                                </label>
                            </div>
                            {!isPayoutStrategy ? <label className='strategy-hub__toggle'>
                                <span>
                                    <strong>Compound profit</strong>
                                    <small>Apply future profits to the next stake</small>
                                </span>
                                <input
                                    checked={config.compound_profit}
                                    type='checkbox'
                                    onChange={event => updateConfig('compound_profit', event.target.checked)}
                                />
                            </label> : null}
                        </fieldset>

                        {isPayoutStrategy ? (
                            <div className='strategy-hub__strategy-analysis-grid' aria-label='Payout recovery status'>
                                <article><span>Outstanding loss</span><strong>{recoveryInfo ? `${recoveryInfo.outstanding_loss} ${client.currency || ''}` : '0'}</strong></article>
                                <article><span>Recovery step</span><strong>{recoveryInfo?.step ?? 0}</strong></article>
                                <article><span>Quoted net profit</span><strong>{recoveryInfo?.quoted_rate == null ? '—' : `${(recoveryInfo.quoted_rate * 100).toFixed(2)}%`}</strong></article>
                                <article><span>Calculated recovery stake</span><strong>{recoveryInfo?.calculated_stake ?? '—'}</strong></article>
                            </div>
                        ) : null}

                        {selectedStrategy?.configuration_fields?.filter(field => !(isOverUnderStrategy && field.id === 'contract_selection') && (!isCombinedStrategy || (field.id !== 'momentum_mode' && (!['cluster_window', 'cluster_minimum'].includes(field.id) || getMomentumMode(config.strategy_settings) === 'cluster')))).map(field => (
                            <label key={field.id}>
                                <span>{field.label}</span>
                                {field.type === 'select' ? (
                                    <select
                                        disabled={recoveryConfigLocked}
                                        value={String(config.strategy_settings[field.id] ?? field.default_value ?? '')}
                                        onChange={event => updateStrategyField(field.id, event.target.value)}
                                    >
                                        <option value=''>Select an option</option>
                                        {field.values?.map(value => <option key={value.value} value={value.value}>{value.label}</option>)}
                                    </select>
                                ) : field.type === 'toggle' ? (
                                    <input
                                        checked={!(isOverUnderStrategy && field.id === 'instant_recovery_mode' && config.strategy_settings.payout_recovery === false) && Boolean(config.strategy_settings[field.id] ?? field.default_value)}
                                        disabled={recoveryConfigLocked || (isOverUnderStrategy && field.id === 'instant_recovery_mode' && config.strategy_settings.payout_recovery === false)}
                                        type='checkbox'
                                        onChange={event => updateStrategyField(field.id, event.target.checked)}
                                    />
                                ) : (
                                    <input
                                        disabled={recoveryConfigLocked && !(isCombinedStrategy && ['cluster_window', 'cluster_minimum'].includes(field.id))}
                                        max={field.max}
                                        min={field.min}
                                        step={field.step}
                                        type={field.type === 'number' ? 'number' : 'text'}
                                        value={String(config.strategy_settings[field.id] ?? field.default_value ?? '')}
                                        onChange={event => updateStrategyField(field.id, event.target.value)}
                                    />
                                )}
                            </label>
                        ))}
                    </div>

                    <div className='strategy-hub__control-note'>
                        <span aria-hidden='true'>ⓘ</span>
                        {controlNote}
                    </div>
                    <div className='strategy-hub__actions'>
                        <button disabled={recoveryConfigLocked} type='button' onClick={resetSettings}>Reset settings</button>
                        <button disabled={!canStart} type='button' onClick={() => void startTrading()}>Start</button>
                        <button disabled={!canStop} type='button' onClick={stopTrading}>Stop</button>
                    </div>
                </aside>

                <section className='strategy-hub__panel strategy-hub__analysis'>
                    <div className='strategy-hub__panel-heading'>
                        <div>
                            <p className='strategy-hub__eyebrow'>Live analysis</p>
                            <h2>{currentMarketName}</h2>
                        </div>
                        <label className='strategy-hub__window-control'>
                            <span>Analysis window</span>
                            <select value={analysisWindow} onChange={event => setAnalysisWindow(Number(event.target.value))}>
                                {ANALYSIS_WINDOWS.map(window => <option key={window} value={window}>{window} ticks</option>)}
                            </select>
                        </label>
                    </div>

                    {error ? (
                        <div className='strategy-hub__market-error' role='alert'>
                            <span>{error}</span>
                            <button type='button' onClick={refresh}>Retry live data</button>
                        </div>
                    ) : null}

                    <div className='strategy-hub__price-row'>
                        <div>
                            <span>Live price</span>
                            <strong>{currentPrice}</strong>
                        </div>
                        <div className='strategy-hub__last-digit'>
                            <span>Last digit</span>
                            <strong>{distribution.lastDigit ?? '—'}</strong>
                        </div>
                        <div className='strategy-hub__timestamp'>
                            <span>Last update</span>
                            <strong>{lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : 'Waiting'}</strong>
                        </div>
                    </div>

                    <TickChart points={chartPoints} />

                    <div className='strategy-hub__recent-digits'>
                        <div className='strategy-hub__section-label'>
                            <span>Last 20 digits</span>
                            <small>{latestDigits.length}/20 live ticks</small>
                        </div>
                        <div className='strategy-hub__digit-circles' aria-label='Last 20 digits'>
                            {latestDigits.map((tick, index) => (
                                <span
                                    key={`${tick.epoch}-${tick.quote}-${index}`}
                                    className={classNames('strategy-hub__digit-circle', {
                                        'strategy-hub__digit-circle--even': tick.digit % 2 === 0,
                                        'strategy-hub__digit-circle--latest': index === latestDigits.length - 1,
                                        'strategy-hub__digit-circle--odd': tick.digit % 2 === 1,
                                    })}
                                >
                                    {tick.digit}
                                </span>
                            ))}
                        </div>
                    </div>

                    <div className='strategy-hub__distribution'>
                        <div className='strategy-hub__section-label'>
                            <span>Digit distribution</span>
                            <small>{distribution.sampleSize} sampled ticks</small>
                        </div>
                        <div className='strategy-hub__distribution-grid' role='list' aria-label='Digit distribution from zero to nine'>
                            {distribution.counts.map((count, digit) => (
                                <div key={digit} role='listitem' className={classNames('strategy-hub__distribution-cell', {
                                    'strategy-hub__distribution-cell--active': distribution.lastDigit === digit,
                                })}>
                                    <strong>{digit}</strong>
                                    <span>{formatPercent(distribution.percents[digit])}</span>
                                    <small>{count}</small>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className='strategy-hub__analysis-summary'>
                        <article><span>Even</span><strong>{formatPercent(distribution.evenPercent)}</strong></article>
                        <article><span>Odd</span><strong>{formatPercent(distribution.oddPercent)}</strong></article>
                        <article className='strategy-hub__barrier-control'>
                            <span>Analysis barrier</span>
                            <select value={barrier} onChange={event => setBarrier(clampDigitBarrier(Number(event.target.value)))}>
                                {Array.from({ length: 10 }, (_, digit) => <option key={digit} value={digit}>{digit}</option>)}
                            </select>
                        </article>
                        <article><span>Over {barrier}</span><strong>{formatPercent(barrierAnalysis.over_percent)}</strong></article>
                        <article><span>Under {barrier}</span><strong>{formatPercent(barrierAnalysis.under_percent)}</strong></article>
                        <article><span>At {barrier}</span><strong>{barrierAnalysis.barrier_count}</strong></article>
                        <article><span>Most frequent</span><strong>{distribution.hotDigit ?? '—'}</strong></article>
                        <article><span>Least frequent</span><strong>{distribution.coldDigit ?? '—'}</strong></article>
                        <article><span>Current streak</span><strong>{streak.length ? `${streak.digit} × ${streak.length}` : '—'}</strong></article>
                    </div>

                    {momentumAnalysis ? (
                        <section className='strategy-hub__strategy-analysis' aria-label='Combined Digit Momentum live analysis'>
                            <div className='strategy-hub__section-label'><span>Combined Digit Momentum | {momentumModeLabel(config.strategy_settings)}</span><small>{momentumSignal ? momentumAnalysis.status : 'Waiting for a valid signal'}</small></div>
                            <div className='strategy-hub__strategy-analysis-grid'>
                                <article><span>{momentumAnalysis.mode === 'cluster' ? 'Recent digits' : momentumAnalysis.mode === 'directional' ? 'Last three digits' : 'Last five digits'}</span><strong className='strategy-hub__momentum-digits'>{momentumAnalysis.digits.join(' · ') || '—'}</strong></article>
                                <article><span>{momentumAnalysis.mode === 'cluster' ? 'Dominant cluster direction' : 'Direction'}</span><strong>{momentumAnalysis.direction}</strong></article>
                                {momentumAnalysis.mode !== 'cluster' ? <article><span>{momentumAnalysis.mode === 'directional' ? 'Momentum classification' : 'Strength'}</span><strong>{momentumAnalysis.strength}</strong></article> : null}
                                {momentumAnalysis.mode === 'directional' ? <>
                                    <article><span>First movement</span><strong>{momentumAnalysis.digits.length === 3 ? momentumAnalysis.digits[1] - momentumAnalysis.digits[0] : '—'}</strong></article>
                                    <article><span>Second movement</span><strong>{momentumAnalysis.digits.length === 3 ? momentumAnalysis.digits[2] - momentumAnalysis.digits[1] : '—'}</strong></article>
                                </> : (['over2', 'over3', 'under7', 'under6'] as const).map(key => {
                                    const count = momentumAnalysis.counts[key];
                                    const label = { over2: 'Over 2', over3: 'Over 3', under7: 'Under 7', under6: 'Under 6' }[key];
                                    const window = momentumAnalysis.mode === 'cluster' ? momentumAnalysis.window : 5;
                                    return <article key={key}><span>{label} confirmation</span><strong>{count}/{window}{momentumAnalysis.mode === 'cluster' ? ` (${formatPercent(momentumAnalysis.digits.length ? count / momentumAnalysis.digits.length * 100 : 0)})` : ''}</strong></article>;
                                })}
                                <article><span>Current signal</span><strong>{signalLabel(momentumSignal)}</strong></article>
                                <article><span>Contract type</span><strong>{momentumSignal?.contract_type || '—'}</strong></article>
                                <article><span>Barrier</span><strong>{momentumSignal?.barrier ?? '—'}</strong></article>
                            </div>
                        </section>
                    ) : null}
                    {overUnderAnalysis ? (
                        <section className='strategy-hub__strategy-analysis' aria-label='Over/Under Bot live entry analysis'>
                            <div className='strategy-hub__section-label'><span>Over/Under Bot</span><small>{overUnderStatus}</small></div>
                            <div className='strategy-hub__strategy-analysis-grid'>
                                <article><span>Previous digit</span><strong>{overUnderAnalysis.previous_digit ?? '—'}</strong></article>
                                <article><span>Current digit</span><strong>{overUnderAnalysis.current_digit ?? '—'}</strong></article>
                                <article><span>Selected contract</span><strong>{overUnderAnalysis.contract_type || '—'}</strong></article>
                                <article><span>Selected barrier</span><strong>{overUnderAnalysis.barrier ?? '—'}</strong></article>
                                <article><span>Entry conditions</span><strong>{overUnderAnalysis.entry_conditions}</strong></article>
                                <article><span>Current signal</span><strong>{signalLabel(engineSnapshot.active_contract_id || engineSnapshot.state === 'PURCHASING' ? null : overUnderAnalysis.signal)}</strong></article>
                                <article><span>Outstanding recovery</span><strong>{recoveryInfo ? `${recoveryInfo.outstanding_loss} ${client.currency || ''}` : '0'}</strong></article>
                                <article><span>Calculated recovery stake</span><strong>{recoveryInfo?.calculated_stake ?? '—'}</strong></article>
                                <article><span>Recovery step</span><strong>{recoveryInfo?.step ?? 0}</strong></article>
                            </div>
                        </section>
                    ) : null}
                    {identicalDigitAnalysis ? (
                        <section className='strategy-hub__strategy-analysis' aria-label='Identical Digit Pro live analysis'>
                            <div className='strategy-hub__section-label'>
                                <span>Identical Digit Pro</span>
                                <small>{strategyStatus}</small>
                            </div>
                            <div className='strategy-hub__strategy-analysis-grid'>
                                <article><span>Previous digit</span><strong>{identicalDigitAnalysis.previous_digit ?? '—'}</strong></article>
                                <article><span>Current digit</span><strong>{identicalDigitAnalysis.current_digit ?? '—'}</strong></article>
                                <article><span>Parity</span><strong>{identicalDigitAnalysis.current_parity ? titleize(identicalDigitAnalysis.current_parity) : '—'}</strong></article>
                                <article><span>Identical</span><strong>{identicalDigitAnalysis.identical ? 'Yes' : 'No'}</strong></article>
                                <article><span>Streak count</span><strong>{identicalDigitAnalysis.streak || '—'}</strong></article>
                                <article><span>Current signal</span><strong>{signalLabel(identicalDigitAnalysis.signal)}</strong></article>
                                <article><span>Current barrier</span><strong>{identicalDigitAnalysis.barrier ?? '—'}</strong></article>
                                <article><span>Contract type</span><strong>{identicalDigitAnalysis.signal?.contract_type || '—'}</strong></article>
                                <article><span>Last executed signal</span><strong>{signalLabel(engineSnapshot.last_signal)}</strong></article>
                            </div>
                            <p className='strategy-hub__wait-condition'><strong>Wait condition:</strong> {identicalDigitAnalysis.waiting_condition}</p>
                        </section>
                    ) : null}
                </section>

            </section>

        </main>
    );
};

export default observer(StrategyHub);
