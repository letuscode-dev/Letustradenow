import React from 'react';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import './adaptive-reset-dashboard.scss';

const percent = (value: number | null | undefined) => Number.isFinite(value) ? `${(Number(value) * 100).toFixed(2)}%` : '—';
const amount = (value: number | null | undefined) => Number.isFinite(value) ? Number(value).toFixed(4) : '—';
const ConditionalAvoidanceDashboard = () => {
    const [stats, setStats] = React.useState<any>(() => globalObserver.getState('conditionalAvoidanceDashboard') || null);
    React.useEffect(() => {
        const update = (value: any) => setStats(value);
        globalObserver.register('conditional_avoidance.dashboard', update);
        return () => globalObserver.unregister('conditional_avoidance.dashboard', update);
    }, []);
    if (!stats) return null;
    return <section className='adaptive-reset-dashboard' aria-label='Adaptive Conditional Digit Avoidance dashboard'>
        <h3>Adaptive Conditional Digit Avoidance</h3>
        <p>Current anchor: <strong>{stats.anchor ?? '—'}</strong> · Selected barrier: <strong>{stats.selected ?? '—'}</strong></p>
        <p>Active contract barrier: {stats.activeBarrier ?? '—'}</p>
        <p>{stats.quoteContext || 'Current proposal'}: price {amount(stats.quote?.price)} · gross payout {amount(stats.quote?.payout)} · break-even {percent(stats.quote?.breakEven)} · expected return {amount(stats.quote?.expected)}</p>
        <div className='adaptive-reset-dashboard__table'><table>
            <thead><tr><th>Anchor</th><th>Least frequent successors (ties)</th><th>Observations</th><th>Conditional Differs probability</th></tr></thead>
            <tbody>{stats.rows?.map((row: any) => <tr key={row.anchor}><th scope='row'>{row.anchor}</th>
                <td>{row.successors?.length ? row.successors.join(', ') : '—'}</td><td>{row.total}</td><td>{percent(row.probability)}</td></tr>)}</tbody>
        </table></div>
        <p>Reason: {stats.reason || 'waiting'}</p>
        <p>Stake: {stats.stake} {stats.currency} · Profit/loss: {stats.profit} {stats.currency}</p>
        {stats.duration > 1 && <p className='adaptive-reset-dashboard__note'>The probability uses the next tick; it does not model the expiry digit for durations above one tick.</p>}
    </section>;
};
export default ConditionalAvoidanceDashboard;
