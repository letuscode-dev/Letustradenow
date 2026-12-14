import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { observer } from '@/external/bot-skeleton/utils/observer';
import UnchangedPercentageDashboard from '../unchanged-percentage-dashboard';

it('shows the incoming and outgoing digits, percentages, entry status and risk information', () => {
    observer.setState({ unchangedPercentageDashboard: null });
    render(<UnchangedPercentageDashboard />);
    expect(screen.queryByLabelText('Unchanged Percentage Digit Differs dashboard')).toBeNull();
    act(() => observer.emit('unchanged_percentage.dashboard', { incoming: 0, outgoing: 0, previous: 12, current: 12,
        stake: 1, profit: 2, currency: 'USD', status: 'Entry signal submitted' }));
    expect(screen.getByText(/Incoming digit:/)).toBeTruthy();
    expect(screen.getAllByText('0')).toHaveLength(2);
    expect(screen.getByText(/Previous percentage: 12.00%/)).toBeTruthy();
    expect(screen.getByText(/Updated percentage: 12.00%/)).toBeTruthy();
    expect(screen.getByText(/Entry signal submitted/)).toBeTruthy();
    expect(screen.getByText(/Profit\/loss: 2 USD/)).toBeTruthy();
    act(() => observer.emit('unchanged_percentage.dashboard', null));
    expect(screen.queryByLabelText('Unchanged Percentage Digit Differs dashboard')).toBeNull();
});
