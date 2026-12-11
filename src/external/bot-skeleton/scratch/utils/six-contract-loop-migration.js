const child = (parent, tag, name) => Array.from(parent?.children || []).find(element =>
    element.tagName.toLowerCase() === tag && (name === undefined || element.getAttribute('name') === name));

/** Move a saved runner's parity choice into Run once, preserving the previous selection. */
export const migrateSixContractLoopSettings = xml => {
    const runners = Array.from(xml.querySelectorAll('block[type="six_contract_loop_run"]'));
    const trades = Array.from(xml.querySelectorAll('block[type="trade_definition"]'));
    if (runners.length !== 1 || trades.length !== 1) return xml;
    const runner = runners[0];
    let initial = child(trades[0], 'statement', 'INITIALIZATION');
    const existingChoice = child(runner, 'value', 'RECOVERY_CHOICE');
    if (existingChoice && (child(existingChoice, 'block') || child(existingChoice, 'shadow'))) return xml;

    const doc = xml.ownerDocument;
    const make = (tag, attributes = {}, text) => {
        const element = doc.createElementNS(xml.namespaceURI || null, tag);
        Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
        if (text !== undefined) element.textContent = text;
        return element;
    };
    if (!initial) {
        initial = make('statement', { name: 'INITIALIZATION' });
        trades[0].insertBefore(initial, child(trades[0], 'statement', 'SUBMARKET') || null);
    }
    let variables = child(xml, 'variables');
    if (!variables) {
        variables = make('variables');
        xml.insertBefore(variables, xml.firstChild);
    }
    const existing = Array.from(variables.children);
    const ids = new Set(existing.map(variable => variable.getAttribute('id')));
    const names = new Set(existing.map(variable => (variable.textContent || '').toLowerCase()));
    let suffix = 1;
    let id = 'six_loop_recovery';
    let name = 'Recovery contract (Even/Odd)';
    while (ids.has(id) || names.has(name.toLowerCase())) {
        suffix += 1;
        id = `six_loop_recovery_${suffix}`;
        name = `Recovery contract (Even/Odd) ${suffix}`;
    }
    variables.appendChild(make('variable', { id }, name));

    const savedParity = child(runner, 'field', 'RECOVERY_PARITY')?.textContent;
    const setter = make('block', { type: 'variables_set' });
    setter.appendChild(make('field', { name: 'VAR', id }, name));
    const value = make('value', { name: 'VALUE' });
    const dropdown = make('block', { type: 'six_contract_loop_recovery_parity' });
    dropdown.appendChild(make('field', { name: 'PARITY' }, savedParity === 'ODD' ? 'ODD' : 'EVEN'));
    value.appendChild(dropdown);
    setter.appendChild(value);
    const original = child(initial, 'block');
    if (original) {
        const next = make('next');
        next.appendChild(original);
        setter.appendChild(next);
    }
    initial.appendChild(setter);

    const choice = existingChoice || make('value', { name: 'RECOVERY_CHOICE' });
    const getter = make('block', { type: 'variables_get' });
    getter.appendChild(make('field', { name: 'VAR', id }, name));
    choice.appendChild(getter);
    if (!existingChoice) runner.appendChild(choice);
    return xml;
};
