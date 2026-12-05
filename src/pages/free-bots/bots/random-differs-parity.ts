import { blockHelpers } from './blocks';

const VARIABLES: [string, string][] = [
    ['rdp_stake', 'Stake'], ['rdp_payout', 'Recovery Profit Payout (%)'],
    ['rdp_losses', 'Maximum Consecutive Losses'], ['rdp_target', 'Take Profit'],
];
const { v, num, set, chain } = blockHelpers(VARIABLES, 'unused');
const INIT = chain([
    n => set('rdp_stake', num(1), n), n => set('rdp_payout', num(90), n),
    n => set('rdp_losses', num(5), n), () => set('rdp_target', num(10)),
]);

export const RANDOM_DIFFERS_PARITY_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${VARIABLES.map(([id, label]) => `<variable id="${id}">${label}</variable>`).join('')}</variables>
  <block type="trade_definition" id="rdp_trade" deletable="false" x="0" y="60">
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
      <value name="AMOUNT">${v('rdp_stake')}</value><value name="PREDICTION">${num(0)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="rdp_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="random_differs_parity_run">
    <value name="STAKE">${v('rdp_stake')}</value><value name="PAYOUT">${v('rdp_payout')}</value>
    <value name="LOSSES">${v('rdp_losses')}</value><value name="TARGET">${v('rdp_target')}</value>
  </block></statement></block>
  <block type="after_purchase" id="rdp_after" x="900" y="60"></block>
</xml>`;
