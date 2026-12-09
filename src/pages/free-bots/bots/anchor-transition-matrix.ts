import { blockHelpers } from './blocks';

export const buildAnchorTransitionMatrixXml = (includeProbability = false, includeWindow = true) => {
    const variables: [string, string][] = [['anchor_matrix_stake', 'Stake'], ...(includeWindow ? [['anchor_matrix_window', 'Tick window'] as [string, string]] : []), ['anchor_matrix_duration', 'Duration in ticks'],
        ['anchor_matrix_take_profit', 'Take profit (0 disables)'], ['anchor_matrix_stop_loss', 'Stop loss (0 disables)'],
        ['anchor_matrix_martingale', 'Martingale multiplier (1 disables)']];
    if (includeProbability) variables.push(['anchor_matrix_min_probability', 'Minimum Probability (%)']);
    const { v, num, set, chain } = blockHelpers(variables, 'unused');

    return `<xml xmlns="https://developers.google.com/blockly/xml" is_dbot="true" collection="false">
  <variables>${variables.map(([id, name]) => `<variable id="${id}">${name}</variable>`).join('')}</variables>
  <block type="trade_definition" id="anchor_matrix_trade" deletable="false" x="0" y="60">
    <statement name="TRADE_OPTIONS"><block type="trade_definition_market" deletable="false" movable="false">
      <field name="MARKET_LIST">synthetic_index</field><field name="SUBMARKET_LIST">random_index</field><field name="SYMBOL_LIST">1HZ75V</field>
      <next><block type="trade_definition_tradetype" deletable="false" movable="false"><field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">matchesdiffers</field>
      <next><block type="trade_definition_contracttype" deletable="false" movable="false"><field name="TYPE_LIST">DIGITDIFF</field>
      <next><block type="trade_definition_candleinterval" deletable="false" movable="false"><field name="CANDLEINTERVAL_LIST">60</field>
      <next><block type="trade_definition_restartbuysell" deletable="false" movable="false"><field name="TIME_MACHINE_ENABLED">FALSE</field>
      <next><block type="trade_definition_restartonerror" deletable="false" movable="false"><field name="RESTARTONERROR">FALSE</field></block></next>
      </block></next></block></next></block></next></block></next></block></statement>
    <statement name="INITIALIZATION">${chain([
        n => set('anchor_matrix_stake', num(1), n), n => includeWindow ? set('anchor_matrix_window', num(1000), n) : n,
        n => set('anchor_matrix_duration', num(1), n), n => set('anchor_matrix_take_profit', num(0), n),
        n => set('anchor_matrix_stop_loss', num(0), n), n => set('anchor_matrix_martingale', num(1), n),
        n => includeProbability ? set('anchor_matrix_min_probability', num(75), n) : n,
    ])}</statement>
    <statement name="SUBMARKET"><block type="trade_definition_tradeoptions"><mutation has_first_barrier="false" has_second_barrier="false" has_prediction="true"></mutation>
      <field name="DURATIONTYPE_LIST">t</field><value name="DURATION">${v('anchor_matrix_duration')}</value>
      <value name="AMOUNT">${v('anchor_matrix_stake')}</value><value name="PREDICTION">${num(0)}</value>
    </block></statement>
  </block>
  <block type="before_purchase" id="anchor_matrix_before" deletable="false" x="0" y="700"><statement name="BEFOREPURCHASE_STACK"><block type="anchor_transition_matrix_run">
    <value name="STAKE">${v('anchor_matrix_stake')}</value>${includeWindow ? `<value name="WINDOW">${v('anchor_matrix_window')}</value>` : ''}
    <value name="TAKE_PROFIT">${v('anchor_matrix_take_profit')}</value><value name="STOP_LOSS">${v('anchor_matrix_stop_loss')}</value>
    <value name="MARTINGALE">${v('anchor_matrix_martingale')}</value>
    ${includeProbability ? `<value name="MIN_PROBABILITY">${v('anchor_matrix_min_probability')}</value>` : ''}
  </block></statement></block>
  <block type="after_purchase" id="anchor_matrix_after" x="900" y="60"></block>
</xml>`;
};

export const ANCHOR_TRANSITION_MATRIX_XML = buildAnchorTransitionMatrixXml();
