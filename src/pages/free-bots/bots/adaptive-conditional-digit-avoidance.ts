import { blockHelpers } from './blocks';

const variables: [string, string][] = [
    ['avoidance_stake', 'Initial stake'], ['avoidance_history', 'Historical window size'],
    ['avoidance_probability', 'Minimum conditional probability (%)'], ['avoidance_observations', 'Minimum observations per anchor'],
    ['avoidance_margin', 'Minimum margin above break-even (percentage points)'], ['avoidance_duration', 'Duration in ticks'],
    ['avoidance_profit', 'Take profit (0 disables)'], ['avoidance_loss', 'Stop loss (0 disables)'],
    ['avoidance_multiplier', 'Martingale multiplier'], ['avoidance_enabled', 'Enable martingale'],
];
const { v, num, set, chain } = blockHelpers(variables, 'unused');
export const ADAPTIVE_CONDITIONAL_DIGIT_AVOIDANCE_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${variables.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="avoidance_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">matchesdiffers</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITDIFF</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('avoidance_stake', num(1), n), n => set('avoidance_history', num(1000), n), n => set('avoidance_probability', num(95), n),
        n => set('avoidance_observations', num(100), n), n => set('avoidance_margin', num(2), n), n => set('avoidance_duration', num(1), n),
        n => set('avoidance_profit', num(0), n), n => set('avoidance_loss', num(0), n), n => set('avoidance_multiplier', num(2), n),
        n => set('avoidance_enabled', '<block type="logic_boolean"><field name="BOOL">TRUE</field></block>', n),
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('avoidance_duration')}</value><value name="AMOUNT">${v('avoidance_stake')}</value>
      <value name="PREDICTION">${num(0)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="avoidance_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="adaptive_conditional_digit_avoidance_run">
    <value name="STAKE">${v('avoidance_stake')}</value><value name="HISTORY">${v('avoidance_history')}</value>
    <value name="PROBABILITY">${v('avoidance_probability')}</value><value name="OBSERVATIONS">${v('avoidance_observations')}</value><value name="MARGIN">${v('avoidance_margin')}</value>
    <value name="TAKE_PROFIT">${v('avoidance_profit')}</value><value name="STOP_LOSS">${v('avoidance_loss')}</value>
    <value name="MARTINGALE">${v('avoidance_multiplier')}</value><value name="MARTINGALE_ENABLED">${v('avoidance_enabled')}</value>
  </block></statement></block><block type="after_purchase" id="avoidance_after" x="900" y="60"></block>
</xml>`;
