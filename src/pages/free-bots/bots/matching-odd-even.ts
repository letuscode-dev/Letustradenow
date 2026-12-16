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
    <value name="VALUE"><block type="matching_over_under_pair"></block></value>
    <next><block type="controls_if"><mutation elseif="1"></mutation>
      <value name="IF0">${condition(0)}</value>
      <statement name="DO0"><block type="matching_over_under_purchase"><field name="SIDE">OVER</field></block></statement>
      <value name="IF1">${condition(1)}</value>
      <statement name="DO1"><block type="matching_over_under_purchase"><field name="SIDE">UNDER</field></block></statement>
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
    const variable = (id: string, name: string) => `<block type="variables_get"><field name="VAR" id="${id}">${name}</field></block>`;
    const set = (id: string, name: string, value: string, next: string) => `<block type="variables_set"><field name="VAR" id="${id}">${name}</field><value name="VALUE">${value}</value><next>${next}</next></block>`;
    const number = (value: number) => `<block type="math_number"><field name="NUM">${value}</field></block>`;
    const setup = `<block type="set_catch_every_tick"><value name="ENABLED">${number(1)}</value><next><block type="matching_over_under_setup">
        <value name="STOP">${variable('matching_stop_loss', 'Stop loss (0 disables)')}</value>
        <value name="MARTINGALE">${variable('matching_martingale', 'Martingale enabled')}</value>
        <value name="MULTIPLIER">${variable('matching_multiplier', 'Martingale multiplier')}</value>
        <value name="BASE">${variable('}JBS(IGZVJxQ4aTX_jAu', 'Stake')}</value>
        <value name="MARKETS">${variable('matching_markets', 'Volatility markets (ALL, CURRENT or symbols)')}</value>
      </block></next></block>`;
    const catchTick = `<next>${set('matching_markets', 'Volatility markets (ALL, CURRENT or symbols)', '<block type="text"><field name="TEXT">ALL</field></block>', set('matching_stop_loss', 'Stop loss (0 disables)', number(0),
        set('matching_martingale', 'Martingale enabled', '<block type="logic_boolean"><field name="BOOL">FALSE</field></block>',
            set('matching_multiplier', 'Martingale multiplier', number(2), setup))))}</next>`;
    const oldTradeType = '<field name="TRADETYPE_LIST">evenodd</field>';
    const oldPrediction = 'has_prediction="false"';
    const durationUnit = '<field name="DURATIONTYPE_LIST">t</field>';
    if (!prefix.includes(oldTradeType) || !prefix.includes(oldPrediction) || !prefix.includes(durationUnit)) {
        throw new Error('The Odd Even trade parameters are missing.');
    }
    const tradeAgain = /<block type="trade_again"[^>]*><\/block>/;
    if (!tradeAgain.test(prefix)) throw new Error('The Odd Even trade-again block is missing.');
    const extraVariables = '<variable id="matching_markets">Volatility markets (ALL, CURRENT or symbols)</variable><variable id="matching_stop_loss">Stop loss (0 disables)</variable><variable id="matching_martingale">Martingale enabled</variable><variable id="matching_multiplier">Martingale multiplier</variable>';
    const updated = prefix.replace(oldInitialization, catchTick).replace(oldVariable, signalVariable)
        .replace('</variables>', `${extraVariables}</variables>`)
        .replace(tradeAgain, '<block type="matching_over_under_continue"></block>')
        .replace(oldTradeType, '<field name="TRADETYPE_LIST">overunder</field>')
        .replace(oldPrediction, 'has_prediction="true"')
        .replace(durationUnit, `${durationUnit}<value name="PREDICTION"><block type="math_number"><field name="NUM">2</field></block></value>`);
    return `${updated}${stack}\n${xml.slice(end)}`;
};

export const MATCHING_ODD_EVEN_XML = createMatchingOddEvenXml(ODD_EVEN_TEMPLATE_XML);
