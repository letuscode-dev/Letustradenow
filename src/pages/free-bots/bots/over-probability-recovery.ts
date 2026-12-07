import { blockHelpers } from './blocks';

const VARIABLES: [string, string][] = [
    ['opr_stake', 'Stake'],
    ['opr_window', 'Tick window'],
    ['opr_entry', 'Entry minimum percent'],
    ['opr_recovery', 'Recovery minimum percent'],
    ['opr_payout', 'Estimated recovery net payout percent'],
    ['opr_stop_loss', 'Stop loss (0 disables)'],
    ['opr_take_profit', 'Take profit (0 disables)'],
    ['opr_duration', 'Duration in ticks'],
    ['opr_entry_barrier', 'Entry Over barrier'],
    ['opr_recovery_barrier', 'Recovery Over barrier'],
];
const { v, num, set, chain } = blockHelpers(VARIABLES, 'unused');

export const OVER_PROBABILITY_RECOVERY_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${VARIABLES.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="opr_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">overunder</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITOVER</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('opr_stake', num(0.35), n), n => set('opr_window', num(10), n),
        n => set('opr_entry', num(70), n), n => set('opr_recovery', num(70), n),
        n => set('opr_payout', num(40), n), n => set('opr_stop_loss', num(0), n),
        n => set('opr_take_profit', num(0), n), n => set('opr_duration', num(1), n),
        n => set('opr_entry_barrier', num(2), n), n => set('opr_recovery_barrier', num(2), n),
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('opr_duration')}</value>
      <value name="AMOUNT">${v('opr_stake')}</value><value name="PREDICTION">${v('opr_entry_barrier')}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="opr_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="over_probability_recovery_run">
    <value name="STAKE">${v('opr_stake')}</value><value name="WINDOW">${v('opr_window')}</value>
    <value name="ENTRY_THRESHOLD">${v('opr_entry')}</value><value name="RECOVERY_THRESHOLD">${v('opr_recovery')}</value>
    <value name="PAYOUT">${v('opr_payout')}</value>
    <value name="STOP_LOSS">${v('opr_stop_loss')}</value><value name="TAKE_PROFIT">${v('opr_take_profit')}</value>
    <value name="DURATION">${v('opr_duration')}</value><value name="ENTRY_BARRIER">${v('opr_entry_barrier')}</value>
    <value name="RECOVERY_BARRIER">${v('opr_recovery_barrier')}</value>
  </block></statement></block>
  <block type="after_purchase" id="opr_after" x="900" y="60"></block>
</xml>`;
