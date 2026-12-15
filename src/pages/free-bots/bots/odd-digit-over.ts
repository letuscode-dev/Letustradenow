import { blockHelpers } from './blocks';

const variables: [string, string][] = [
    ['odd_stake', 'Initial stake'], ['odd_tp', 'Take profit (0 disables)'], ['odd_sl', 'Stop loss (0 disables)'],
    ['odd_enabled', 'Enable Martingale'], ['odd_multiplier', 'Martingale multiplier'],
    ['odd_steps', 'Maximum Martingale steps'], ['odd_max', 'Maximum stake'],
];
const { v, num, set, chain } = blockHelpers(variables, 'unused');
export const ODD_DIGIT_OVER_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${variables.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="odd_over_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">overunder</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">both</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('odd_stake', num(0.5), n), n => set('odd_tp', num(0), n), n => set('odd_sl', num(0), n),
        n => set('odd_enabled', '<block type="logic_boolean"><field name="BOOL">FALSE</field></block>', n),
        n => set('odd_multiplier', num(2), n), n => set('odd_steps', num(5), n), n => set('odd_max', num(16), n),
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${num(2)}</value><value name="AMOUNT">${v('odd_stake')}</value><value name="PREDICTION">${num(2)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="odd_over_before" deletable="false" x="0" y="800"><statement name="BEFOREPURCHASE_STACK"><block type="odd_digit_over_run">
    <value name="STAKE">${v('odd_stake')}</value><value name="TAKE_PROFIT">${v('odd_tp')}</value><value name="STOP_LOSS">${v('odd_sl')}</value>
    <value name="ENABLED">${v('odd_enabled')}</value><value name="MULTIPLIER">${v('odd_multiplier')}</value><value name="MAX_STEPS">${v('odd_steps')}</value><value name="MAX_STAKE">${v('odd_max')}</value>
  </block></statement></block><block type="after_purchase" id="odd_over_after" x="900" y="60"></block>
</xml>`;
