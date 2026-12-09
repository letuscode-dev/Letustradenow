import { api_base } from '../../../api/api-base';
import Ticks from '../Ticks';

jest.mock('../../../api/api-base', () => ({ api_base: {} }));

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
