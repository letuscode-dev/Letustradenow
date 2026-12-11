import { DIGIT_FREQUENCY_RISE_OVER_XML } from '../../../../../pages/free-bots/bots/digit-frequency-rise-over';
import { migrateDigitFrequencyRiseOverSettings } from '../digit-frequency-rise-over-migration';

const parse = xml => new DOMParser().parseFromString(xml, 'text/xml').documentElement;

it('adds a 63% Run once setting to older bots without interpreting the old multiplier as a payout', () => {
    const xml = parse(`<xml xmlns="https://developers.google.com/blockly/xml">
        <variables><variable id="old">Martingale</variable></variables>
        <block type="trade_definition"><statement name="INITIALIZATION"><block type="variables_set"><field name="VAR" id="old">Martingale</field><value name="VALUE"><block type="math_number"><field name="NUM">2</field></block></value></block></statement></block>
        <block type="before_purchase"><statement name="BEFOREPURCHASE_STACK"><block type="digit_frequency_rise_over_run"><value name="MARTINGALE"><block type="variables_get"><field name="VAR" id="old">Martingale</field></block></value></block></statement></block>
    </xml>`);
    migrateDigitFrequencyRiseOverSettings(xml);
    const runner = xml.querySelector('block[type="digit_frequency_rise_over_run"]');
    expect(runner.querySelector('value[name="MARTINGALE"]')).toBeNull();
    const id = runner.querySelector('value[name="PAYOUT_PERCENT"] field').getAttribute('id');
    const setter = xml.querySelector(`statement[name="INITIALIZATION"] field[id="${id}"]`).parentElement;
    expect(setter.querySelector('value[name="VALUE"] field[name="NUM"]').textContent).toBe('63');
    expect(xml.querySelector('field[id="old"]')?.textContent).toBe('Martingale');
    const once = new XMLSerializer().serializeToString(xml);
    migrateDigitFrequencyRiseOverSettings(xml);
    expect(new XMLSerializer().serializeToString(xml)).toBe(once);
});

it('preserves payout settings in an already updated bot', () => {
    const xml = parse(DIGIT_FREQUENCY_RISE_OVER_XML);
    const setting = xml.querySelector('statement[name="INITIALIZATION"] field[id="frequency_rise_over_payout"]').parentElement;
    setting.querySelector('value[name="VALUE"] field[name="NUM"]').textContent = '75';
    const before = new XMLSerializer().serializeToString(xml);
    migrateDigitFrequencyRiseOverSettings(xml);
    expect(new XMLSerializer().serializeToString(xml)).toBe(before);
});

it('removes the unused multiplier setting from the original bot workspace', () => {
    const legacy = DIGIT_FREQUENCY_RISE_OVER_XML
        .replace(/frequency_rise_over_payout/g, 'frequency_rise_over_martingale')
        .replace(/Over 3 recovery net payout \(%\)/g, 'Martingale multiplier (1 disables)')
        .replace('name="PAYOUT_PERCENT"', 'name="MARTINGALE"');
    const xml = parse(legacy);
    migrateDigitFrequencyRiseOverSettings(xml);
    expect(xml.querySelector('variable[id="frequency_rise_over_martingale"]')).toBeNull();
    expect(xml.querySelector('statement[name="INITIALIZATION"] field[id="frequency_rise_over_martingale"]')).toBeNull();
    expect(xml.querySelector('statement[name="INITIALIZATION"] field[id="frequency_rise_over_payout"]')
        .parentElement.querySelector('value[name="VALUE"] field').textContent).toBe('63');
    expect(xml.querySelector('statement[name="INITIALIZATION"] field[id="frequency_rise_over_stake"]')).not.toBeNull();
});
