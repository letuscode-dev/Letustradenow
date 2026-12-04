import { blockHelpers } from './blocks';

const VARIABLES: [string, string][] = [
    ['swift_stake', 'Stake'], ['swift_side', 'Side (OVER or UNDER)'], ['swift_prediction', 'Prediction'],
    ['swift_payout', 'Recovery Profit Payout (%)'], ['swift_losses', 'Maximum Consecutive Losses'],
    ['swift_target', 'Take Profit'],
];
const { v, num, text, set, chain } = blockHelpers(VARIABLES, 'unused');
const INIT = chain([
    n => set('swift_stake', num(1), n), n => set('swift_side', text('OVER'), n),
    n => set('swift_prediction', num(2), n), n => set('swift_payout', num(40), n),
    n => set('swift_losses', num(5), n), () => set('swift_target', num(10)),
]);

export const SWIFT_ODD_OVER_UNDER_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${VARIABLES.map(([id, label]) => `<variable id="${id}">${label}</variable>`).join('')}</variables>
  <block type="trade_definition" id="swift_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">overunder</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">both</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${INIT}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${num(1)}</value>
      <value name="AMOUNT">${v('swift_stake')}</value><value name="PREDICTION">${v('swift_prediction')}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="swift_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="swift_odd_over_under_run">
    <value name="STAKE">${v('swift_stake')}</value><value name="SIDE">${v('swift_side')}</value>
    <value name="PREDICTION">${v('swift_prediction')}</value><value name="PAYOUT">${v('swift_payout')}</value>
    <value name="LOSSES">${v('swift_losses')}</value><value name="TARGET">${v('swift_target')}</value>
  </block></statement></block>
  <block type="after_purchase" id="swift_after" x="900" y="60"></block>
</xml>`;
