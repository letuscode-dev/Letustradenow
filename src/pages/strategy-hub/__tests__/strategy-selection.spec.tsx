import { strategyHubEngine } from '@/features/strategy-hub/engine/engine-store';
import { fireEvent, render, screen, within } from '@testing-library/react';
import StrategyHub from '../strategy-hub';

jest.mock('@/external/bot-skeleton', () => ({ api_base: {}, LogTypes: {}, MessageTypes: { ERROR: 'error', NOTIFY: 'notify' } }));
jest.mock('@/external/bot-skeleton/services/api/observables/connection-status-stream', () => ({ CONNECTION_STATUS: { OPENED: 'open' } }));
jest.mock('@/hooks/useApiBase', () => ({ useApiBase: () => ({ connectionStatus: 'closed', isAuthorized: false }) }));
jest.mock('@/hooks/useStore', () => {
    const store = {
        client: { balance: 0, currency: 'USD', is_logged_in: false, is_virtual: true, loginid: '' },
        journal: { pushMessage: jest.fn(), onLogSuccess: jest.fn(), onError: jest.fn() },
        summary_card: { onBotContractEvent: jest.fn() },
        transactions: { pushTransaction: jest.fn() },
    };
    return { useStore: () => store };
});
jest.mock('@/pages/analysis/use-analysis-market-data', () => ({ useAnalysisMarketData: () => ({
    error: '', lastUpdated: null, refresh: jest.fn(), selectedSymbol: '', selectedSymbolInfo: null,
    setSelectedSymbol: jest.fn(), status: 'loading', symbols: [], ticks: [],
}) }));
jest.mock('@/features/strategy-hub/engine/engine-store', () => {
    const snapshot = { active_contract: null, active_contract_id: null, instant_recovery_pending: false, error: null, events: [], history: [], last_signal: null, recovery: null, recovery_account_id: null, recovery_strategy_id: null, state: 'IDLE', strategy_id: null };
    return {
        strategyHubEngine: { snapshot, can_start: true, configure_idle: jest.fn(), configure_gateway: jest.fn(), update_live_strategy_settings: jest.fn(), on_connection_change: jest.fn(), stop: jest.fn() },
        useStrategyHubEngine: () => snapshot,
    };
});

it('exposes the Over/Under Bot contract and recovery settings independently of momentum', () => {
    window.localStorage.clear();
    render(<StrategyHub />);
    const strategy = screen.getByRole('combobox', { name: 'Strategy selection' });
    expect(within(strategy).getByRole('option', { name: 'Over/Under Bot' })).toBeInTheDocument();
    fireEvent.change(strategy, { target: { value: 'over-under-bot' } });
    const contract = screen.getByLabelText('Contract type and barrier');
    expect(within(contract).getAllByRole('option').map(option => option.textContent)).toEqual(['Over 2', 'Over 3', 'Under 7', 'Under 6']);
    expect(screen.queryByLabelText('Momentum Mode')).not.toBeInTheDocument();
    expect(screen.queryByText('Martingale')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Over/Under Bot live entry analysis')).toHaveTextContent('Waiting for two valid live digits.');
    const payout = screen.getByLabelText('Payout-Based Recovery');
    const instant = screen.getByLabelText('Instant Recovery Mode (after confirmed loss)');
    expect(payout).toBeChecked();
    expect(instant).toBeChecked();
    fireEvent.click(payout);
    expect(instant).toBeDisabled();
    expect(instant).not.toBeChecked();
    fireEvent.click(payout);
    expect(instant).toBeEnabled();
});

it('makes Combined Digit Momentum and its three modes easy to find', () => {
    window.localStorage.clear();
    render(<StrategyHub />);
    const strategy = screen.getByRole('combobox', { name: 'Strategy selection' });
    expect(within(strategy).getByRole('option', { name: 'Combined Digit Momentum' })).toBeInTheDocument();
    expect(screen.getByText(/Choose Combined Digit Momentum above/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Momentum Mode')).not.toBeInTheDocument();

    fireEvent.change(strategy, { target: { value: 'combined-digit-momentum' } });
    const mode = screen.getByLabelText('Momentum Mode');
    expect(strategy.closest('label')?.nextElementSibling).toBe(mode.closest('label'));
    expect(within(mode).getAllByRole('option').map(option => option.textContent)).toEqual(['Combined Momentum (Default)', 'Cluster Only', 'Directional Only']);
    fireEvent.change(mode, { target: { value: 'cluster' } });
    expect(screen.getByLabelText('Minimum qualifying digits')).toBeInTheDocument();
});

it('shows instant recovery as active while its confirmed-loss quote is pending', () => {
    window.localStorage.setItem('strategy-hub-preferences-v1', JSON.stringify({ strategy_id: 'over-under-bot', strategy_settings: { contract_selection: 'over2' } }));
    Object.assign(strategyHubEngine.snapshot, { strategy_id: 'over-under-bot', state: 'PURCHASING', instant_recovery_pending: true });
    try {
        render(<StrategyHub />);
        expect(screen.getByLabelText('Over/Under Bot live entry analysis')).toHaveTextContent('Instant recovery active.');
    } finally {
        Object.assign(strategyHubEngine.snapshot, { strategy_id: null, state: 'IDLE', instant_recovery_pending: false });
    }
});
