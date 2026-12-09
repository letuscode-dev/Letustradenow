import { blockHelpers } from './blocks';

const variables: [string, string][] = [['anchor_matrix_stake', 'Stake'], ['anchor_matrix_window', 'Tick window'], ['anchor_matrix_duration', 'Duration in ticks']];
const { v, num, set } = blockHelpers(variables, 'unused');

export const ANCHOR_TRANSITION_MATRIX_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables><variable id="anchor_matrix_stake">Stake</variable><variable id="anchor_matrix_window">Tick window</variable><variable id="anchor_matrix_duration">Duration in ticks</variable></variables>
  <block type="trade_definition" id="anchor_matrix_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">matchesdiffers</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITDIFF</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${set('anchor_matrix_stake', num(1), set('anchor_matrix_window', num(1000), set('anchor_matrix_duration', num(1))))}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('anchor_matrix_duration')}</value>
      <value name="AMOUNT">${v('anchor_matrix_stake')}</value><value name="PREDICTION">${num(0)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="anchor_matrix_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="anchor_transition_matrix_run">
    <value name="STAKE">${v('anchor_matrix_stake')}</value><value name="WINDOW">${v('anchor_matrix_window')}</value>
  </block></statement></block>
  <block type="after_purchase" id="anchor_matrix_after" x="900" y="60"></block>
</xml>`;
