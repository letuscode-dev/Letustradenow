const child = (parent, tag, name) => Array.from(parent?.children || []).find(element =>
    element.tagName.toLowerCase() === tag && (name === undefined || element.getAttribute('name') === name));

/** Retain the saved long window and remove obsolete settings only when they are not used elsewhere. */
export const migrateDualDigitMomentumSettings = xml => {
    const runners = Array.from(xml.querySelectorAll('block[type="dual_digit_momentum_run"]'));
    const trades = Array.from(xml.querySelectorAll('block[type="trade_definition"]'));
    if (runners.length !== 1 || trades.length !== 1) return xml;
    const runner = runners[0], initial = child(trades[0], 'statement', 'INITIALIZATION'), variables = child(xml, 'variables');
    for (const [input, id] of [['SHORT', 'dual_momentum_short'], ['MINIMUM', 'dual_momentum_min']]) {
        const oldValue = child(runner, 'value', input);
        const oldBlock = child(oldValue, 'block') || child(oldValue, 'shadow');
        const connectedId = oldBlock?.getAttribute('type') === 'variables_get' ? child(oldBlock, 'field', 'VAR')?.getAttribute('id') : null;
        if (oldValue) runner.removeChild(oldValue);
        if (connectedId !== id) continue;
        const references = Array.from(xml.querySelectorAll('field')).filter(field => field.getAttribute('id') === id);
        const setter = references[0]?.parentElement;
        const valueBlock = child(child(setter, 'value', 'VALUE'), 'block');
        if (references.length === 1 && setter?.getAttribute('type') === 'variables_set' && initial?.contains(setter) &&
            valueBlock?.getAttribute('type') === 'math_number') {
            const nextBlock = child(child(setter, 'next'), 'block');
            if (nextBlock) setter.parentNode.replaceChild(nextBlock, setter);
            else setter.remove();
            const variable = Array.from(variables?.children || []).find(item => item.getAttribute('id') === id);
            if (variable) variables.removeChild(variable);
        }
    }
    const variable = Array.from(variables?.children || []).find(item => item.getAttribute('id') === 'dual_momentum_long');
    const longBlock = child(child(runner, 'value', 'LONG'), 'block');
    const longId = longBlock?.getAttribute('type') === 'variables_get' ? child(longBlock, 'field', 'VAR')?.getAttribute('id') : null;
    const collision = Array.from(variables?.children || []).some(item => item !== variable && (item.textContent || '').toLowerCase() === 'historical window size');
    if (longId === 'dual_momentum_long' && variable?.textContent === 'Long-term ticks' && !collision) {
        variable.textContent = 'Historical window size';
        Array.from(xml.querySelectorAll('field')).filter(field => field.getAttribute('id') === 'dual_momentum_long')
            .forEach(field => { field.textContent = 'Historical window size'; });
    }
    return xml;
};
