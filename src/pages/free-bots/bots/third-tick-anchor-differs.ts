import { blockHelpers } from './blocks';

const VARIABLES: [string, string][] = [['third_anchor_stake', 'Stake'], ['third_anchor_duration', 'Duration in ticks']];
const { v, num, set } = blockHelpers(VARIABLES, 'unused');

export const THIRD_TICK_ANCHOR_DIFFERS_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables><variable id="third_anchor_stake">Stake</variable><variable id="third_anchor_duration">Duration in ticks</variable></variables>
  <block type="trade_definition" id="third_anchor_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">matchesdiffers</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITDIFF</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${set('third_anchor_stake', num(1), set('third_anchor_duration', num(3)))}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('third_anchor_duration')}</value>
      <value name="AMOUNT">${v('third_anchor_stake')}</value><value name="PREDICTION">${num(0)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="third_anchor_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="third_tick_anchor_differs_run">
    <value name="STAKE">${v('third_anchor_stake')}</value>
  </block></statement></block>
  <block type="after_purchase" id="third_anchor_after" x="900" y="60"></block>
</xml>`;
