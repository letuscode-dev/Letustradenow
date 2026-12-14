import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { observer } from '@/external/bot-skeleton/utils/observer';
import AdaptiveStreakHedgeDashboard from '../adaptive-streak-hedge-dashboard';

it('shows live zone streaks, strategy evidence, allocations, and hedge risk metrics', () => {
    observer.setState({ adaptiveStreakHedgeDashboard: null });
    render(<AdaptiveStreakHedgeDashboard />);
    expect(screen.queryByLabelText('Adaptive Streak Reversal and Continuation Hedge dashboard')).toBeNull();
    act(() => observer.emit('adaptive_streak_hedge.dashboard', {
        recentDigits: [0, 1, 2, 3], currentZone: 'lower', streakLength: 4, streakTarget: 4, activeStrategy: 'continuation',
        allocation: { underStake: 0.7, overStake: 0.3, primaryPercent: 70, secondaryPercent: 30 },
        strategies: {
            lower: {
                reversal: { signals: 100, winRate: 0.4, netProfit: -20, expectedValue: -0.2, lowerConfidenceEV: -0.3, consecutiveLosses: 3 },
                continuation: { signals: 100, winRate: 0.7, netProfit: 40, expectedValue: 0.4, lowerConfidenceEV: 0.31, consecutiveLosses: 0 },
            },
            upper: {
                reversal: { signals: 100, winRate: 0.6, netProfit: 20, expectedValue: 0.2, lowerConfidenceEV: 0.1, consecutiveLosses: 1 },
                continuation: { signals: 100, winRate: 0.3, netProfit: -40, expectedValue: -0.4, lowerConfidenceEV: -0.5, consecutiveLosses: 4 },
            },
        },
        totalProfit: 1.1, expectedValue: 0.12, consecutiveWins: 2, consecutiveLosses: 0, totalTrades: 3, maxDrawdown: 0.5,
        activeHedge: { id: 3, status: 'OPEN' }, currency: 'USD', reason: 'Paired one-tick hedge is active',
    }));
    expect(screen.getByText('0 1 2 3')).toBeTruthy();
    expect(screen.getByText('70.00%')).toBeTruthy();
    expect(screen.getByText(/Under 4: 0.7000 USD/)).toBeTruthy();
    expect(screen.getByText(/Hedge P\/L: 1.1000 USD/)).toBeTruthy();
    expect(screen.getByText(/Paired one-tick hedge is active/)).toBeTruthy();
    act(() => observer.emit('adaptive_streak_hedge.dashboard', null));
    expect(screen.queryByLabelText('Adaptive Streak Reversal and Continuation Hedge dashboard')).toBeNull();
});
