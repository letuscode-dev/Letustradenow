import { blockHelpers } from './blocks';

const variables: [string, string][] = [
    ['dual_momentum_stake', 'Initial stake'], ['dual_momentum_long', 'Long-term ticks'], ['dual_momentum_short', 'Short-term ticks'],
    ['dual_momentum_min', 'Minimum momentum (percentage points)'], ['dual_momentum_duration', 'Duration in ticks'],
    ['dual_momentum_profit', 'Take profit (0 disables)'], ['dual_momentum_loss', 'Stop loss (0 disables)'],
    ['dual_momentum_multiplier', 'Martingale multiplier'], ['dual_momentum_enabled', 'Enable martingale'],
    ['dual_momentum_direction', 'Trade direction'],
];
const { v, num, set, chain } = blockHelpers(variables, 'unused');
export const DUAL_DIGIT_MOMENTUM_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${variables.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="dual_momentum_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">overunder</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">both</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('dual_momentum_stake', num(1), n), n => set('dual_momentum_long', num(100), n), n => set('dual_momentum_short', num(20), n),
        n => set('dual_momentum_min', num(0), n), n => set('dual_momentum_duration', num(1), n),
        n => set('dual_momentum_profit', num(0), n), n => set('dual_momentum_loss', num(0), n),
        n => set('dual_momentum_multiplier', num(2), n), n => set('dual_momentum_enabled', '<block type="logic_boolean"><field name="BOOL">TRUE</field></block>', n),
        n => set('dual_momentum_direction', '<block type="dual_digit_momentum_direction"><field name="DIRECTION">BOTH</field></block>', n),
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('dual_momentum_duration')}</value><value name="AMOUNT">${v('dual_momentum_stake')}</value>
      <value name="PREDICTION">${num(2)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="dual_momentum_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="dual_digit_momentum_run">
    <value name="STAKE">${v('dual_momentum_stake')}</value><value name="LONG">${v('dual_momentum_long')}</value><value name="SHORT">${v('dual_momentum_short')}</value>
    <value name="MINIMUM">${v('dual_momentum_min')}</value><value name="TAKE_PROFIT">${v('dual_momentum_profit')}</value><value name="STOP_LOSS">${v('dual_momentum_loss')}</value>
    <value name="MARTINGALE">${v('dual_momentum_multiplier')}</value><value name="MARTINGALE_ENABLED">${v('dual_momentum_enabled')}</value>
    <value name="DIRECTION">${v('dual_momentum_direction')}</value>
  </block></statement></block><block type="after_purchase" id="dual_momentum_after" x="900" y="60"></block>
</xml>`;
