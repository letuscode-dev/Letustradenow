# Random Digit Recurrence

The Free Bot tracks each digit from 0 to 9 independently on one selected market,
which defaults to Volatility 75 (1s). For each reference digit, it records the next
live digit and buys Digit Differs against that recorded digit when the reference next
appears. For example, `4, 7, 4` buys Differs 7 at the second 4. If the next digit is
itself the reference, as in `4, 4`, it is both the recorded digit and the second
occurrence. Contracts use the configured tick duration and the selected demo or real
account. Existing saved workspaces may contain the old observation-count input; it is
ignored because the strategy now records exactly one digit.

Only one contract can be active or pending when recovery is enabled. Other signals
that occur during a pending or active contract are recorded as missed rather than
queued for a stale purchase; their reference tick can start the next pattern. The latest
fresh subscription tick received while starting can seed a pattern once attachment completes.
After a confirmed loss, the bot pauses Differs, clears
its incomplete patterns, and watches Volatility 75 (1s) for two consecutive fresh
even digits (0, 2, 4, 6, or 8). It then buys Under 7 with the configured duration. If the selected
Differs market is different, the recovery feed is separate and only used for recovery
signals. The next stake is accumulated loss divided by the configured estimated net
profit payout percentage (default 40%). The actual payout is set by Deriv and may
differ, so a partial recovery continues in Under mode until confirmed profit covers
the loss. Take profit, stop loss, and the consecutive-loss limit apply across both
contract types.

The bot rejects percentages that produce a non-finite or zero first recovery stake at
the account currency precision before placing a trade. A definitive purchase rejection
stops the bot and reports the broker error. An uncertain purchase stops new orders and
requires the user to inspect account transactions before restarting. Account or
connection changes stop new entries, and confirmed contracts remain tracked for
settlement where possible.

Fixed-interval Volatility feeds can detect gaps; for irregular markets the feed does
not provide enough information to infer a missing tick from elapsed time alone.
Disconnects reset incomplete observations. Orders depend on connectivity and broker
response, so execution on every tick cannot be guaranteed. The offline backtest uses
an explicitly estimated payout and does not model execution latency or profitability.

Routine per-tick observation events are not written to the journal; trade signals,
purchases, settlements, stops and errors remain visible.
