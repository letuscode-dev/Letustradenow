import { blockHelpers } from './blocks';

const variables: [string, string][] = [
    ['streak_hedge_stake', 'Total hedge stake'], ['streak_hedge_allocation', 'Primary hedge allocation (%)'],
    ['streak_hedge_length', 'Zone streak length'], ['streak_hedge_samples', 'Minimum virtual signals'],
    ['streak_hedge_profit', 'Take profit (0 disables)'], ['streak_hedge_loss', 'Stop loss (0 disables)'],
    ['streak_hedge_loss_limit', 'Consecutive loss limit (0 disables)'],
    ['streak_hedge_multiplier', 'Martingale multiplier'], ['streak_hedge_enabled', 'Enable martingale'],
];
const { v, num, set, chain } = blockHelpers(variables, 'unused');

export const ADAPTIVE_STREAK_HEDGE_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${variables.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="adaptive_streak_hedge_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">overunder</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">both</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('streak_hedge_stake', num(1), n), n => set('streak_hedge_allocation', num(70), n),
        n => set('streak_hedge_length', num(4), n), n => set('streak_hedge_samples', num(100), n),
        n => set('streak_hedge_profit', num(0), n), n => set('streak_hedge_loss', num(0), n),
        n => set('streak_hedge_loss_limit', num(0), n), n => set('streak_hedge_multiplier', num(2), n),
        n => set('streak_hedge_enabled', '<block type="logic_boolean"><field name="BOOL">FALSE</field></block>', n),
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${num(1)}</value><value name="AMOUNT">${v('streak_hedge_stake')}</value>
      <value name="PREDICTION">${num(4)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="adaptive_streak_hedge_before" deletable="false" x="0" y="800"><statement name="BEFOREPURCHASE_STACK"><block type="adaptive_streak_hedge_run">
    <value name="TOTAL_STAKE">${v('streak_hedge_stake')}</value><value name="ALLOCATION">${v('streak_hedge_allocation')}</value>
    <value name="STREAK_LENGTH">${v('streak_hedge_length')}</value><value name="MINIMUM_SIGNALS">${v('streak_hedge_samples')}</value>
    <value name="TAKE_PROFIT">${v('streak_hedge_profit')}</value><value name="STOP_LOSS">${v('streak_hedge_loss')}</value>
    <value name="CONSECUTIVE_LOSSES">${v('streak_hedge_loss_limit')}</value><value name="MARTINGALE">${v('streak_hedge_multiplier')}</value>
    <value name="MARTINGALE_ENABLED">${v('streak_hedge_enabled')}</value>
  </block></statement></block><block type="after_purchase" id="adaptive_streak_hedge_after" x="900" y="60"></block>
</xml>`;
