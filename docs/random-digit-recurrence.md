# Random Digit Recurrence: implementation status

The strategy core and an offline virtual backtest are implemented in
`src/external/bot-skeleton/services/tradeEngine/utils/random-digit-recurrence.js`
and `random-digit-recurrence-backtest.js`. The Free Bots workspace places live Digit Differs contracts with a configurable tick duration on the selected demo or real account. No mode setting is required.

The core maintains ten independent trackers, reserves pending slots, resets only the
settled or missed tracker, and supports configurable virtual contract durations. The Free Bot uses one to three
observation ticks per stage, a user-selected duration, and the other Differs bots' 9.6% accumulated-loss recovery rule. To calculate the next stake from confirmed
settlements, recovery requires a maximum of one simultaneous contract. The backtest
requires an explicit payout and treats it as an estimate; it does not model broker
execution latency or claim profitability. Input ticks must already be deduplicated and
in order. When continuity is lost, the caller must invoke `resetIncomplete` and must
reconcile uncertain purchases before issuing new orders. Fixed-interval Volatility streams
can detect gaps; for irregular markets the feed does not provide enough information to
infer a missing tick from elapsed time alone. Disconnects still reset incomplete observations.

Outstanding work includes the dedicated responsive monitoring dashboard, history export,
backtest data retrieval, overlap-aware confidence analysis, and end-to-end testing against
an authenticated Deriv account. An uncertain purchase stops new orders and requires the
user to inspect account transactions before restarting. The implementation does not yet satisfy the complete
bot specification.
