import { createMirrorStream } from '../mirror-stream';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('mirror tick stream ordering', () => {
    const makeRuntime = () => ({ tick: jest.fn(), resetWindow: jest.fn(), stop: jest.fn() });

    it('keeps a large buffered batch ordered and only allows the latest tick to execute', () => {
        const runtime = { ...makeRuntime(), staleBufferedAnalysisOnly: true };
        const stream = createMirrorStream({ runtime, history: jest.fn(), journal: jest.fn() });
        const ticks = Array.from({ length: 3000 }, (_, index) => ({ epoch: index + 1, digit: index % 10 }));
        stream.ingestBatch(ticks);
        expect(runtime.tick).toHaveBeenCalledTimes(ticks.length);
        expect(runtime.tick.mock.calls).toEqual(ticks.map((tick, index) => [tick.digit, tick.epoch, index === ticks.length - 1]));
        expect(runtime.stop).not.toHaveBeenCalled();
    });

    it('checks freshness only for the latest buffered tick and preserves stale protection', () => {
        const now = jest.spyOn(Date, 'now').mockReturnValue(1500);
        try {
            const runtime = { ...makeRuntime(), staleBufferedAnalysisOnly: true };
            const stream = createMirrorStream({ runtime, history: jest.fn(), journal: jest.fn() });
            stream.ingestBatch([{ epoch: 1, digit: 1, receivedAt: 1000 }, { epoch: 2, digit: 2, receivedAt: 1000 },
                { epoch: 3, digit: 3, receivedAt: 1000 }]);
            expect(runtime.tick.mock.calls).toEqual([[1, 1, false, 1000], [2, 2, false, 1000], [3, 3, true, 1000]]);
            expect(now).toHaveBeenCalledTimes(1);
            now.mockReturnValue(3000);
            stream.ingest({ epoch: 4, digit: 4, receivedAt: 1000 });
            expect(runtime.tick).toHaveBeenLastCalledWith(4, 4, false, 1000);
        } finally { now.mockRestore(); }
    });

    it('does not read the clock for ticks when the strategy does not use stale-buffer checks', () => {
        const now = jest.spyOn(Date, 'now').mockReturnValue(5000);
        try {
            const runtime = makeRuntime();
            const stream = createMirrorStream({ runtime, history: jest.fn(), journal: jest.fn() });
            stream.ingest({ epoch: 1, digit: 1, receivedAt: 1000 });
            expect(runtime.tick).toHaveBeenCalledWith(1, 1, true, 1000);
            expect(now).not.toHaveBeenCalled();
        } finally { now.mockRestore(); }
    });

    it('does not process a reentrant live tick until its missing history is recovered', async () => {
        const runtime = makeRuntime();
        let resolveHistory;
        const history = jest.fn(() => new Promise(resolve => { resolveHistory = resolve; }));
        const stream = createMirrorStream({ runtime, history, journal: jest.fn() });
        runtime.tick.mockImplementation((_digit, epoch) => {
            if (epoch === 1) stream.ingest({ epoch: 3, digit: 3 });
        });
        stream.ingest({ epoch: 1, digit: 1 });
        await Promise.resolve();
        expect(history).toHaveBeenCalledTimes(1);
        expect(runtime.tick.mock.calls).toEqual([[1, 1, true]]);
        resolveHistory([{ epoch: 2, digit: 2 }]);
        await flush();
        expect(runtime.tick.mock.calls).toEqual([[1, 1, true], [2, 2, false], [3, 3, true]]);
    });

    it('continues buffering live ticks while the gap is recovered in order', async () => {
        const runtime = makeRuntime();
        let resolveHistory;
        const history = jest.fn(() => new Promise(resolve => { resolveHistory = resolve; }));
        const stream = createMirrorStream({ runtime, history, journal: jest.fn() });
        stream.ingest({ epoch: 1, digit: 7 });
        stream.ingest({ epoch: 3, digit: 7 });
        stream.ingest({ epoch: 4, digit: 4 });
        await Promise.resolve();
        expect(runtime.tick).toHaveBeenCalledTimes(1);
        expect(history).toHaveBeenCalledWith(2, 2);
        resolveHistory([{ epoch: 2, digit: 4 }]);
        await flush();
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true], [4, 2, false], [7, 3, true], [4, 4, true]]);
    });

    it('recovers missing standard-market ticks at two-second intervals', async () => {
        const runtime = makeRuntime();
        const history = jest.fn().mockResolvedValue([{ epoch: 3, digit: 4 }]);
        const stream = createMirrorStream({ runtime, history, journal: jest.fn(), tickInterval: 2 });
        stream.ingest({ epoch: 1, digit: 7 });
        stream.ingest({ epoch: 5, digit: 7 });
        await flush();
        expect(history).toHaveBeenCalledWith(3, 3);
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true], [4, 3, false], [7, 5, true]]);
        stream.ingest({ epoch: 6, digit: 4 });
        expect(runtime.stop).toHaveBeenCalledWith('Unexpected tick interval; continuity cannot be verified');
    });

    it('stops on missing history and refuses out-of-order ticks', async () => {
        const runtime = makeRuntime();
        const stream = createMirrorStream({ runtime, history: async () => [], journal: jest.fn() });
        stream.ingest({ epoch: 1, digit: 1 });
        stream.ingest({ epoch: 3, digit: 1 });
        await flush();
        expect(runtime.stop).toHaveBeenCalledWith('Tick history did not fully restore the missing sequence');
        expect(runtime.resetWindow).toHaveBeenCalled();
        const other = makeRuntime();
        const second = createMirrorStream({ runtime: other, history: jest.fn(), journal: jest.fn() });
        second.ingest({ epoch: 3, digit: 1 });
        second.ingest({ epoch: 2, digit: 2 });
        expect(other.stop).toHaveBeenCalledWith('Duplicate or out-of-order tick');
    });

    it('stops when history recovery times out and ignores a late response', async () => {
        jest.useFakeTimers();
        try {
            const runtime = makeRuntime();
            let resolveHistory;
            const stream = createMirrorStream({ runtime, history: () => new Promise(resolve => { resolveHistory = resolve; }), journal: jest.fn() });
            stream.ingest({ epoch: 1, digit: 1 });
            stream.ingest({ epoch: 3, digit: 3 });
            const waiting = stream.whenReady();
            const rejection = expect(waiting).rejects.toThrow('Tick history recovery timed out');
            await Promise.resolve();
            jest.advanceTimersByTime(5000);
            await rejection;
            expect(runtime.stop).toHaveBeenCalledWith('Tick history recovery timed out');
            resolveHistory([{ epoch: 2, digit: 2 }]);
            await Promise.resolve();
            await Promise.resolve();
            expect(runtime.tick).toHaveBeenCalledTimes(1);
        } finally {
            jest.useRealTimers();
        }
    });

    it('retries interrupted history recovery after reconnect without processing ticks early', async () => {
        const runtime = makeRuntime();
        let rejectOldHistory;
        const history = jest.fn()
            .mockImplementationOnce(() => new Promise((_, reject) => { rejectOldHistory = reject; }))
            .mockResolvedValueOnce([{ epoch: 2, digit: 4 }]);
        const stream = createMirrorStream({ runtime, history, journal: jest.fn() });
        stream.ingest({ epoch: 1, digit: 7 });
        stream.ingest({ epoch: 3, digit: 7 });
        await Promise.resolve();
        stream.disconnect();
        stream.ingest({ epoch: 4, digit: 4 });
        rejectOldHistory(new Error('socket closed'));
        await flush();
        expect(runtime.stop).not.toHaveBeenCalled();
        expect(runtime.tick).toHaveBeenCalledTimes(1);
        stream.resume();
        await flush();
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true], [4, 2, false], [7, 3, true], [4, 4, true]]);
    });

    it('does not treat a different price in the same second as a replayed snapshot', () => {
        const runtime = makeRuntime();
        const stream = createMirrorStream({ runtime, history: jest.fn(), journal: jest.fn() });
        stream.ingest({ epoch: 1, digit: 5, quote: 123.45 });
        stream.ingest({ epoch: 1, digit: 6, quote: 123.46, snapshot: true });
        expect(runtime.stop).toHaveBeenCalledWith('Duplicate or out-of-order tick');
    });

    it('reports readiness only after missing ticks have been restored', async () => {
        const runtime = makeRuntime();
        let resolveHistory;
        const stream = createMirrorStream({ runtime, journal: jest.fn(),
            history: () => new Promise(resolve => { resolveHistory = resolve; }) });
        stream.ingest({ epoch: 1, digit: 7 });
        stream.ingest({ epoch: 3, digit: 7 });
        await Promise.resolve();
        let ready = false;
        const waiting = stream.whenReady().then(() => { ready = true; });
        await Promise.resolve();
        expect(ready).toBe(false);
        resolveHistory([{ epoch: 2, digit: 4 }]);
        await waiting;
        expect(ready).toBe(true);
        expect(runtime.tick.mock.calls).toEqual([[7, 1, true], [4, 2, false], [7, 3, true]]);
    });

    it('rejects readiness when tick history cannot restore the gap', async () => {
        const runtime = makeRuntime();
        let resolveHistory;
        const stream = createMirrorStream({ runtime, journal: jest.fn(),
            history: () => new Promise(resolve => { resolveHistory = resolve; }) });
        stream.ingest({ epoch: 1, digit: 7 });
        stream.ingest({ epoch: 3, digit: 7 });
        await Promise.resolve();
        const waiting = stream.whenReady();
        resolveHistory([]);
        await expect(waiting).rejects.toThrow('Tick history did not fully restore the missing sequence');
        expect(runtime.stop).toHaveBeenCalledWith('Tick history did not fully restore the missing sequence');
    });
    it('preserves same-second ticks and natural gaps on irregular markets', () => {
        const runtime = makeRuntime();
        const history = jest.fn();
        const stream = createMirrorStream({ runtime, history, journal: jest.fn(), tickInterval: null });
        stream.ingest({ epoch: 10, digit: 4, quote: 100.04 });
        stream.ingest({ epoch: 10, digit: 4, quote: 100.04 });
        stream.ingest({ epoch: 10, digit: 5, quote: 100.05 });
        stream.ingest({ epoch: 25, digit: 6, quote: 100.06 });
        expect(runtime.tick.mock.calls).toEqual([[4, 10, true], [4, 10, true], [5, 10, true], [6, 25, true]]);
        expect(history).not.toHaveBeenCalled();
        stream.ingest({ epoch: 24, digit: 7 });
        expect(runtime.stop).toHaveBeenCalledWith('Duplicate or out-of-order tick');
    });
});
