import { blockHelpers } from './blocks';

const VARIABLES: [string, string][] = [
    ['two_high_under_eight_stake', 'Stake'],
    ['high_digit_count', 'Consecutive digits over 7'],
    ['high_digit_barrier', 'Under barrier'],
    ['high_digit_duration', 'Duration in ticks'],
    ['high_digit_take_profit', 'Take profit (0 disables)'], ['high_digit_stop_loss', 'Stop loss (0 disables)'],
    ['high_digit_martingale', 'Martingale multiplier (1 disables)'],
];
const { v, num, set, chain } = blockHelpers(VARIABLES, 'unused');

export const TWO_HIGH_DIGITS_UNDER_EIGHT_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${VARIABLES.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="two_high_under_eight_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">overunder</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITUNDER</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('two_high_under_eight_stake', num(1), n),
        n => set('high_digit_count', num(2), n),
        n => set('high_digit_barrier', num(8), n),
        n => set('high_digit_duration', num(1), n),
        n => set('high_digit_take_profit', num(0), n), n => set('high_digit_stop_loss', num(0), n), n => set('high_digit_martingale', num(1), n),
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('high_digit_duration')}</value>
      <value name="AMOUNT">${v('two_high_under_eight_stake')}</value><value name="PREDICTION">${v('high_digit_barrier')}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="two_high_under_eight_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="last_two_high_under_eight_run">
    <value name="STAKE">${v('two_high_under_eight_stake')}</value>
    <value name="COUNT">${v('high_digit_count')}</value>
    <value name="BARRIER">${v('high_digit_barrier')}</value>
    <value name="TAKE_PROFIT">${v('high_digit_take_profit')}</value><value name="STOP_LOSS">${v('high_digit_stop_loss')}</value>
    <value name="MARTINGALE">${v('high_digit_martingale')}</value>
  </block></statement></block>
  <block type="after_purchase" id="two_high_under_eight_after" x="900" y="60"></block>
</xml>`;
