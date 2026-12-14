import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { observer } from '@/external/bot-skeleton/utils/observer';
import ConditionalAvoidanceDashboard from '../conditional-avoidance-dashboard';

it('shows matrix rows, current proposal, selected barrier, risk and longer-duration caveat', () => {
    observer.setState({ conditionalAvoidanceDashboard: null });
    render(<ConditionalAvoidanceDashboard />);
    expect(screen.queryByLabelText('Adaptive Conditional Digit Avoidance dashboard')).toBeNull();
    act(() => observer.emit('conditional_avoidance.dashboard', { anchor: 4, selected: 0, duration: 3,
        rows: [{ anchor: 4, successors: [0, 8], total: 100, probability: 0.96 }],
        quote: { price: 1, payout: 1.09, breakEven: 1 / 1.09, expected: 0.0464 },
        reason: 'Conditional probability meets requirements', stake: 1, profit: 2, currency: 'USD' }));
    expect(screen.getByText('0, 8')).toBeTruthy();
    expect(screen.getByText('96.00%')).toBeTruthy();
    expect(screen.getByText(/break-even 91.74%/)).toBeTruthy();
    expect(screen.getByText(/expected return 0.0464/)).toBeTruthy();
    expect(screen.getByText(/Conditional probability meets requirements/)).toBeTruthy();
    expect(screen.getByText(/does not model the expiry digit/)).toBeTruthy();
    act(() => observer.emit('conditional_avoidance.dashboard', null));
    expect(screen.queryByLabelText('Adaptive Conditional Digit Avoidance dashboard')).toBeNull();
});
