import { buildAnchorTransitionMatrixXml } from './anchor-transition-matrix';

export const TICK_EXHAUSTION_RESET_XML = buildAnchorTransitionMatrixXml()
    .replace(/anchor_matrix_/g, 'tick_exhaustion_')
    .replace('anchor_transition_matrix_run', 'tick_exhaustion_reset_run')
    .replace(/Tick window/g, 'Consecutive price movements')
    .replace('name="WINDOW"', 'name="MOVEMENTS"')
    .replace('>1000</field>', '>5</field>')
    .replace(/Duration in ticks/g, 'Duration')
    .replace('<field name="VAR" id="tick_exhaustion_duration">Duration</field><value name="VALUE"><block type="math_number"><field name="NUM">1</field>',
        '<field name="VAR" id="tick_exhaustion_duration">Duration</field><value name="VALUE"><block type="math_number"><field name="NUM">2</field>')
    .replace('<field name="VAR" id="tick_exhaustion_martingale">Martingale multiplier (1 disables)</field><value name="VALUE"><block type="math_number"><field name="NUM">1</field>',
        '<field name="VAR" id="tick_exhaustion_martingale">Martingale multiplier (1 disables)</field><value name="VALUE"><block type="math_number"><field name="NUM">2</field>')
    .replace('<field name="TRADETYPECAT_LIST">digits</field><field name="TRADETYPE_LIST">matchesdiffers</field>', '<field name="TRADETYPECAT_LIST">reset</field><field name="TRADETYPE_LIST">reset</field>')
    .replace('<field name="TYPE_LIST">DIGITDIFF</field>', '<field name="TYPE_LIST">both</field>')
    .replace('has_prediction="true"', 'has_prediction="false"')
    .replace('<field name="DURATIONTYPE_LIST">t</field>', '<field name="DURATIONTYPE_LIST">m</field>')
    .replace('<value name="PREDICTION"><block type="math_number"><field name="NUM">0</field></block></value>', '')
    .replace('<variables>', '<variables><variable id="tick_exhaustion_enabled">Enable martingale</variable>')
    .replace('<statement name="INITIALIZATION">', '<statement name="INITIALIZATION"><block type="variables_set"><field name="VAR" id="tick_exhaustion_enabled">Enable martingale</field><value name="VALUE"><block type="logic_boolean"><field name="BOOL">TRUE</field></block></value><next>')
    .replace('</statement>\n    <statement name="SUBMARKET">', '</next></block></statement>\n    <statement name="SUBMARKET">')
    .replace('<block type="tick_exhaustion_reset_run">', '<block type="tick_exhaustion_reset_run"><value name="MARTINGALE_ENABLED"><block type="variables_get"><field name="VAR" id="tick_exhaustion_enabled">Enable martingale</field></block></value>');
