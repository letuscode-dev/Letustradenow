import { blockHelpers } from './blocks';

const variables: [string, string][] = [
    ['unchanged_stake', 'Initial stake'], ['unchanged_window', 'Historical window size'], ['unchanged_duration', 'Duration in ticks'],
    ['unchanged_profit', 'Take profit (0 disables)'], ['unchanged_loss', 'Stop loss (0 disables)'],
    ['unchanged_multiplier', 'Martingale multiplier'], ['unchanged_enabled', 'Enable martingale'],
];
const { v, num, set, chain } = blockHelpers(variables, 'unused');
export const UNCHANGED_PERCENTAGE_DIFFERS_XML = `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${variables.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="unchanged_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">matchesdiffers</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITDIFF</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('unchanged_stake', num(1), n), n => set('unchanged_window', num(100), n), n => set('unchanged_duration', num(1), n),
        n => set('unchanged_profit', num(0), n), n => set('unchanged_loss', num(0), n), n => set('unchanged_multiplier', num(2), n),
        n => set('unchanged_enabled', '<block type="logic_boolean"><field name="BOOL">TRUE</field></block>', n),
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('unchanged_duration')}</value><value name="AMOUNT">${v('unchanged_stake')}</value>
      <value name="PREDICTION">${num(0)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="unchanged_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="unchanged_percentage_differs_run">
    <value name="STAKE">${v('unchanged_stake')}</value><value name="WINDOW">${v('unchanged_window')}</value>
    <value name="TAKE_PROFIT">${v('unchanged_profit')}</value><value name="STOP_LOSS">${v('unchanged_loss')}</value>
    <value name="MARTINGALE">${v('unchanged_multiplier')}</value><value name="MARTINGALE_ENABLED">${v('unchanged_enabled')}</value>
  </block></statement></block><block type="after_purchase" id="unchanged_after" x="900" y="60"></block>
</xml>`;
