import React from 'react';
import { observer } from '@/external/bot-skeleton/utils/observer';
import { act, render, screen } from '@testing-library/react';
import AdaptiveStreakHedgeDashboard from '../adaptive-streak-hedge-dashboard';

it('shows live zone streaks, strategy evidence, allocations, and hedge risk metrics', () => {
    observer.setState({ adaptiveStreakHedgeDashboard: null });
    render(<AdaptiveStreakHedgeDashboard />);
    expect(screen.queryByLabelText('Adaptive Streak Reversal and Continuation Hedge dashboard')).toBeNull();
    act(() => observer.emit('adaptive_streak_hedge.dashboard', {
        recentDigits: [0, 1, 2, 3], currentZone: 'lower', streakLength: 4, streakTarget: 4, activeStrategy: 'continuation', strategyMode: 'automatic', initialStrategy: 'continuation',
        allocation: { underStake: 0.7, overStake: 0.3, primaryPercent: 70, secondaryPercent: 30 },
        strategies: {
            lower: {
                reversal: { actualHedges: 2, winRate: 0.4, totalPayout: 1.2, netProfit: -0.2, maxDrawdown: 0.3, consecutiveLosses: 3 },
                continuation: { actualHedges: 3, winRate: 0.7, totalPayout: 4, netProfit: 0.4, maxDrawdown: 0.1, consecutiveLosses: 0 },
            },
            upper: {
                reversal: { actualHedges: 1, winRate: 0.6, totalPayout: 1.8, netProfit: 0.2, maxDrawdown: 0.1, consecutiveLosses: 1 },
                continuation: { actualHedges: 0, winRate: null, totalPayout: 0, netProfit: 0, maxDrawdown: 0, consecutiveLosses: 0 },
            },
        },
        totalProfit: 1.1, consecutiveWins: 2, consecutiveLosses: 0, totalTrades: 3, maxDrawdown: 0.5,
        activeHedge: { id: 3, status: 'OPEN' }, currency: 'USD', reason: 'Paired one-tick hedge is active',
    }));
    expect(screen.getByText('0 1 2 3')).toBeTruthy();
    expect(screen.getByText('70.00%')).toBeTruthy();
    expect(screen.getByText(/Under 4: 0.7000 USD/)).toBeTruthy();
    expect(screen.getByText(/Selection: Automatic/)).toBeTruthy();
    expect(screen.getByText('Actual hedges')).toBeTruthy();
    expect(screen.getByText(/Hedge P\/L: 1.1000 USD/)).toBeTruthy();
    expect(screen.getByText(/Paired one-tick hedge is active/)).toBeTruthy();
    act(() => observer.emit('adaptive_streak_hedge.dashboard', null));
    expect(screen.queryByLabelText('Adaptive Streak Reversal and Continuation Hedge dashboard')).toBeNull();
});
