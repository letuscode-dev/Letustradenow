import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { observer } from '@/external/bot-skeleton/utils/observer';
import DualDigitMomentumDashboard from '../dual-digit-momentum-dashboard';

it('displays live digit frequencies, momentum, eligibility and risk information', () => {
    observer.setState({ dualDigitMomentumDashboard: null });
    render(<DualDigitMomentumDashboard />);
    expect(screen.queryByLabelText('Dual Digit Momentum dashboard')).toBeNull();
    act(() => observer.emit('dual_digit_momentum.dashboard', { rows: [
        { digit: 0, previous: 10, current: 25, momentum: 15, eligible: true, direction: 'Under 7' },
        { digit: 4, previous: 20, current: 30, momentum: 10, eligible: false, direction: null },
        { digit: 9, previous: 5, current: 20, momentum: 15, eligible: true, direction: 'Over 2' },
    ], tradeDirection: 'UNDER', confirmedPair: [7, 0], stake: 1, profit: 2, currency: 'USD', reason: 'Digit 0 qualifies' }));
    expect(screen.getByText('10.00%')).toBeTruthy();
    expect(screen.getByText('25.00%')).toBeTruthy();
    expect(screen.getByText('Eligible: Under 7')).toBeTruthy();
    expect(screen.getByText('Eligible: Over 2')).toBeTruthy();
    expect(screen.getByText('Not eligible')).toBeTruthy();
    expect(screen.getByText('Trading: Under 7 only')).toBeTruthy();
    expect(screen.getByText('Consecutive increases: 7 → 0')).toBeTruthy();
    expect(screen.getByText(/Digit 0 qualifies/)).toBeTruthy();
    act(() => observer.emit('dual_digit_momentum.dashboard', null));
    expect(screen.queryByLabelText('Dual Digit Momentum dashboard')).toBeNull();
});
