import { ODD_EVEN_TEMPLATE_XML } from './odd-even';

// Reuse the supplied bot's trade setup and recovery rules, but compute the
// matching pair once per signal and select the corresponding contract.
const signalVariable = 'Matching_pair_signal';
const variableId = 'iqHy*;q,LSi-}EyE=[[2';
const signalField = `<field name="VAR" id="${variableId}">${signalVariable}</field>`;
const condition = (parity: number) => `<block type="logic_compare"><field name="OP">EQ</field>
    <value name="A"><block type="variables_get">${signalField}</block></value>
    <value name="B"><block type="math_number"><field name="NUM">${parity}</field></block></value>
  </block>`;
const stack = `<block type="before_purchase" id="matching_pair_before" collapsed="true" deletable="false" x="0" y="1033">
  <statement name="BEFOREPURCHASE_STACK"><block type="variables_set">${signalField}
    <value name="VALUE"><block type="odd_even_matching_pair"></block></value>
    <next><block type="controls_if"><mutation elseif="1"></mutation>
      <value name="IF0">${condition(0)}</value>
      <statement name="DO0"><block type="odd_even_single_purchase"><field name="PURCHASE_LIST">DIGITEVEN</field></block></statement>
      <value name="IF1">${condition(1)}</value>
      <statement name="DO1"><block type="odd_even_single_purchase"><field name="PURCHASE_LIST">DIGITODD</field></block></statement>
    </block></next>
  </block></statement></block>`;

export const createMatchingOddEvenXml = (xml: string) => {
    const start = xml.indexOf('<block type="before_purchase"');
    const end = xml.lastIndexOf('</xml>');
    if (start < 0 || end < start) throw new Error('The Odd Even bot purchase stack is missing.');
    const oldVariable = 'Even_Or_Odd??_For_Even(0)_For_Odd(1)';
    const oldInitialization = /<next>\s*<block type="variables_set" id="xZ-iiWNwmtD\[BLAGOBV,">[\s\S]*?<\/value>\s*<\/block>\s*<\/next>/;
    const prefix = xml.slice(0, start);
    if (!prefix.includes(oldVariable) || !oldInitialization.test(prefix)) throw new Error('The Odd Even mode initialization is missing.');
    const catchTick = '<next><block type="set_catch_every_tick"><value name="ENABLED"><block type="math_number"><field name="NUM">1</field></block></value></block></next>';
    return `${prefix.replace(oldInitialization, catchTick).replace(oldVariable, signalVariable)}${stack}\n${xml.slice(end)}`;
};

export const MATCHING_ODD_EVEN_XML = createMatchingOddEvenXml(ODD_EVEN_TEMPLATE_XML);
