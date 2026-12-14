import React from 'react';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import './adaptive-reset-dashboard.scss';

const DominantMomentumDashboard = () => {
    const [stats, setStats] = React.useState<any>(() => globalObserver.getState('dominantMomentumDashboard') || null);
    React.useEffect(() => {
        const update = (value: any) => setStats(value);
        globalObserver.register('dominant_momentum.dashboard', update);
        return () => globalObserver.unregister('dominant_momentum.dashboard', update);
    }, []);
    if (!stats) return null;
    return <section className='adaptive-reset-dashboard' aria-label='Dominant Digit Anchor Momentum dashboard'>
        <h3>Dominant Digit Anchor Momentum — Over 2</h3>
        <p>Selected trigger digits: {stats.selected?.join(', ') || 'none'} · Short-term Over 2: {stats.overPercent == null ? 'waiting' : `${stats.overPercent.toFixed(2)}%`}</p>
        <div className='adaptive-reset-dashboard__table'><table>
            <thead><tr><th>Digit</th><th>Long-term frequency</th><th>Short-term frequency</th><th>Momentum</th></tr></thead>
            <tbody>{stats.rows?.map((row: any) => <tr key={row.digit}><th scope='row'>{row.digit}</th>
                <td>{row.long.toFixed(2)}%</td><td>{row.short.toFixed(2)}%</td><td>{row.momentum.toFixed(2)} pp</td></tr>)}</tbody>
        </table></div>
        <p>Stake: {stats.stake} {stats.currency} · Profit/loss: {stats.profit} {stats.currency}</p>
        <p>Reason: {stats.reason || 'waiting'}</p>
    </section>;
};
export default DominantMomentumDashboard;
