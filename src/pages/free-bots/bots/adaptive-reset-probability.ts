import { blockHelpers } from './blocks';

const variables: [string, string][] = [
    ['adaptive_reset_stake', 'Initial stake'], ['adaptive_reset_history', 'Historical ticks'],
    ['adaptive_reset_pattern', 'Pattern movements'], ['adaptive_reset_probability', 'Minimum probability (%)'],
    ['adaptive_reset_observations', 'Minimum observations'], ['adaptive_reset_margin', 'Minimum margin above break-even (percentage points)'],
    ['adaptive_reset_duration', 'Contract duration'], ['adaptive_reset_profit', 'Take profit (0 disables)'],
    ['adaptive_reset_loss', 'Stop loss (0 disables)'], ['adaptive_reset_multiplier', 'Martingale multiplier'],
    ['adaptive_reset_enabled', 'Enable martingale'],
];
const { v, num, set, chain } = blockHelpers(variables, 'unused');
export const ADAPTIVE_RESET_PROBABILITY_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${variables.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="adaptive_reset_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">reset</field><field name="TRADETYPE_LIST">reset</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">both</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('adaptive_reset_stake', num(1), n), n => set('adaptive_reset_history', num(10000), n),
        n => set('adaptive_reset_pattern', num(5), n), n => set('adaptive_reset_probability', num(75), n),
        n => set('adaptive_reset_observations', num(100), n), n => set('adaptive_reset_margin', num(2), n),
        n => set('adaptive_reset_duration', num(2), n), n => set('adaptive_reset_profit', num(0), n),
        n => set('adaptive_reset_loss', num(0), n), n => set('adaptive_reset_multiplier', num(2), n),
        n => set('adaptive_reset_enabled', '<block type="logic_boolean"><field name="BOOL">TRUE</field></block>', n),
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="false"></mutation>
      <field name="DURATIONTYPE_LIST">m</field><value name="DURATION">${v('adaptive_reset_duration')}</value>
      <value name="AMOUNT">${v('adaptive_reset_stake')}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="adaptive_reset_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="adaptive_reset_probability_run">
    <value name="STAKE">${v('adaptive_reset_stake')}</value><value name="HISTORY">${v('adaptive_reset_history')}</value>
    <value name="PATTERN">${v('adaptive_reset_pattern')}</value><value name="PROBABILITY">${v('adaptive_reset_probability')}</value>
    <value name="OBSERVATIONS">${v('adaptive_reset_observations')}</value><value name="MARGIN">${v('adaptive_reset_margin')}</value>
    <value name="TAKE_PROFIT">${v('adaptive_reset_profit')}</value><value name="STOP_LOSS">${v('adaptive_reset_loss')}</value>
    <value name="MARTINGALE">${v('adaptive_reset_multiplier')}</value><value name="MARTINGALE_ENABLED">${v('adaptive_reset_enabled')}</value>
  </block></statement></block><block type="after_purchase" id="adaptive_reset_after" x="900" y="60"></block>
</xml>`;
