export const requireTickDuration = duration => {
    if (duration == null || typeof duration === 'boolean' || (typeof duration === 'string' && !duration.trim()) ||
        !Number.isInteger(Number(duration)) || Number(duration) < 1 || Number(duration) > 10) {
        throw new Error('Contract duration must be between 1 and 10 ticks.');
    }
    return Number(duration);
};
