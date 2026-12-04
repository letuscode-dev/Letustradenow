# Random Digit Recurrence: implementation status

The strategy core and an offline virtual backtest are implemented in
`src/external/bot-skeleton/services/tradeEngine/utils/random-digit-recurrence.js`
and `random-digit-recurrence-backtest.js`. The Free Bots workspace places live Digit Differs and recovery Digit Under contracts with a configurable tick duration on the selected demo or real account. No mode setting is required.

The core maintains ten independent trackers, reserves pending slots, resets only the
settled or missed tracker, and supports configurable virtual contract durations. The Free Bot uses one to three
observation ticks per stage and a user-selected duration. After a loss, the bot pauses the
Differs strategy and watches Volatility 75 (1s) for two consecutive live digits below 5.
It then buys a Digit Under contract with barrier 7 and the configured duration. Recovery
uses accumulated loss divided by the user-configured net profit payout percentage
(default 40%), based on confirmed settlements, and requires a maximum of one simultaneous
contract. The percentage is an estimate used to calculate stake; the actual payout is set
by Deriv and may differ. Saved workspaces without this input default to 40%. The bot rejects percentages that would make the first recovery stake non-finite or zero at the account currency precision before placing a trade. A winning Under
contract returns the bot to Differs only once its actual profit has covered the accumulated
loss; a partial recovery continues in Under mode. Each new recovery attempt waits for two
fresh qualifying ticks. Take profit, stop loss and the consecutive-loss limit apply across
both contract types. The selected market continues to be used for Differs, while all Under
recovery trades use Volatility 75 (1s). The backtest
requires an explicit payout and treats it as an estimate; it does not model broker
execution latency or claim profitability. Input ticks must already be deduplicated and
in order. When continuity is lost, the caller must invoke `resetIncomplete` and must
reconcile uncertain purchases before issuing new orders. Fixed-interval Volatility streams
can detect gaps; for irregular markets the feed does not provide enough information to
infer a missing tick from elapsed time alone. Disconnects still reset incomplete observations.

Outstanding work includes the dedicated responsive monitoring dashboard, history export,
backtest data retrieval, overlap-aware confidence analysis, and end-to-end testing against
an authenticated Deriv account. An uncertain purchase stops new orders and requires the
user to inspect account transactions before restarting. A definitive purchase rejection stops the bot and reports the broker error rather than repeatedly submitting the same invalid contract. Trading and settlement polling are bound to the selected account and attached connection; changing either stops new entries. The implementation does not yet satisfy the complete
bot specification.
