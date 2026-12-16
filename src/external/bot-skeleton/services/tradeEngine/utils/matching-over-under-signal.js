// Confirm that neither tick was replaced and no newer tick was discarded while
// the signal travelled through the Blockly interpreter.
export const isCurrentMatchingSignal = (service, signal) => {
    if (!signal) return false;
    const ticks = service.getCachedTicks(signal.symbol);
    if (!Array.isArray(ticks) || ticks.length < 2) return false;
    const previous = ticks[ticks.length - 2], current = ticks[ticks.length - 1];
    const discarded = service.getLastDiscardedTickEpoch?.(signal.symbol);
    return Boolean(previous && current && Number(previous.epoch) === signal.previousEpoch &&
        Number(previous.quote) === signal.previousQuote && Number(current.epoch) === signal.epoch &&
        Number(current.quote) === signal.quote && (discarded == null || Number(discarded) < signal.previousEpoch));
};
