import { api_base } from '../../../api/api-base';
import Ticks from '../Ticks';
import * as tickHelpers from '../../utils/helpers';

jest.mock('../../../api/api-base', () => ({ api_base: {} }));

it('reads the current digit synchronously from the cache and rejects uncertain precision', () => {
    const tick = { quote: 123.45 };
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10';
    engine.$scope = { ticksService: { getLatestTick: jest.fn(() => tick) } };
    api_base.pip_sizes = { JD10: 2 };
    const format = jest.spyOn(Number.prototype, 'toFixed');
    try {
        expect(engine.getCachedLastDigit()).toBe(5);
        expect(engine.getCachedLastDigit()).toBe(5);
        expect(format).toHaveBeenCalledTimes(1);
        tick.quote = 123.4;
        expect(engine.getCachedLastDigit()).toBe(0);
        api_base.pip_sizes.JD10 = 0;
        expect(engine.getCachedLastDigit()).toBe(-1);
        tick.quote = 123;
        expect(engine.getCachedLastDigit()).toBe(3);
        delete api_base.pip_sizes.JD10;
        expect(engine.getCachedLastDigit()).toBe(-1);
        engine.$scope.ticksService.pipSizes = { JD10: 2 };
        expect(engine.getCachedLastDigit()).toBe(0);
        tick.quote = NaN;
        expect(engine.getCachedLastDigit()).toBe(-1);
        engine.$scope.ticksService.getLatestTick.mockReturnValue(null);
        expect(engine.getCachedLastDigit()).toBe(-1);
    } finally { format.mockRestore(); }
});

it('checks the chosen parity and streak length using only the latest digits', () => {
    const ticks = [1, 3, 5, 2, 4, 6].map((digit, index) => ({ epoch: index + 1, quote: 100 + digit / 100 }));
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10'; engine.options = { contractTypes: ['DIGITEVEN', 'DIGITODD'] };
    const getCachedTicks = jest.fn(() => ticks);
    engine.$scope = { ticksService: { getCachedTicks } };
    api_base.pip_sizes = { JD10: 2 }; api_base.api = { connection: { readyState: 1 } };
    expect(engine.matchesOddEvenStreak(0, 1)).toBe(true);
    expect(engine.matchesOddEvenStreak(0, 2)).toBe(true);
    expect(engine.matchesOddEvenStreak(0, 3)).toBe(true);
    expect(engine.matchesOddEvenStreak(0, 4)).toBe(false);
    expect(engine.matchesOddEvenStreak(1, 1)).toBe(false);
    ticks.push({ epoch: 7, quote: 100.09 });
    expect(engine.matchesOddEvenStreak(1, 1)).toBe(true);
    expect(engine.matchesOddEvenStreak(1, 2)).toBe(false);
    for (const invalid of [0, -1, 1.5, 1001, NaN, null, '', true]) expect(engine.matchesOddEvenStreak(1, invalid)).toBe(false);
    expect(engine.matchesOddEvenStreak(1, 8)).toBe(false);
    engine.options.contractTypes = ['DIGITEVEN'];
    expect(engine.matchesOddEvenStreak(1, 1)).toBe(false);
    engine.options.contractTypes = ['DIGITODD'];
    delete api_base.pip_sizes.JD10;
    expect(engine.matchesOddEvenStreak(1, 1)).toBe(false);
    expect(getCachedTicks).toHaveBeenCalled();
});

it('requires the entire streak to follow any discarded tick or connection change', () => {
    const ticks = [{ epoch: 1, quote: 1.01 }, { epoch: 2, quote: 1.03 }, { epoch: 3, quote: 1.05 }];
    let discarded;
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10'; engine.options = { contractTypes: ['DIGITODD'] };
    engine.$scope = { ticksService: { getCachedTicks: () => ticks, getLastDiscardedTickEpoch: () => discarded } };
    api_base.pip_sizes = { JD10: 2 }; api_base.api = { connection: { readyState: 1 } };
    expect(engine.matchesOddEvenStreak(1, 3)).toBe(true);
    discarded = 2;
    expect(engine.matchesOddEvenStreak(1, 2)).toBe(false);
    expect(engine.matchesOddEvenStreak(1, 1)).toBe(true);
    api_base.api.connection = { readyState: 1 };
    ticks.push({ epoch: 4, quote: 1.07 });
    expect(engine.matchesOddEvenStreak(1, 2)).toBe(false);
    expect(engine.matchesOddEvenStreak(1, 1)).toBe(true);
    ticks.push({ epoch: 5, quote: 1.09 });
    expect(engine.matchesOddEvenStreak(1, 2)).toBe(true);
    api_base.api.connection.readyState = 3;
    expect(engine.matchesOddEvenStreak(1, 1)).toBe(false);
    api_base.api.connection.readyState = 1;
    ticks.push({ epoch: 6, quote: 1.01 });
    expect(engine.matchesOddEvenStreak(1, 2)).toBe(false);
    expect(engine.matchesOddEvenStreak(1, 1)).toBe(true);
    ticks.push({ epoch: 7, quote: 1.03 });
    expect(engine.matchesOddEvenStreak(1, 2)).toBe(true);
});

it('handles the full cached streak limit and rejects malformed ticks', () => {
    const ticks = Array.from({ length: 1000 }, (_, index) => ({ epoch: index + 1, quote: 1.02 }));
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10'; engine.options = { contractTypes: ['DIGITEVEN'] };
    engine.$scope = { ticksService: { getCachedTicks: () => ticks } };
    api_base.pip_sizes = { JD10: 2 }; api_base.api = { connection: { readyState: 1 } };
    expect(engine.matchesOddEvenStreak(0, 1000)).toBe(true);
    ticks[10].quote = 1.03;
    expect(engine.matchesOddEvenStreak(0, 1000)).toBe(false);
    ticks[10].quote = 1.02; ticks[10].epoch = ticks[11].epoch;
    expect(engine.matchesOddEvenStreak(0, 1000)).toBe(false);
    ticks[10].epoch = 11; ticks[999].quote = NaN;
    expect(engine.matchesOddEvenStreak(0, 1)).toBe(false);
});

it('matches only an opposite-to-selected two-tick transition with known precision', () => {
    const ticks = [{ epoch: 1, quote: 100.01 }, { epoch: 2, quote: 100.02 }];
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10';
    engine.options = { contractTypes: ['DIGITEVEN', 'DIGITODD'] };
    engine.$scope = { ticksService: { getCachedTicks: () => ticks, pipSizes: {} } };
    api_base.pip_sizes = { JD10: 2 };
    api_base.api = { connection: { readyState: 1 } };
    expect(engine.resolveOddEvenSelection(0)).toBe(0);
    expect(engine.resolveOddEvenSelection(1)).toBe(1);
    expect(engine.resolveOddEvenSelection(2)).toBe(-1);
    for (let previous = 0; previous < 10; previous += 1) for (let current = 0; current < 10; current += 1) {
        ticks[0].quote = 100 + previous / 100; ticks[1].quote = 100 + current / 100;
        expect(engine.matchesOddEvenTransition(0)).toBe(previous % 2 === 1 && current % 2 === 0);
        expect(engine.matchesOddEvenTransition(1)).toBe(previous % 2 === 0 && current % 2 === 1);
    }
    ticks[0].quote = 100.01; ticks[1].quote = 100.02;
    engine.options.contractTypes = ['DIGITODD'];
    expect(engine.resolveOddEvenSelection(0)).toBe(1);
    expect(engine.matchesOddEvenTransition(0)).toBe(false);
    engine.options.contractTypes = ['DIGITEVEN'];
    expect(engine.resolveOddEvenSelection(1)).toBe(0);
    engine.options.contractTypes = ['DIGITEVEN', 'DIGITODD'];
    delete api_base.pip_sizes.JD10;
    expect(engine.matchesOddEvenTransition(0)).toBe(false);
    api_base.pip_sizes.JD10 = 2;
    ticks[0].epoch = 2;
    expect(engine.matchesOddEvenTransition(0)).toBe(false);
    ticks[0].epoch = 1; ticks[0].quote = NaN;
    expect(engine.matchesOddEvenTransition(0)).toBe(false);
    ticks.pop();
    expect(engine.matchesOddEvenTransition(0)).toBe(false);
});

it('does not treat ticks as consecutive when the shared feed discarded an update', () => {
    const ticks = [{ epoch: 10, quote: 1.01 }, { epoch: 11, quote: 1.02 }];
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10'; engine.options = { contractTypes: ['DIGITEVEN'] };
    engine.$scope = { ticksService: { getCachedTicks: () => ticks, getLastDiscardedTickEpoch: () => 10 } };
    api_base.pip_sizes = { JD10: 2 }; api_base.api = { connection: { readyState: 1 } };
    expect(engine.matchesOddEvenTransition(0)).toBe(false);
    ticks[0] = { epoch: 11, quote: 1.01 }; ticks[1] = { epoch: 12, quote: 1.02 };
    expect(engine.matchesOddEvenTransition(0)).toBe(true);
});

it('returns the parity of identical digits only and requires both contracts', () => {
    const ticks = [{ epoch: 1, quote: 100 }, { epoch: 2, quote: 100 }];
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10'; engine.options = { contractTypes: ['DIGITEVEN', 'DIGITODD'] };
    const getCachedTicks = jest.fn(() => ticks);
    engine.$scope = { ticksService: { getCachedTicks } };
    api_base.pip_sizes = { JD10: 2 }; api_base.api = { connection: { readyState: 1 } };
    for (let previous = 0; previous < 10; previous += 1) for (let current = 0; current < 10; current += 1) {
        ticks[0].quote = 100 + previous / 100; ticks[1].quote = 100 + current / 100;
        expect(engine.getMatchingOddEvenPair()).toBe(previous === current ? current % 2 : -1);
    }
    expect(getCachedTicks).toHaveBeenCalledTimes(100);
    engine.options.contractTypes = ['DIGITEVEN'];
    expect(engine.getMatchingOddEvenPair()).toBe(-1);
    engine.options.contractTypes = ['DIGITODD'];
    expect(engine.getMatchingOddEvenPair()).toBe(-1);
    engine.options.contractTypes = ['DIGITEVEN', 'DIGITODD'];
    delete api_base.pip_sizes.JD10;
    expect(engine.getMatchingOddEvenPair()).toBe(-1);
});

it('selects Over or Under for identical digits only when both types are enabled', () => {
    const ticks = [{ epoch: 1, quote: 100 }, { epoch: 2, quote: 100 }];
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10'; engine.options = { contractTypes: ['DIGITOVER', 'DIGITUNDER'] };
    const getCachedTicks = jest.fn(() => ticks);
    engine.$scope = { ticksService: { getCachedTicks } };
    api_base.pip_sizes = { JD10: 2 }; api_base.api = { connection: { readyState: 1 } };
    for (let previous = 0; previous < 10; previous += 1) for (let current = 0; current < 10; current += 1) {
        ticks[0].quote = 100 + previous / 100; ticks[1].quote = 100 + current / 100;
        expect(engine.getMatchingOverUnderPair()).toBe(previous === current ? current % 2 : -1);
    }
    expect(getCachedTicks).toHaveBeenCalledTimes(100);
    engine.options.contractTypes = ['DIGITOVER'];
    expect(engine.getMatchingOverUnderPair()).toBe(-1);
    engine.options.contractTypes = ['DIGITEVEN', 'DIGITODD'];
    expect(engine.getMatchingOverUnderPair()).toBe(-1);
});

it('waits for a clean matching pair after a feed gap or connection change', () => {
    const ticks = [{ epoch: 1, quote: 1.03 }, { epoch: 2, quote: 1.03 }];
    let discardedEpoch = 1;
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10'; engine.options = { contractTypes: ['DIGITEVEN', 'DIGITODD'] };
    engine.$scope = { ticksService: { getCachedTicks: () => ticks, getLastDiscardedTickEpoch: () => discardedEpoch } };
    api_base.pip_sizes = { JD10: 2 }; api_base.api = { connection: { readyState: 1 } };
    expect(engine.getMatchingOddEvenPair()).toBe(-1);
    ticks[0] = { epoch: 2, quote: 1.03 }; ticks[1] = { epoch: 3, quote: 1.03 };
    expect(engine.getMatchingOddEvenPair()).toBe(1);
    api_base.api.connection = { readyState: 1 };
    ticks[0] = { epoch: 3, quote: 1.07 }; ticks[1] = { epoch: 10, quote: 1.07 };
    expect(engine.getMatchingOddEvenPair()).toBe(-1);
    ticks[0] = { epoch: 10, quote: 1.07 }; ticks[1] = { epoch: 11, quote: 1.07 };
    expect(engine.getMatchingOddEvenPair()).toBe(1);
    discardedEpoch = 11;
    expect(engine.getMatchingOddEvenPair()).toBe(-1);
});

it('compares displayed last digits using market precision rather than full prices or parity alone', () => {
    const ticks = [{ epoch: 1, quote: 10.12 }, { epoch: 2, quote: 20.12 }];
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10'; engine.options = { contractTypes: ['DIGITEVEN', 'DIGITODD'] };
    engine.$scope = { ticksService: { getCachedTicks: () => ticks } };
    api_base.pip_sizes = { JD10: 2 }; api_base.api = { connection: { readyState: 1 } };
    expect(engine.getMatchingOddEvenPair()).toBe(0);
    ticks[1].quote = 20.14;
    expect(engine.getMatchingOddEvenPair()).toBe(-1);
    ticks[0].quote = 10.1; ticks[1].quote = 20.2;
    api_base.pip_sizes.JD10 = 3;
    expect(engine.getMatchingOddEvenPair()).toBe(0);
    api_base.pip_sizes.JD10 = 1;
    expect(engine.getMatchingOddEvenPair()).toBe(-1);
    ticks[0].quote = 11; ticks[1].quote = 21;
    api_base.pip_sizes.JD10 = 0;
    expect(engine.getMatchingOddEvenPair()).toBe(1);
});

it('waits for two ticks from the new connection after a reconnect', () => {
    const ticks = [{ epoch: 1, quote: 1.01 }, { epoch: 2, quote: 1.02 }];
    const Engine = Ticks(class {}), engine = new Engine();
    engine.symbol = 'JD10'; engine.options = { contractTypes: ['DIGITEVEN', 'DIGITODD'] };
    engine.$scope = { ticksService: { getCachedTicks: () => ticks } };
    api_base.pip_sizes = { JD10: 2 }; api_base.api = { connection: { readyState: 1 } };
    expect(engine.matchesOddEvenTransition(0)).toBe(true);
    api_base.api.connection = { readyState: 1 };
    ticks[0] = { epoch: 2, quote: 1.01 }; ticks[1] = { epoch: 10, quote: 1.02 };
    expect(engine.matchesOddEvenTransition(0)).toBe(false);
    expect(engine.matchesOddEvenTransition(0)).toBe(false);
    ticks[0] = { epoch: 10, quote: 1.01 }; ticks[1] = { epoch: 11, quote: 1.02 };
    expect(engine.matchesOddEvenTransition(0)).toBe(true);
    api_base.api.connection.readyState = 3;
    expect(engine.matchesOddEvenTransition(0)).toBe(false);
    api_base.api.connection.readyState = 1;
    expect(engine.matchesOddEvenTransition(0)).toBe(false);
    ticks[0] = { epoch: 11, quote: 1.01 }; ticks[1] = { epoch: 12, quote: 1.02 };
    expect(engine.matchesOddEvenTransition(0)).toBe(true);
});

it('reuses digits for unchanged ticks but responds to quote, epoch and precision changes', () => {
    const quotes = [{ epoch: 1, quote: 100.12 }, { epoch: 2, quote: 100.34 }];
    const Engine = Ticks(class {});
    const engine = new Engine();
    engine.symbol = 'R_50';
    engine.$scope = { ticksService: { getCachedTicks: () => quotes } };
    api_base.pip_sizes = { R_50: 2 };
    const format = jest.spyOn(Number.prototype, 'toFixed');
    try {
        expect(engine.getCachedDigitTicks()).toEqual([{ epoch: 1, digit: 2 }, { epoch: 2, digit: 4 }]);
        expect(format).toHaveBeenCalledTimes(2);
        expect(engine.getLastDigitsFromList(quotes)).toEqual([2, 4]);
        expect(engine.getCachedDigitTicks()).toEqual([{ epoch: 1, digit: 2 }, { epoch: 2, digit: 4 }]);
        expect(format).toHaveBeenCalledTimes(2);
        quotes[0].quote = 100.56;
        quotes[0].epoch = 3;
        expect(engine.getCachedDigitTicks()).toEqual([{ epoch: 3, digit: 6 }, { epoch: 2, digit: 4 }]);
        expect(format).toHaveBeenCalledTimes(3);
        api_base.pip_sizes.R_50 = 1;
        expect(engine.getLastDigitsFromList(quotes)).toEqual([6, 3]);
        expect(format).toHaveBeenCalledTimes(5);
    } finally { format.mockRestore(); }
});

it('preserves digit extraction for non-object and invalid quotes', () => {
    const Engine = Ticks(class {});
    const engine = new Engine();
    engine.symbol = 'R_50';
    engine.$scope = { ticksService: {} };
    api_base.pip_sizes = { R_50: 2 };
    expect(engine.getLastDigitsFromList([1.23, '4.56', { quote: 'invalid' }, undefined]))
        .toEqual([3, 6, NaN, NaN]);
});

it('formats only the requested market tail, reusing unchanged ticks and respecting precision changes', async () => {
    const quotes = Array.from({ length: 100 }, (_, index) => ({ quote: 100 + index / 100 }));
    const Engine = Ticks(class {});
    const engine = new Engine();
    engine.$scope = { ticksService: { pipSizes: { R_25: 2 }, getCachedTicks: () => quotes } };
    const format = jest.spyOn(Number.prototype, 'toFixed');
    try {
        expect(engine.getCachedDigitsForSymbol('R_25', 3)).toEqual([7, 8, 9]);
        expect(format).toHaveBeenCalledTimes(3);
        expect(await engine.getDigitsForSymbol('R_25', 3)).toEqual([7, 8, 9]);
        expect(await engine.ensureDigitsForSymbol('R_25', 3)).toEqual([7, 8, 9]);
        expect(format).toHaveBeenCalledTimes(3);
        quotes[99].quote = 100.31;
        expect(engine.getCachedDigitsForSymbol('R_25', 3)).toEqual([7, 8, 1]);
        expect(format).toHaveBeenCalledTimes(4);
        engine.$scope.ticksService.pipSizes.R_25 = 1;
        expect(engine.getCachedDigitsForSymbol('R_25', 3)).toEqual([0, 0, 3]);
        expect(format).toHaveBeenCalledTimes(7);
    } finally { format.mockRestore(); }
});

it('preserves unknown-precision and short-history behavior for market scans', async () => {
    const ticks = [{ quote: 1.21 }, { quote: 1.32 }, { quote: 1.43 }];
    const Engine = Ticks(class {});
    const engine = new Engine();
    const requestFreshTicks = jest.fn().mockResolvedValue(ticks);
    const requestHistoryFill = jest.fn().mockResolvedValue(ticks);
    engine.$scope = { ticksService: { pipSizes: {}, getCachedTicks: () => ticks, requestFreshTicks, requestHistoryFill } };
    expect(engine.getCachedDigitsForSymbol('OTHER', 2)).toEqual([2, 3]);
    expect(await engine.getDigitsForSymbol('OTHER', 5)).toEqual([1, 2, 3]);
    expect(await engine.ensureDigitsForSymbol('OTHER', 5)).toEqual([1, 2, 3]);
    expect(requestFreshTicks).toHaveBeenCalledWith('OTHER', 5, 5000);
    expect(requestHistoryFill).toHaveBeenCalledWith('OTHER', 5);
});

it('caches unformatted market digits while preserving quote and precision changes', () => {
    const ticks = [{ quote: 1.23 }, { quote: '5.67' }];
    const Engine = Ticks(class {});
    const engine = new Engine();
    engine.$scope = { ticksService: { pipSizes: {} } };
    const extract = jest.spyOn(tickHelpers, 'getLastDigit');
    try {
        expect(engine.getLastDigitsFromListForSymbol(ticks, 'R_25')).toEqual([3, 7]);
        expect(engine.getLastDigitsFromListForSymbol(ticks, 'R_25')).toEqual([3, 7]);
        expect(extract).toHaveBeenCalledTimes(2);
        ticks[0].quote = 1.26;
        expect(engine.getLastDigitsFromListForSymbol(ticks, 'R_25')).toEqual([6, 7]);
        expect(extract).toHaveBeenCalledTimes(3);
        ticks[1].quote = 'invalid';
        expect(engine.getLastDigitsFromListForSymbol(ticks, 'R_25')).toEqual([6, NaN]);
        ticks[1].quote = '5.67';
        engine.$scope.ticksService.pipSizes.R_25 = 3;
        expect(engine.getLastDigitsFromListForSymbol(ticks, 'R_25')).toEqual([0, 0]);
        expect(extract).toHaveBeenCalledTimes(5);
        delete engine.$scope.ticksService.pipSizes.R_25;
        expect(engine.getLastDigitsFromListForSymbol(ticks, 'R_25')).toEqual([6, 7]);
        expect(extract).toHaveBeenCalledTimes(5);
    } finally { extract.mockRestore(); }
});
