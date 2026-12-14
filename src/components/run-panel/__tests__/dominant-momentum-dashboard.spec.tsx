import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { observer } from '@/external/bot-skeleton/utils/observer';
import DominantMomentumDashboard from '../dominant-momentum-dashboard';

it('displays and clears live momentum, trigger and risk information', () => {
    observer.setState({ dominantMomentumDashboard: null });
    render(<DominantMomentumDashboard />);
    expect(screen.queryByLabelText('Dominant Digit Anchor Momentum dashboard')).toBeNull();
    act(() => observer.emit('dominant_momentum.dashboard', { rows: [{ digit: 4, long: 10, short: 25, momentum: 15 }],
        selected: [4], overPercent: 80, stake: 1, profit: 2, currency: 'USD', reason: 'entry conditions met' }));
    expect(screen.getByText('10.00%')).toBeTruthy();
    expect(screen.getByText('25.00%')).toBeTruthy();
    expect(screen.getByText('15.00 pp')).toBeTruthy();
    expect(screen.getByText(/Selected trigger digits: 4/)).toBeTruthy();
    expect(screen.getByText(/entry conditions met/)).toBeTruthy();
    act(() => observer.emit('dominant_momentum.dashboard', null));
    expect(screen.queryByLabelText('Dominant Digit Anchor Momentum dashboard')).toBeNull();
});
