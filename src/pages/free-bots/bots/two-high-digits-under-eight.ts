import { blockHelpers } from './blocks';

const VARIABLES: [string, string][] = [['two_high_under_eight_stake', 'Stake']];
const { v, num, set } = blockHelpers(VARIABLES, 'unused');

export const TWO_HIGH_DIGITS_UNDER_EIGHT_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables><variable id="two_high_under_eight_stake">Stake</variable></variables>
  <block type="trade_definition" id="two_high_under_eight_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">overunder</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITUNDER</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${set('two_high_under_eight_stake', num(1))}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${num(1)}</value>
      <value name="AMOUNT">${v('two_high_under_eight_stake')}</value><value name="PREDICTION">${num(8)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="two_high_under_eight_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="last_two_high_under_eight_run">
    <value name="STAKE">${v('two_high_under_eight_stake')}</value>
  </block></statement></block>
  <block type="after_purchase" id="two_high_under_eight_after" x="900" y="60"></block>
</xml>`;
