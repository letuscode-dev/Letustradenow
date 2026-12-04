import { blockHelpers } from './blocks';

const VARIABLES: [string, string][] = [
    ['rdrs_stake', 'Stake'], ['rdrs_duration', 'Duration (ticks)'], ['rdrs_observe', 'Observation Ticks (1 to 3)'],
    ['rdrs_max', 'Maximum Simultaneous Contracts (1 for recovery)'], ['rdrs_tp', 'Take Profit (0 disables)'],
    ['rdrs_sl', 'Stop Loss (0 disables)'], ['rdrs_losses', 'Maximum Consecutive Losses (0 disables)'],
    ['rdrs_recovery_payout', 'Recovery Profit Payout (%)'],
];
const { v, num, set, chain } = blockHelpers(VARIABLES, 'unused');
const INIT = chain([
    n => set('rdrs_stake', num(1), n), n => set('rdrs_duration', num(3), n), n => set('rdrs_observe', num(3), n),
    n => set('rdrs_max', num(1), n), n => set('rdrs_tp', num(10), n),
    n => set('rdrs_sl', num(0), n), n => set('rdrs_losses', num(2), n), () => set('rdrs_recovery_payout', num(40)),
]);

export const RANDOM_DIGIT_RECURRENCE_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${VARIABLES.map(([id, label]) => `<variable id="${id}">${label}</variable>`).join('')}</variables>
  <block type="trade_definition" id="rdrs_trade" deletable="false" x="0" y="60">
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
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('rdrs_duration')}</value>
      <value name="AMOUNT">${v('rdrs_stake')}</value><value name="PREDICTION">${num(0)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="rdrs_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="random_digit_recurrence_run">
    <value name="STAKE">${v('rdrs_stake')}</value><value name="DURATION">${v('rdrs_duration')}</value><value name="OBSERVATIONS">${v('rdrs_observe')}</value>
    <value name="MAX_CONTRACTS">${v('rdrs_max')}</value><value name="TP">${v('rdrs_tp')}</value>
    <value name="SL">${v('rdrs_sl')}</value><value name="MAX_LOSSES">${v('rdrs_losses')}</value>
    <value name="RECOVERY_PAYOUT">${v('rdrs_recovery_payout')}</value>
  </block></statement></block>
  <block type="after_purchase" id="rdrs_after" x="900" y="60"></block>
</xml>`;
