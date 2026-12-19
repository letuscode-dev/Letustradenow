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
    const snapshot = { active_contract: null, active_contract_id: null, error: null, events: [], history: [], last_signal: null, recovery: null, recovery_account_id: null, state: 'IDLE', strategy_id: null };
    return {
        strategyHubEngine: { snapshot, can_start: true, configure_idle: jest.fn(), configure_gateway: jest.fn(), update_live_strategy_settings: jest.fn(), on_connection_change: jest.fn(), stop: jest.fn() },
        useStrategyHubEngine: () => snapshot,
    };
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
