# Random Digit Recurrence: implementation status

The strategy core and an offline virtual backtest are implemented in
`src/external/bot-skeleton/services/tradeEngine/utils/random-digit-recurrence.js`
and `random-digit-recurrence-backtest.js`. The Free Bots workspace supports virtual observation and live three-tick Digit Differs contracts on the selected demo or real account. Live mode defaults to off.

The core maintains ten independent trackers, reserves pending slots, resets only the
settled or missed tracker, and supports simulated three-tick contracts. The backtest
requires an explicit payout and treats it as an estimate; it does not model broker
execution latency or claim profitability. Input ticks must already be deduplicated and
in order. When continuity is lost, the caller must invoke `resetIncomplete` and must
reconcile uncertain purchases before issuing new orders.

Outstanding work includes the dedicated responsive monitoring dashboard, history export,
backtest data retrieval, overlap-aware confidence analysis, and end-to-end testing against
an authenticated Deriv account. An uncertain purchase stops new orders and requires the
user to inspect account transactions before restarting. The implementation does not yet satisfy the complete
bot specification.
