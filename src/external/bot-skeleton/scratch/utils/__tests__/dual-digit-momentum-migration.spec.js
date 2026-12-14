import { DUAL_DIGIT_MOMENTUM_XML } from '../../../../../pages/free-bots/bots/dual-digit-momentum';
import { migrateDualDigitMomentumSettings } from '../dual-digit-momentum-migration';

const parse = text => new DOMParser().parseFromString(text, 'text/xml').documentElement;
const fromText = text => parse(`<xml xmlns="https://developers.google.com/blockly/xml">${text}</xml>`).firstElementChild;

const oldWorkspace = () => {
    const xml = parse(DUAL_DIGIT_MOMENTUM_XML), variables = xml.querySelector('variables');
    variables.appendChild(fromText('<variable id="dual_momentum_short">Short-term ticks</variable>'));
    variables.appendChild(fromText('<variable id="dual_momentum_min">Minimum momentum (percentage points)</variable>'));
    xml.querySelector('variable[id="dual_momentum_long"]').textContent = 'Long-term ticks';
    xml.querySelectorAll('field[id="dual_momentum_long"]').forEach(field => { field.textContent = 'Long-term ticks'; });
    xml.querySelector('statement[name="INITIALIZATION"] field[id="dual_momentum_long"]').parentElement.querySelector('field[name="NUM"]').textContent = '250';
    xml.querySelector('block[type="dual_digit_momentum_direction"] field[name="DIRECTION"]').textContent = 'UNDER';
    const initial = xml.querySelector('statement[name="INITIALIZATION"]'), original = initial.firstElementChild;
    const old = fromText('<block type="variables_set"><field name="VAR" id="dual_momentum_short">Short-term ticks</field><value name="VALUE"><block type="math_number"><field name="NUM">20</field></block></value><next><block type="variables_set"><field name="VAR" id="dual_momentum_min">Minimum momentum (percentage points)</field><value name="VALUE"><block type="math_number"><field name="NUM">5</field></block></value><next /></block></next></block>');
    old.querySelectorAll('next')[1].appendChild(original);
    initial.appendChild(old);
    const runner = xml.querySelector('block[type="dual_digit_momentum_run"]');
    runner.appendChild(fromText('<value name="SHORT"><block type="variables_get"><field name="VAR" id="dual_momentum_short">Short-term ticks</field></block></value>'));
    runner.appendChild(fromText('<value name="MINIMUM"><block type="variables_get"><field name="VAR" id="dual_momentum_min">Minimum momentum (percentage points)</field></block></value>'));
    return xml;
};

it('migrates the former long window and removes obsolete default settings while preserving other controls', () => {
    const xml = oldWorkspace();
    migrateDualDigitMomentumSettings(xml);
    const runner = xml.querySelector('block[type="dual_digit_momentum_run"]');
    expect(runner.querySelector('value[name="SHORT"]')).toBeNull();
    expect(runner.querySelector('value[name="MINIMUM"]')).toBeNull();
    expect(xml.querySelector('variable[id="dual_momentum_short"]')).toBeNull();
    expect(xml.querySelector('variable[id="dual_momentum_min"]')).toBeNull();
    expect(xml.querySelector('variable[id="dual_momentum_long"]').textContent).toBe('Historical window size');
    expect(xml.querySelector('statement[name="INITIALIZATION"] field[id="dual_momentum_long"]').parentElement.querySelector('field[name="NUM"]').textContent).toBe('250');
    expect(xml.querySelector('block[type="dual_digit_momentum_direction"] field[name="DIRECTION"]').textContent).toBe('UNDER');
    expect(runner.querySelector('value[name="STOP_LOSS"]')).not.toBeNull();
    expect(runner.querySelector('value[name="DIRECTION"]')).not.toBeNull();
    const once = new XMLSerializer().serializeToString(xml);
    migrateDualDigitMomentumSettings(xml);
    expect(new XMLSerializer().serializeToString(xml)).toBe(once);
});

it('keeps a former setting if another part of the bot still references it', () => {
    const xml = oldWorkspace();
    xml.appendChild(fromText('<block type="variables_get"><field name="VAR" id="dual_momentum_short">Short-term ticks</field></block>'));
    migrateDualDigitMomentumSettings(xml);
    expect(xml.querySelector('variable[id="dual_momentum_short"]')).not.toBeNull();
    expect(xml.querySelector('statement[name="INITIALIZATION"] field[id="dual_momentum_short"]')).not.toBeNull();
    expect(xml.querySelector('block[type="dual_digit_momentum_run"] value[name="SHORT"]')).toBeNull();
});

it('does not remove unrelated variables when the runner was not connected to them', () => {
    const xml = oldWorkspace();
    const oldShort = xml.querySelector('block[type="dual_digit_momentum_run"] value[name="SHORT"]');
    oldShort.parentNode.removeChild(oldShort);
    migrateDualDigitMomentumSettings(xml);
    expect(xml.querySelector('variable[id="dual_momentum_short"]')).not.toBeNull();
    expect(xml.querySelector('statement[name="INITIALIZATION"] field[id="dual_momentum_short"]')).not.toBeNull();
});
