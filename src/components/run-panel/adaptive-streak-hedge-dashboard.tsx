import React from 'react';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import './adaptive-reset-dashboard.scss';

const percent = (value: number | null | undefined) => Number.isFinite(value) ? `${(Number(value) * 100).toFixed(2)}%` : 'â€”';
const amount = (value: number | null | undefined) => Number.isFinite(value) ? Number(value).toFixed(4) : 'â€”';
const label = (value: string | null | undefined) => value ? value[0].toUpperCase() + value.slice(1) : 'waiting';

const AdaptiveStreakHedgeDashboard = () => {
    const [stats, setStats] = React.useState<any>(() => globalObserver.getState('adaptiveStreakHedgeDashboard') || null);
    React.useEffect(() => {
        const update = (value: any) => setStats(value);
        globalObserver.register('adaptive_streak_hedge.dashboard', update);
        return () => globalObserver.unregister('adaptive_streak_hedge.dashboard', update);
    }, []);
    if (!stats) return null;
    const rows = ['lower', 'upper'].flatMap(zone => ['reversal', 'continuation'].map(strategy => ({ zone, strategy, ...(stats.strategies?.[zone]?.[strategy] || {}) })));
    return <section className='adaptive-reset-dashboard' aria-label='Adaptive Streak Reversal and Continuation Hedge dashboard'>
        <h3>Adaptive Streak Reversal and Continuation Hedge</h3>
        <p>Live digits: <strong>{stats.recentDigits?.length ? stats.recentDigits.join(' ') : 'waiting'}</strong></p>
        <p>Current zone: <strong>{label(stats.currentZone)}</strong> · Streak: <strong>{stats.streakLength || 0}/{stats.streakTarget || 4}</strong> · Active strategy: <strong>{label(stats.activeStrategy)}</strong></p>
        <p>Under 4: {amount(stats.allocation?.underStake)} {stats.currency} · Over 5: {amount(stats.allocation?.overStake)} {stats.currency} · Allocation: {stats.allocation?.primaryPercent ?? 70}:{stats.allocation?.secondaryPercent ?? 30}</p>
        <div className='adaptive-reset-dashboard__table'><table>
            <thead><tr><th>Streak zone</th><th>Strategy</th><th>Virtual signals</th><th>Win rate</th><th>Virtual net P/L</th><th>Expected value</th><th>95% lower EV</th><th>Loss streak</th></tr></thead>
            <tbody>{rows.map(row => <tr key={`${row.zone}-${row.strategy}`}>
                <th scope='row'>{label(row.zone)}</th><td>{label(row.strategy)}</td><td>{row.signals ?? 0}</td><td>{percent(row.winRate)}</td>
                <td>{amount(row.netProfit)}</td><td>{amount(row.expectedValue)}</td><td>{amount(row.lowerConfidenceEV)}</td><td>{row.consecutiveLosses ?? 0}</td>
            </tr>)}</tbody>
        </table></div>
        <p>Hedge P/L: {amount(stats.totalProfit)} {stats.currency} · Current quoted EV: {amount(stats.expectedValue)} {stats.currency} · Trades: {stats.totalTrades ?? 0} · Max drawdown: {amount(stats.maxDrawdown)} {stats.currency}</p>
        <p>Consecutive wins/losses: {stats.consecutiveWins ?? 0}/{stats.consecutiveLosses ?? 0} · Hedge: {stats.activeHedge ? `#${stats.activeHedge.id} ${stats.activeHedge.status}` : 'none'}</p>
        <p>Reason: {stats.reason || 'waiting'}</p>
        <p className='adaptive-reset-dashboard__note'>Virtual outcomes are resolved only on the next tick. Their normalized P/L validates direction; live EV is repriced from the current Under 4 and Over 5 proposals before either leg is bought.</p>
    </section>;
};

export default AdaptiveStreakHedgeDashboard;
