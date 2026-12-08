import { VIRTUAL_LOSS_OVER_XML } from '../bots/virtual-loss-over';
import { FREE_BOTS } from '../catalog';

it('provides an Over 2 tracker with configurable defaults and session limits', () => {
    const doc = new DOMParser().parseFromString(VIRTUAL_LOSS_OVER_XML, 'text/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const runner = doc.querySelector('block[type="virtual_loss_over_run"]');
    for (const [name, value] of [['STAKE_MODE', '1'], ['ENABLE_OVER2', '1'], ['MODE', 'LIVE'], ['AUTO_RECONNECT', '1']]) {
        expect(runner?.querySelector(`field[name="${name}"]`)?.textContent).toBe(value);
    }
    for (const [id, expected] of [['vlo_shared_stake', '1'], ['vlo_stake_2', '1'], ['vlo_threshold_2', '4'],
        ['vlo_virtual_duration', '1'], ['vlo_actual_duration', '1'], ['vlo_max_contracts', '1'],
        ['vlo_take_profit', '0'], ['vlo_stop_loss', '0'], ['vlo_max_losses', '0'], ['vlo_max_trades', '0']]) {
        const field = doc.querySelector(`block[type="variables_set"] > field[id="${id}"]`);
        expect(field?.parentElement?.querySelector('value[name="VALUE"] field[name="NUM"]')?.textContent).toBe(expected);
    }
    expect(runner?.querySelector('value[name="THRESHOLD_2_VALUE"] field')?.getAttribute('id')).toBe('vlo_threshold_2');
    expect(doc.querySelector('block[type="trade_definition_tradeoptions"] value[name="DURATION"] field')?.getAttribute('id')).toBe('vlo_actual_duration');
    expect(doc.querySelector('block[type="trade_definition_tradeoptions"] value[name="PREDICTION"] field')?.textContent).toBe('2');
    expect(runner?.querySelector('field[name="ENABLE_OVER1"]')).toBeNull();
    expect(FREE_BOTS.find(bot => bot.id === 'virtual-loss-over')?.xml).toBe(VIRTUAL_LOSS_OVER_XML);
});
