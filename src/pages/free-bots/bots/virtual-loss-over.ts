import { blockHelpers } from './blocks';

const VARIABLES: [string, string][] = [
    ['vlo_shared_stake', 'Shared stake'], ['vlo_stake_2', 'Over 2 stake'],
    ['vlo_threshold_2', 'Over 2 consecutive virtual losses'],
    ['vlo_virtual_duration', 'Virtual duration in ticks'], ['vlo_actual_duration', 'Actual duration in ticks'],
    ['vlo_max_contracts', 'Maximum simultaneous contracts'], ['vlo_take_profit', 'Take profit (0 disables)'],
    ['vlo_stop_loss', 'Stop loss (0 disables)'], ['vlo_max_losses', 'Maximum consecutive actual losses (0 disables)'],
    ['vlo_max_trades', 'Maximum actual trades (0 disables)'],
    ['vlo_martingale', 'Martingale multiplier (1 disables)'],
];
const { v, num, set, chain } = blockHelpers(VARIABLES, 'unused');

export const VIRTUAL_LOSS_OVER_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${VARIABLES.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="vlo_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">overunder</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITOVER</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('vlo_shared_stake', num(1), n), n => set('vlo_stake_2', num(1), n),
        n => set('vlo_threshold_2', num(4), n),
        n => set('vlo_virtual_duration', num(1), n), n => set('vlo_actual_duration', num(1), n),
        n => set('vlo_max_contracts', num(1), n), n => set('vlo_take_profit', num(0), n), n => set('vlo_stop_loss', num(0), n),
        n => set('vlo_max_losses', num(0), n), n => set('vlo_max_trades', num(0), n),
        n => set('vlo_martingale', num(1), n),
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('vlo_actual_duration')}</value>
      <value name="AMOUNT">${v('vlo_shared_stake')}</value><value name="PREDICTION">${num(2)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="vlo_before" deletable="false" x="0" y="1000"><statement name="BEFOREPURCHASE_STACK"><block type="virtual_loss_over_run">
    <field name="STAKE_MODE">1</field><field name="ENABLE_OVER2">1</field>
    <field name="MODE">LIVE</field><field name="AUTO_RECONNECT">1</field>
    <value name="SHARED_STAKE">${v('vlo_shared_stake')}</value><value name="STAKE_2">${v('vlo_stake_2')}</value>
    <value name="THRESHOLD_2_VALUE">${v('vlo_threshold_2')}</value>
    <value name="VIRTUAL_DURATION">${v('vlo_virtual_duration')}</value><value name="ACTUAL_DURATION">${v('vlo_actual_duration')}</value>
    <value name="MAX_CONTRACTS">${v('vlo_max_contracts')}</value><value name="TAKE_PROFIT">${v('vlo_take_profit')}</value>
    <value name="STOP_LOSS">${v('vlo_stop_loss')}</value><value name="MAX_LOSSES">${v('vlo_max_losses')}</value><value name="MAX_TRADES">${v('vlo_max_trades')}</value>
    <value name="MARTINGALE">${v('vlo_martingale')}</value>
  </block></statement></block>
  <block type="after_purchase" id="vlo_after" x="900" y="60"></block>
</xml>`;
