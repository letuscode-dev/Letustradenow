import React from 'react';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import './adaptive-reset-dashboard.scss';

const DualDigitMomentumDashboard = () => {
    const [stats, setStats] = React.useState<any>(() => globalObserver.getState('dualDigitMomentumDashboard') || null);
    React.useEffect(() => {
        const update = (value: any) => setStats(value);
        globalObserver.register('dual_digit_momentum.dashboard', update);
        return () => globalObserver.unregister('dual_digit_momentum.dashboard', update);
    }, []);
    if (!stats) return null;
    return <section className='adaptive-reset-dashboard' aria-label='Dual Digit Momentum dashboard'>
        <h3>Dual Digit Momentum — Over 2 &amp; Under 7</h3>
        <p>Trading: {stats.tradeDirection === 'OVER' ? 'Over 2 only' : stats.tradeDirection === 'UNDER' ? 'Under 7 only' : 'Both Over 2 and Under 7'}</p>
        <p>Consecutive increases: {stats.confirmedPair?.join(' → ') || (stats.lastIncreasingDigit == null ? 'waiting' : `${stats.lastIncreasingDigit} — waiting for a different digit`)}</p>
        <p>Trade barriers are selected automatically: Over 2 or Under 7.</p>
        <div className='adaptive-reset-dashboard__table'><table>
            <thead><tr><th>Digit</th><th>Previous frequency</th><th>Current frequency</th><th>Momentum</th><th>Entry eligibility</th></tr></thead>
            <tbody>{stats.rows?.map((row: any) => <tr key={row.digit}><th scope='row'>{row.digit}</th>
                <td>{row.previous == null ? '—' : `${row.previous.toFixed(2)}%`}</td><td>{row.current.toFixed(2)}%</td><td>{row.momentum == null ? '—' : `${row.momentum.toFixed(2)} pp`}</td>
                <td>{row.eligible ? `Eligible: ${row.direction}` : 'Not eligible'}</td></tr>)}</tbody>
        </table></div>
        <p>Stake: {stats.stake} {stats.currency} · Profit/loss: {stats.profit} {stats.currency}</p>
        <p>Reason: {stats.reason || 'waiting'}</p>
    </section>;
};
export default DualDigitMomentumDashboard;
