# Random Digit Recurrence: implementation status

The strategy core and an offline virtual backtest are implemented in
`src/external/bot-skeleton/services/tradeEngine/utils/random-digit-recurrence.js`
and `random-digit-recurrence-backtest.js`. A virtual-only workspace is available in Free Bots and consumes the selected market tick feed. It does not place real contracts.

The core maintains ten independent trackers, reserves pending slots, resets only the
settled or missed tracker, and supports simulated three-tick contracts. The backtest
requires an explicit payout and treats it as an estimate; it does not model broker
execution latency or claim profitability. Input ticks must already be deduplicated and
in order. When continuity is lost, the caller must invoke `resetIncomplete` and must
reconcile uncertain purchases before issuing new orders.

Outstanding work includes the authenticated Deriv execution and reconciliation adapter,
market/contract availability checks, automatic reconnect handling, responsive monitoring dashboard,
configuration and risk controls, history export, backtest data retrieval and confidence
analysis, and end-to-end testing. The implementation does not yet satisfy the complete
bot specification.
