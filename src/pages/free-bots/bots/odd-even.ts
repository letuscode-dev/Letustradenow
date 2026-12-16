import originalXml from './odd-even-original.xml';

// Keep the supplied trade setup and recovery rules. The entry block checks the
// previous and current market digits together, using confirmed price precision.
const parityCondition = (property: 'EVEN' | 'ODD') => `<block type="odd_even_transition">
    <field name="PARITY">${property}</field>
  </block>`;
const modeCondition = (mode: number) => `<block type="logic_compare"><field name="OP">EQ</field>
    <value name="A"><block type="odd_even_selected_mode"><value name="MODE"><block type="variables_get"><field name="VAR" id="iqHy*;q,LSi-}EyE=[[2">Even_Or_Odd??_For_Even(0)_For_Odd(1)</field></block></value></block></value>
    <value name="B"><block type="math_number"><field name="NUM">${mode}</field></block></value>
  </block>`;
const purchaseIfParity = (property: 'EVEN' | 'ODD') => `<block type="controls_if">
    <value name="IF0">${parityCondition(property)}</value>
    <statement name="DO0"><block type="odd_even_single_purchase"><field name="PURCHASE_LIST">DIGIT${property}</field></block></statement>
  </block>`;

const optimizedPurchaseStack = `<block type="before_purchase" id="odd_even_before" collapsed="true" deletable="false" x="0" y="1033">
  <statement name="BEFOREPURCHASE_STACK"><block type="controls_if"><mutation elseif="1"></mutation>
    <value name="IF0">${modeCondition(0)}</value><statement name="DO0">${purchaseIfParity('EVEN')}</statement>
    <value name="IF1">${modeCondition(1)}</value><statement name="DO1">${purchaseIfParity('ODD')}</statement>
  </block></statement></block>`;

export const optimizeOddEvenXml = (xml: string) => {
    const start = xml.indexOf('<block type="before_purchase"');
    const end = xml.lastIndexOf('</xml>');
    if (start < 0 || end < start) throw new Error('The Odd Even bot purchase stack is missing.');
    const prefix = xml.slice(0, start);
    const previousStake = /<block type="variables_get" id="tA7bVw0\]S%06tK09!8HX">\s*<field name="VAR" id="ePb\/J%t:DM!gYq:I\/n\^:">Initial_stake<\/field>\s*<\/block>/;
    if (!previousStake.test(prefix)) throw new Error('The Odd Even bot loss accounting block is missing.');
    const correctedPrefix = prefix.replace(previousStake, '<block type="read_details"><field name="DETAIL_INDEX">2</field></block>');
    return `${correctedPrefix}${optimizedPurchaseStack}\n${xml.slice(end)}`;
};

export const ODD_EVEN_XML = optimizeOddEvenXml(originalXml);
