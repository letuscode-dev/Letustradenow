import { blockHelpers } from './blocks';

// Defaults and market order are taken from the supplied Even Odd Mutiple 2026 XML.
const VARIABLES: [string, string][] = [
    ['eo_stake', 'Initial Stake'], ['eo_multiplier', 'Martingale Multiplier'],
    ['eo_tp', 'Take Profit'], ['eo_sl', 'Stop Loss'], ['eo_lookback', 'Lookback Ticks'],
    ['eo_threshold', 'Threshold Percentage'], ['eo_steps', 'Maximum Martingale Steps'],
    ['eo_same', 'Maximum Same Combination Losses'], ['eo_scan', 'Starting Market Count'],
];
const { v, num, set, chain } = blockHelpers(VARIABLES, 'unused');
const INIT = chain([
    n => set('eo_stake', num(2), n), n => set('eo_multiplier', num(2), n),
    n => set('eo_tp', num(100), n), n => set('eo_sl', num(500), n),
    n => set('eo_lookback', num(20), n), n => set('eo_threshold', num(70), n),
    n => set('eo_steps', num(8), n), n => set('eo_same', num(2), n), () => set('eo_scan', num(1)),
]);

export const EVEN_ODD_MULTIPLE_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${VARIABLES.map(([id, label]) => `<variable id="${id}">${label}</variable>`).join('')}</variables>
  <block type="trade_definition" id="eo_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ100V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">evenodd</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">both</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${INIT}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="false"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${num(1)}</value><value name="AMOUNT">${v('eo_stake')}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="eo_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="even_odd_multiple_run">
    <value name="STAKE">${v('eo_stake')}</value><value name="MULTIPLIER">${v('eo_multiplier')}</value>
    <value name="TP">${v('eo_tp')}</value><value name="SL">${v('eo_sl')}</value>
    <value name="LOOKBACK">${v('eo_lookback')}</value><value name="THRESHOLD">${v('eo_threshold')}</value>
    <value name="STEPS">${v('eo_steps')}</value><value name="SAME">${v('eo_same')}</value><value name="SCAN">${v('eo_scan')}</value>
  </block></statement></block>
  <block type="after_purchase" id="eo_after" x="900" y="60"></block>
</xml>`;
