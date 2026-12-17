import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import { api_base } from '@/external/bot-skeleton';
import { CONNECTION_STATUS } from '@/external/bot-skeleton/services/api/observables/connection-status-stream';
import { toEngineSettings } from '@/features/strategy-hub/config/engine-settings';
import {
    DEFAULT_STRATEGY_HUB_CONFIG,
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
import { getWinRate } from '@/features/strategy-hub/performance/performance-stats';
import { checkPurchaseRisk } from '@/features/strategy-hub/risk/risk-management';
import { getIdenticalDigitProAnalysis, IDENTICAL_DIGIT_PRO_ID } from '@/features/strategy-hub/strategies/identical-digit-pro';
import { STRATEGY_REGISTRY } from '@/features/strategy-hub/strategies/registry';
import { toTradeHistoryCsv, TRADE_HISTORY_COLUMNS } from '@/features/strategy-hub/trade-history/trade-history';
import { useApiBase } from '@/hooks/useApiBase';
import { useStore } from '@/hooks/useStore';
import { formatAnalysisPrice } from '@/pages/analysis/analysis-engine';
import { computeDigitDistribution } from '@/pages/analysis/digit-distribution';
import { useAnalysisMarketData } from '@/pages/analysis/use-analysis-market-data';
import './strategy-hub.scss';

const ANALYSIS_WINDOWS = [25, 50, 100, 250, 500, 1000];

type HistoryTab = 'activity' | 'trades';
type ActivityLog = { detail: string; id: string; timestamp: number; tone: 'error' | 'info' | 'success' | 'warning' };

const formatPercent = (value: number) => `${value.toFixed(1)}%`;
const formatMilliseconds = (value: number | null) => (value == null ? '—' : `${value.toFixed(2)} ms`);

const engineStateLabel = (state: string) => {
    if (state === 'IDLE') return 'Ready';
    if (state === 'ANALYSING') return 'Analysing';
    return titleize(state);
};

const formatCurrency = (value: number, currency: string) => {
    if (!Number.isFinite(value)) return '—';
    try {
        return new Intl.NumberFormat(undefined, {
            currency: currency || 'USD',
            maximumFractionDigits: 2,
            minimumFractionDigits: 2,
            style: 'currency',
        }).format(value);
    } catch {
        return `${value.toFixed(2)} ${currency || '—'}`;
    }
};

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

const MetricCard = ({ label, value, tone = 'default' }: { label: string; tone?: 'default' | 'loss' | 'profit'; value: string }) => (
    <article className='strategy-hub__metric'>
        <span>{label}</span>
        <strong className={`strategy-hub__metric-value strategy-hub__metric-value--${tone}`}>{value}</strong>
    </article>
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
    const { client } = useStore();
    const { connectionStatus, isAuthorized } = useApiBase();
    const engineSnapshot = useStrategyHubEngine();
    const [config, setConfig] = useState<StrategyHubConfig>(loadStrategyHubPreferences);
    const [analysisWindow, setAnalysisWindow] = useState(100);
    const [barrier, setBarrier] = useState(4);
    const [historyTab, setHistoryTab] = useState<HistoryTab>('trades');
    const [activity, setActivity] = useState<ActivityLog[]>([]);
    const [historyStatusFilter, setHistoryStatusFilter] = useState('all');
    const [historyMarketFilter, setHistoryMarketFilter] = useState('all');
    const [isHistoryCollapsed, setIsHistoryCollapsed] = useState(false);
    const lastLoggedStatus = useRef('');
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
        const tone: ActivityLog['tone'] = status === 'live' ? 'success' : 'error';
        setActivity(current => [
            {
                detail:
                    status === 'live'
                        ? `${selectedSymbolInfo?.displayName || selectedSymbol} live data stream connected.`
                        : error || `${selectedSymbolInfo?.displayName || selectedSymbol} live data stream needs attention.`,
                id: `${Date.now()}-${signature}`,
                timestamp: Date.now(),
                tone,
            },
            ...current,
        ].slice(0, 50));
    }, [error, selectedSymbol, selectedSymbolInfo?.displayName, status]);

    const selectedStrategy = useMemo(
        () => STRATEGY_REGISTRY.find(strategy => strategy.id === config.strategy_id),
        [config.strategy_id]
    );
    const engineSettings = useMemo(() => toEngineSettings(config, client.currency || 'USD'), [client.currency, config]);
    const validation = validateStrategyHubConfig(config);
    const configIsValid = isStrategyHubConfigValid(config);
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
    const history = engineSnapshot.history;
    const session = engineSnapshot.performance;
    const mergedActivity = useMemo(
        () =>
            [
                ...activity,
                ...engineSnapshot.events.map((event, index) => ({
                    detail: event.detail,
                    id: `engine-${event.at}-${index}`,
                    timestamp: event.at,
                    tone: event.level,
                })),
            ].sort((left, right) => right.timestamp - left.timestamp),
        [activity, engineSnapshot.events]
    );
    const filteredHistory = useMemo(
        () =>
            history.filter(record => {
                const matchesStatus = historyStatusFilter === 'all' || record.status === historyStatusFilter;
                const matchesMarket = historyMarketFilter === 'all' || record.market === historyMarketFilter;
                return matchesStatus && matchesMarket;
            }),
        [history, historyMarketFilter, historyStatusFilter]
    );
    const currentStake = !['IDLE', 'STOPPED', 'ERROR'].includes(engineSnapshot.state)
        ? engineSnapshot.stake.current_stake
        : Number(config.initial_stake);
    const currentPrice = formatAnalysisPrice(distribution.lastPrice, selectedSymbolInfo?.pip);
    const accountBalance = client.is_logged_in ? Number(client.balance) : Number.NaN;
    const accountType = client.is_logged_in ? (client.is_virtual ? 'Demo account' : 'Real account') : 'Account unavailable';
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
        engineSettings.initial_stake
    );
    const authenticatedAccount = isAuthorized && client.is_logged_in && connectionStatus === CONNECTION_STATUS.OPENED && Number.isFinite(accountBalance);
    const marketIsReady = Boolean(selectedSymbol && selectedSymbolInfo?.exchangeIsOpen);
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
            : !configIsValid
              ? 'Correct the highlighted configuration values before starting.'
              : strategySettingsError
                ? strategySettingsError
                : !initialRisk.allowed
                  ? initialRisk.reason || 'Initial stake does not meet the configured risk limits.'
                  : engineSnapshot.error || 'Start sends genuine contracts only after your explicit confirmation.';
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

    const updateConfig = <Key extends keyof StrategyHubConfig>(key: Key, value: StrategyHubConfig[Key]) => {
        setConfig(current => ({ ...current, [key]: value }));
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

    const resetSession = () => {
        setActivity([]);
        strategyHubEngine.reset_session();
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
                setActivity(current => [{ detail: 'Strategy session did not start.', id: `${Date.now()}-start`, timestamp: Date.now(), tone: 'warning' as const }, ...current].slice(0, 50));
            }
        } catch (startError) {
            setActivity(current => [{
                detail: startError instanceof Error ? startError.message : 'Unable to start the strategy session.',
                id: `${Date.now()}-start-error`,
                timestamp: Date.now(),
                tone: 'error' as const,
            }, ...current].slice(0, 50));
        }
    };

    const stopTrading = () => {
        void strategyHubEngine.stop();
    };

    const exportHistory = () => {
        if (!filteredHistory.length) return;
        const file = new Blob([toTradeHistoryCsv(filteredHistory)], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(file);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'strategy-hub-trade-history.csv';
        anchor.click();
        URL.revokeObjectURL(url);
    };

    return (
        <main className='strategy-hub' aria-label='Strategy Hub'>
            <header className='strategy-hub__header'>
                <div>
                    <p className='strategy-hub__eyebrow'>Execution-ready workspace</p>
                    <h1>Strategy Hub</h1>
                    <p>Monitor live market data and run directly coded strategies through the centralized engine after explicit Start.</p>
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
                            <p className='strategy-hub__eyebrow'>25% · Configuration</p>
                            <h2>Trading configuration</h2>
                        </div>
                        <span className='strategy-hub__currency'>{client.currency || '—'}</span>
                    </div>

                    <div className='strategy-hub__form'>
                        <label>
                            <span>Strategy</span>
                            <select
                                aria-label='Strategy selection'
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

                        <label>
                            <span>Market</span>
                            <select
                                aria-label='Market selection'
                                disabled={!symbols.length}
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
                                        inputMode='decimal'
                                        min='0.01'
                                        step='0.01'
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
                            <label className='strategy-hub__toggle'>
                                <span>
                                    <strong>Martingale</strong>
                                    <small>Increase stake after a loss</small>
                                </span>
                                <input
                                    checked={config.martingale}
                                    type='checkbox'
                                    onChange={event => updateConfig('martingale', event.target.checked)}
                                />
                            </label>
                            <div className='strategy-hub__form-grid'>
                                <label>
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
                                </label>
                                <label>
                                    <span>Maximum steps</span>
                                    <input
                                        aria-invalid={!validation.max_martingale_steps}
                                        disabled={!config.martingale}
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
                            <label className='strategy-hub__toggle'>
                                <span>
                                    <strong>Compound profit</strong>
                                    <small>Apply future profits to the next stake</small>
                                </span>
                                <input
                                    checked={config.compound_profit}
                                    type='checkbox'
                                    onChange={event => updateConfig('compound_profit', event.target.checked)}
                                />
                            </label>
                        </fieldset>

                        {selectedStrategy?.configuration_fields?.map(field => (
                            <label key={field.id}>
                                <span>{field.label}</span>
                                {field.type === 'select' ? (
                                    <select
                                        value={String(config.strategy_settings[field.id] ?? field.default_value ?? '')}
                                        onChange={event => setConfig(current => ({
                                            ...current,
                                            strategy_settings: { ...current.strategy_settings, [field.id]: event.target.value },
                                        }))}
                                    >
                                        <option value=''>Select an option</option>
                                        {field.values?.map(value => <option key={value.value} value={value.value}>{value.label}</option>)}
                                    </select>
                                ) : field.type === 'toggle' ? (
                                    <input
                                        checked={Boolean(config.strategy_settings[field.id] ?? field.default_value)}
                                        type='checkbox'
                                        onChange={event => setConfig(current => ({
                                            ...current,
                                            strategy_settings: { ...current.strategy_settings, [field.id]: event.target.checked },
                                        }))}
                                    />
                                ) : (
                                    <input
                                        max={field.max}
                                        min={field.min}
                                        step={field.step}
                                        type={field.type === 'number' ? 'number' : 'text'}
                                        value={String(config.strategy_settings[field.id] ?? field.default_value ?? '')}
                                        onChange={event => setConfig(current => ({
                                            ...current,
                                            strategy_settings: { ...current.strategy_settings, [field.id]: event.target.value },
                                        }))}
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
                        <button type='button' onClick={resetSettings}>Reset settings</button>
                        <button disabled={!canStart} type='button' onClick={() => void startTrading()}>Start</button>
                        <button disabled={!canStop} type='button' onClick={stopTrading}>Stop</button>
                    </div>
                </aside>

                <section className='strategy-hub__panel strategy-hub__analysis'>
                    <div className='strategy-hub__panel-heading'>
                        <div>
                            <p className='strategy-hub__eyebrow'>45% · Live analysis</p>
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

                <aside className='strategy-hub__panel strategy-hub__performance'>
                    <div className='strategy-hub__panel-heading'>
                        <div>
                            <p className='strategy-hub__eyebrow'>30% · Performance</p>
                            <h2>Session statistics</h2>
                        </div>
                        <span className={classNames('strategy-hub__account-badge', { 'strategy-hub__account-badge--demo': client.is_virtual })}>
                            {accountType}
                        </span>
                    </div>
                    <div className='strategy-hub__metrics'>
                        <MetricCard label='Account balance' value={formatCurrency(accountBalance, client.currency)} />
                        <MetricCard label='Session P/L' tone='profit' value={formatCurrency(session.session_profit_loss, client.currency)} />
                        <MetricCard label='Total trades' value={String(session.total_trades)} />
                        <MetricCard label='Total wins' tone='profit' value={String(session.total_wins)} />
                        <MetricCard label='Total losses' tone='loss' value={String(session.total_losses)} />
                        <MetricCard label='Win rate' value={formatPercent(getWinRate(session))} />
                        <MetricCard label='Total stake' value={formatCurrency(session.total_stake, client.currency)} />
                        <MetricCard label='Total payout' value={formatCurrency(session.total_payout, client.currency)} />
                        <MetricCard label='Current stake' value={Number.isFinite(currentStake) ? formatCurrency(currentStake, client.currency) : '—'} />
                        <MetricCard label='Consecutive wins' value={String(session.consecutive_wins)} />
                        <MetricCard label='Consecutive losses' value={String(session.consecutive_losses)} />
                        <MetricCard label='Maximum drawdown' tone='loss' value={formatCurrency(session.maximum_drawdown, client.currency)} />
                        <MetricCard label='Martingale level' value={String(session.current_martingale_level)} />
                        <MetricCard label='Local execution latency' value={formatMilliseconds(engineSnapshot.latency.average_local_processing_ms)} />
                        <MetricCard label='Purchase network latency' value={formatMilliseconds(engineSnapshot.latency.average_purchase_network_ms)} />
                        <MetricCard label='Settlement processing' value={formatMilliseconds(engineSnapshot.latency.average_settlement_processing_ms)} />
                        <MetricCard label='Active strategy' value={selectedStrategy?.name || 'None'} />
                        <MetricCard label='Trading status' value={engineStateLabel(engineSnapshot.state)} />
                    </div>
                </aside>
            </section>

            <section className='strategy-hub__history'>
                <div className='strategy-hub__history-header'>
                    <div className='strategy-hub__history-tabs' role='tablist' aria-label='Strategy Hub history'>
                        <button aria-selected={historyTab === 'trades'} role='tab' type='button' onClick={() => setHistoryTab('trades')}>Trade history</button>
                        <button aria-selected={historyTab === 'activity'} role='tab' type='button' onClick={() => setHistoryTab('activity')}>Activity logs</button>
                    </div>
                    <div className='strategy-hub__history-actions'>
                        <button
                            aria-controls='strategy-hub-history-content'
                            aria-expanded={!isHistoryCollapsed}
                            type='button'
                            onClick={() => setIsHistoryCollapsed(current => !current)}
                        >
                            {isHistoryCollapsed ? 'Expand history' : 'Collapse history'}
                        </button>
                        {historyTab === 'trades' ? (
                            <>
                                <select aria-label='Filter trade history by market' value={historyMarketFilter} onChange={event => setHistoryMarketFilter(event.target.value)}>
                                    <option value='all'>All markets</option>
                                    {symbols.map(symbol => <option key={symbol.symbol} value={symbol.displayName}>{symbol.displayName}</option>)}
                                </select>
                                <select aria-label='Filter trade history by status' value={historyStatusFilter} onChange={event => setHistoryStatusFilter(event.target.value)}>
                                    <option value='all'>All statuses</option>
                                    <option value='open'>Open</option>
                                    <option value='won'>Won</option>
                                    <option value='lost'>Lost</option>
                                </select>
                                <button disabled={!filteredHistory.length} type='button' onClick={exportHistory}>Export CSV</button>
                            </>
                        ) : null}
                        <button type='button' onClick={resetSession}>Reset session</button>
                    </div>
                </div>

                <div id='strategy-hub-history-content'>
                    {!isHistoryCollapsed && historyTab === 'trades' ? (
                        <div className='strategy-hub__table-wrap'>
                            <table>
                                <thead>
                                    <tr>{TRADE_HISTORY_COLUMNS.map(column => <th key={column}>{titleize(column)}</th>)}</tr>
                                </thead>
                                <tbody>
                                    {filteredHistory.length ? filteredHistory.map(record => (
                                        <tr key={record.contract_id}>{TRADE_HISTORY_COLUMNS.map(column => <td key={column}>{record[column]}</td>)}</tr>
                                    )) : (
                                        <tr><td colSpan={TRADE_HISTORY_COLUMNS.length}>No trades have been executed in this session.</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    ) : !isHistoryCollapsed ? (
                        <div className='strategy-hub__activity-list'>
                            {mergedActivity.length ? mergedActivity.map(item => (
                                <article key={item.id} className={`strategy-hub__activity strategy-hub__activity--${item.tone}`}>
                                    <time>{new Date(item.timestamp).toLocaleTimeString()}</time>
                                    <span>{item.detail}</span>
                                </article>
                            )) : <p>No activity has been recorded in this session.</p>}
                        </div>
                    ) : null}
                </div>
            </section>
        </main>
    );
};

export default observer(StrategyHub);
