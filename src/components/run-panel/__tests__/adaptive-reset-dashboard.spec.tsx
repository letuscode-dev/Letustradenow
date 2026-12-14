import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { observer } from '@/external/bot-skeleton/utils/observer';
import AdaptiveResetDashboard from '../adaptive-reset-dashboard';

describe('Adaptive Reset dashboard', () => {
    beforeEach(() => observer.setState({ adaptiveResetDashboard: null }));

    it('shows live historical and proposal data and clears when the session ends', () => {
        render(<AdaptiveResetDashboard />);
        expect(screen.queryByLabelText('Adaptive Reset Probability Matrix dashboard')).toBeNull();
        const data = {
            pattern: 'down', selected: 'RESETCALL', currency: 'USD', stake: 1, profit: 2,
            reason: 'Positive expected return and thresholds met',
            historical: { observations: 100, RESETCALL: 0.8, RESETPUT: 0.3, callWins: 80, callLosses: 20, putWins: 30, putLosses: 70 },
            quotes: { RESETCALL: { price: 1, payout: 1.7, breakEven: 1 / 1.7, expected: 0.36 } },
        };
        act(() => observer.emit('adaptive_reset.dashboard', data));
        expect(screen.getByText('down')).toBeTruthy();
        expect(screen.getByText('RESETCALL')).toBeTruthy();
        expect(screen.getByText('80.00%')).toBeTruthy();
        expect(screen.getByText('80 / 20')).toBeTruthy();
        expect(screen.getByText('0.3600')).toBeTruthy();
        expect(screen.getByText(/Positive expected return/)).toBeTruthy();
        expect(screen.getByText(/assumed immediate processing/)).toBeTruthy();
        act(() => observer.emit('adaptive_reset.dashboard', null));
        expect(screen.queryByLabelText('Adaptive Reset Probability Matrix dashboard')).toBeNull();
    });
});
