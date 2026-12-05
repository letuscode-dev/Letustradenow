import { blockHelpers } from './blocks';

const VARIABLES: [string, string][] = [
    ['drc_stake', 'Stake'], ['drc_enabled', 'Recovery Enabled (1 or 0)'], ['drc_payout', 'Recovery Profit Payout (%)'],
    ['drc_side', 'Recovery Side (OVER or UNDER)'], ['drc_prediction', 'Recovery Prediction'],
    ['drc_condition_side', 'Condition (BELOW or ABOVE)'], ['drc_condition_digit', 'Condition Digit'],
    ['drc_condition_count', 'Condition Consecutive Ticks'], ['drc_duration', 'Recovery Duration (ticks)'],
    ['drc_max_stake', 'Maximum Stake (0 disables)'], ['drc_max_losses', 'Maximum Consecutive Losses (0 disables)'],
    ['drc_stop_loss', 'Stop Loss (0 disables)'], ['drc_take_profit', 'Take Profit (0 disables)'],
];
const { v, num, text, set, chain } = blockHelpers(VARIABLES, 'unused');
const INIT = chain([
    n => set('drc_stake', num(1), n), n => set('drc_enabled', num(1), n), n => set('drc_payout', num(63), n),
    n => set('drc_side', text('OVER'), n), n => set('drc_prediction', num(3), n), n => set('drc_condition_side', text('BELOW'), n),
    n => set('drc_condition_digit', num(5), n), n => set('drc_condition_count', num(2), n), n => set('drc_duration', num(1), n),
    n => set('drc_max_stake', num(0), n), n => set('drc_max_losses', num(0), n), n => set('drc_stop_loss', num(0), n),
    () => set('drc_take_profit', num(0)),
]);

export const DIGIT_RECURRENCE_COUNTDOWN_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${VARIABLES.map(([id, label]) => `<variable id="${id}">${label}</variable>`).join('')}</variables>
  <block type="trade_definition" id="drc_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">matchesdiffers</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITDIFF</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${INIT}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${num(1)}</value>
      <value name="AMOUNT">${v('drc_stake')}</value><value name="PREDICTION">${num(0)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="drc_before" deletable="false" x="0" y="1400"><statement name="BEFOREPURCHASE_STACK"><block type="digit_recurrence_countdown_run">
    <value name="STAKE">${v('drc_stake')}</value>
    <value name="ENABLED">${v('drc_enabled')}</value><value name="PAYOUT">${v('drc_payout')}</value>
    <value name="SIDE">${v('drc_side')}</value><value name="PREDICTION">${v('drc_prediction')}</value>
    <value name="CONDITION_SIDE">${v('drc_condition_side')}</value><value name="CONDITION_DIGIT">${v('drc_condition_digit')}</value>
    <value name="CONDITION_COUNT">${v('drc_condition_count')}</value><value name="DURATION">${v('drc_duration')}</value>
    <value name="MAX_STAKE">${v('drc_max_stake')}</value><value name="MAX_LOSSES">${v('drc_max_losses')}</value>
    <value name="STOP_LOSS">${v('drc_stop_loss')}</value><value name="TAKE_PROFIT">${v('drc_take_profit')}</value>
  </block></statement></block>
  <block type="after_purchase" id="drc_after" x="900" y="60"></block>
</xml>`;
