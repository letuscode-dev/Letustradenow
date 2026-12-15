import React from 'react';
import { observer } from 'mobx-react-lite';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import { useStore } from '@/hooks/useStore';
import './adaptive-reset-dashboard.scss';

type Stats = {
    digit: number | null; quote: number | null; pip: number | null; stake: number; level: number; active: string | null;
    latency: number | null; trades: number; wins: number; losses: number; consecutiveWins: number; consecutiveLosses: number;
    totalProfit: number; maxDrawdown: number; currency: string; reason?: string;
    config: { symbol: string; duration: number; stake: number; takeProfit: number; stopLoss: number;
        martingaleEnabled: boolean; multiplier: number; maxSteps: number; maxStake: number };
};

const OddDigitOverDashboard = observer(() => {
    const { client } = useStore();
    const [stats, setStats] = React.useState<Stats | null>(() => globalObserver.getState('oddDigitOverDashboard') || null);
    React.useEffect(() => {
        globalObserver.register('odd_digit_over.dashboard', setStats);
        return () => globalObserver.unregister('odd_digit_over.dashboard', setStats);
    }, []);
    if (!stats) return null;
    const c = stats.config;
    const settled = stats.wins + stats.losses;
    return <section className='adaptive-reset-dashboard' aria-label='Odd Digit Over 2 dashboard'>
        <h3>Digit Over 2 Odd Digit Trigger</h3>
        <p>Market: {c.symbol} · Price: {stats.quote == null ? 'waiting' : Number(stats.quote).toFixed(stats.pip ?? 0)} · Digit: {stats.digit ?? 'waiting'} {stats.digit == null ? '' : stats.digit % 2 ? '(odd)' : '(even)'}</p>
        <p>Stake: {stats.stake} {stats.currency} · Martingale level: {stats.level} · Contract: {stats.active ? `#${stats.active} active` : 'waiting'}</p>
        <p>Account balance: {client.balance} {stats.currency} · Signal to purchase confirmation: {stats.latency == null ? 'waiting' : `${stats.latency} ms`}</p>
        <p>Trades: {stats.trades} · Wins: {stats.wins} · Losses: {stats.losses} · Win rate: {settled ? `${(100 * stats.wins / settled).toFixed(2)}%` : 'waiting'}</p>
        <p>Consecutive wins/losses: {stats.consecutiveWins}/{stats.consecutiveLosses} · Session P/L: {stats.totalProfit} {stats.currency} · Maximum drawdown: {stats.maxDrawdown} {stats.currency}</p>
        <p>Duration: {c.duration} ticks · Initial stake: {c.stake} · Take profit: {c.takeProfit} · Stop loss: {c.stopLoss}</p>
        <p>Martingale: {c.martingaleEnabled ? 'on' : 'off'} · Multiplier: {c.multiplier} · Maximum steps: {c.maxSteps} · Maximum stake: {c.maxStake}</p>
        <p>{stats.reason}</p>
    </section>;
});
export default OddDigitOverDashboard;
