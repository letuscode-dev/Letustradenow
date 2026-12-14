import React from 'react';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import './adaptive-reset-dashboard.scss';

const percentage = (value: number | null | undefined) => value == null ? '—' : `${value.toFixed(2)}%`;
const UnchangedPercentageDashboard = () => {
    const [stats, setStats] = React.useState<any>(() => globalObserver.getState('unchangedPercentageDashboard') || null);
    React.useEffect(() => {
        const update = (value: any) => setStats(value);
        globalObserver.register('unchanged_percentage.dashboard', update);
        return () => globalObserver.unregister('unchanged_percentage.dashboard', update);
    }, []);
    if (!stats) return null;
    return <section className='adaptive-reset-dashboard' aria-label='Unchanged Percentage Digit Differs dashboard'>
        <h3>Unchanged Percentage — Digit Differs</h3>
        <p>Incoming digit: <strong>{stats.incoming ?? '—'}</strong> · Outgoing digit: <strong>{stats.outgoing ?? '—'}</strong></p>
        <p>Previous percentage: {percentage(stats.previous)} · Updated percentage: {percentage(stats.current)}</p>
        <p>Entry status: {stats.status || 'waiting'}</p>
        <p>Stake: {stats.stake} {stats.currency} · Profit/loss: {stats.profit} {stats.currency}</p>
        <p>The prediction barrier is the incoming digit.</p>
    </section>;
};
export default UnchangedPercentageDashboard;
