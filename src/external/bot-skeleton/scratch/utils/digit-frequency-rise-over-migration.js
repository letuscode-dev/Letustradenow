const child = (parent, tag, name) => Array.from(parent?.children || []).find(element =>
    element.tagName.toLowerCase() === tag && (name === undefined || element.getAttribute('name') === name));

/** Give saved multiplier-based versions their own payout setting without reinterpreting the old multiplier. */
export const migrateDigitFrequencyRiseOverSettings = xml => {
    const runners = Array.from(xml.querySelectorAll('block[type="digit_frequency_rise_over_run"]'));
    const trades = Array.from(xml.querySelectorAll('block[type="trade_definition"]'));
    if (runners.length !== 1 || trades.length !== 1) return xml;
    const runner = runners[0];
    const previousMultiplier = child(runner, 'value', 'MARTINGALE');
    const previousId = previousMultiplier?.querySelector('block[type="variables_get"] > field[name="VAR"]')?.getAttribute('id');
    if (previousMultiplier) runner.removeChild(previousMultiplier);
    if (previousId === 'frequency_rise_over_martingale') {
        const references = Array.from(xml.querySelectorAll('field')).filter(field => field.getAttribute('id') === previousId);
        const setter = references[0]?.parentElement;
        const initial = child(trades[0], 'statement', 'INITIALIZATION');
        const valueBlock = child(child(setter, 'value', 'VALUE'), 'block');
        if (references.length === 1 && setter?.getAttribute('type') === 'variables_set' && initial?.contains(setter) &&
            valueBlock?.getAttribute('type') === 'math_number') {
            const nextBlock = child(child(setter, 'next'), 'block');
            if (nextBlock) setter.parentNode.replaceChild(nextBlock, setter);
            else setter.remove();
            const variables = child(xml, 'variables');
            const variable = Array.from(variables?.children || []).find(item => item.getAttribute('id') === previousId);
            if (variable) variables.removeChild(variable);
        }
    }
    if (child(runner, 'value', 'PAYOUT_PERCENT')) return xml;
    const doc = xml.ownerDocument;
    const make = (tag, attributes = {}, text) => {
        const element = doc.createElementNS(xml.namespaceURI || null, tag);
        Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
        if (text !== undefined) element.textContent = text;
        return element;
    };
    let variables = child(xml, 'variables');
    if (!variables) { variables = make('variables'); xml.insertBefore(variables, xml.firstChild); }
    const ids = new Set(Array.from(variables.children, item => item.getAttribute('id')));
    const names = new Set(Array.from(variables.children, item => (item.textContent || '').toLowerCase()));
    let id = 'frequency_rise_over_payout', name = 'Over 3 recovery net payout (%)', suffix = 1;
    while (ids.has(id) || names.has(name.toLowerCase())) {
        suffix += 1;
        id = `frequency_rise_over_payout_${suffix}`;
        name = `Over 3 recovery net payout (%) ${suffix}`;
    }
    variables.appendChild(make('variable', { id }, name));
    let initial = child(trades[0], 'statement', 'INITIALIZATION');
    if (!initial) {
        initial = make('statement', { name: 'INITIALIZATION' });
        trades[0].insertBefore(initial, child(trades[0], 'statement', 'SUBMARKET') || null);
    }
    const setter = make('block', { type: 'variables_set' });
    setter.appendChild(make('field', { name: 'VAR', id }, name));
    const setValue = make('value', { name: 'VALUE' });
    const number = make('block', { type: 'math_number' });
    number.appendChild(make('field', { name: 'NUM' }, '63'));
    setValue.appendChild(number);
    setter.appendChild(setValue);
    const original = child(initial, 'block');
    if (original) { const next = make('next'); next.appendChild(original); setter.appendChild(next); }
    initial.appendChild(setter);
    const input = make('value', { name: 'PAYOUT_PERCENT' });
    const getter = make('block', { type: 'variables_get' });
    getter.appendChild(make('field', { name: 'VAR', id }, name));
    input.appendChild(getter);
    runner.appendChild(input);
    return xml;
};
