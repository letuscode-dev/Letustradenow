import React from 'react';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import './adaptive-reset-dashboard.scss';

const percent = (value: number | null | undefined) => Number.isFinite(value) ? `${(Number(value) * 100).toFixed(2)}%` : '—';
const amount = (value: number | null | undefined) => Number.isFinite(value) ? Number(value).toFixed(4) : '—';

/** Live snapshot for the adaptive bot; journal remains the audit trail. */
const AdaptiveResetDashboard = () => {
    const [stats, setStats] = React.useState<any>(() => globalObserver.getState('adaptiveResetDashboard') || null);
    React.useEffect(() => {
        const update = (value: any) => setStats(value);
        globalObserver.register('adaptive_reset.dashboard', update);
        return () => globalObserver.unregister('adaptive_reset.dashboard', update);
    }, []);
    if (!stats) return null;
    const historical = stats.historical || {}, quotes = stats.quotes || {};
    const row = (type: 'RESETCALL' | 'RESETPUT', label: string) => {
        const q = quotes[type], call = type === 'RESETCALL';
        return <tr key={type}>
            <th scope='row'>{label}</th><td>{historical.observations ?? 0}</td>
            <td>{call ? historical.callWins ?? 0 : historical.putWins ?? 0} / {call ? historical.callLosses ?? 0 : historical.putLosses ?? 0}</td>
            <td>{percent(historical[type])}</td><td>{amount(q?.price)}</td><td>{amount(q?.payout)}</td>
            <td>{percent(q?.breakEven)}</td><td>{amount(q?.expected)}</td>
        </tr>;
    };
    return <section className='adaptive-reset-dashboard' aria-label='Adaptive Reset Probability Matrix dashboard'>
        <h3>Adaptive Reset Probability Matrix</h3>
        <p>Pattern: <strong>{stats.pattern || 'none'}</strong> · Selected: <strong>{stats.selected || 'none'}</strong></p>
        <div className='adaptive-reset-dashboard__table'><table>
            <thead><tr><th>Contract</th><th>Observations</th><th>Wins / losses</th><th>Win rate</th><th>Price</th><th>Payout</th><th>Break-even</th><th>Expected return</th></tr></thead>
            <tbody>{row('RESETCALL', 'Reset Call')}{row('RESETPUT', 'Reset Put')}</tbody>
        </table></div>
        <p>Stake: {stats.stake} {stats.currency} · Profit/loss: {stats.profit} {stats.currency}</p>
        <p>Reason: {stats.reason || 'waiting'}</p>
        <p className='adaptive-reset-dashboard__note'>Historical outcomes are simulated using an assumed immediate processing time and next-tick entry.</p>
    </section>;
};

export default AdaptiveResetDashboard;
