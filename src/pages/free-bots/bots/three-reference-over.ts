import { blockHelpers } from './blocks';

const VARIABLES: [string, string][] = [
    ['three_reference_over_stake', 'Stake'],
    ['three_reference_over_recovery_barrier', 'Recovery Over barrier'],
    ['three_reference_over_payout', 'Estimated recovery net payout percent'],
    ['three_reference_over_take_profit', 'Take profit (0 disables)'],
    ['three_reference_over_stop_loss', 'Stop loss (0 disables)'],
    ['three_reference_over_entry_duration', 'Entry duration in ticks'],
    ['three_reference_over_recovery_duration', 'Recovery duration in ticks'],
    ['three_reference_over_martingale', 'Martingale multiplier (1 disables)'],
];
const { v, num, set, chain } = blockHelpers(VARIABLES, 'unused');

export const THREE_REFERENCE_OVER_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${VARIABLES.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="three_reference_over_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">overunder</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITOVER</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('three_reference_over_stake', num(1), n),
        n => set('three_reference_over_recovery_barrier', num(3), n),
        n => set('three_reference_over_payout', num(63), n),
        n => set('three_reference_over_take_profit', num(0), n),
        n => set('three_reference_over_stop_loss', num(0), n),
        n => set('three_reference_over_entry_duration', num(3), n),
        n => set('three_reference_over_recovery_duration', num(3), n),
        n => set('three_reference_over_martingale', num(1), n),
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('three_reference_over_entry_duration')}</value>
      <value name="AMOUNT">${v('three_reference_over_stake')}</value><value name="PREDICTION">${num(2)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="three_reference_over_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="three_reference_over_run">
    <value name="STAKE">${v('three_reference_over_stake')}</value>
    <value name="RECOVERY_BARRIER">${v('three_reference_over_recovery_barrier')}</value>
    <value name="PAYOUT">${v('three_reference_over_payout')}</value>
    <value name="TAKE_PROFIT">${v('three_reference_over_take_profit')}</value>
    <value name="STOP_LOSS">${v('three_reference_over_stop_loss')}</value>
    <value name="ENTRY_DURATION">${v('three_reference_over_entry_duration')}</value>
    <value name="RECOVERY_DURATION">${v('three_reference_over_recovery_duration')}</value>
    <value name="MARTINGALE">${v('three_reference_over_martingale')}</value>
  </block></statement></block>
  <block type="after_purchase" id="three_reference_over_after" x="900" y="60"></block>
</xml>`;
