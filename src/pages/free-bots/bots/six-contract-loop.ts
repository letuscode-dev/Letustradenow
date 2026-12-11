import { buildAnchorTransitionMatrixXml } from './anchor-transition-matrix';

export const SIX_CONTRACT_LOOP_XML = buildAnchorTransitionMatrixXml(true, false)
    .replace(/anchor_matrix_/g, 'six_loop_')
    .replace(/six_loop_min_probability/g, 'six_loop_confirmation')
    .replace('anchor_transition_matrix_run', 'six_contract_loop_run')
    .replace(/Minimum Probability \(%\)/g, 'Consecutive parity ticks')
    .replace('name="MIN_PROBABILITY"', 'name="CONFIRMATION"')
    .replace('<field name="NUM">75</field>', '<field name="NUM">2</field>')
    .replace('<field name="VAR" id="six_loop_martingale">Martingale multiplier (1 disables)</field><value name="VALUE"><block type="math_number"><field name="NUM">1</field>',
        '<field name="VAR" id="six_loop_martingale">Martingale multiplier (1 disables)</field><value name="VALUE"><block type="math_number"><field name="NUM">2</field>')
    .replace('<variables>', '<variables><variable id="six_loop_recovery">Recovery contract (Even/Odd)</variable>')
    .replace('<statement name="INITIALIZATION">', '<statement name="INITIALIZATION"><block type="variables_set"><field name="VAR" id="six_loop_recovery">Recovery contract (Even/Odd)</field><value name="VALUE"><block type="six_contract_loop_recovery_parity"><field name="PARITY">EVEN</field></block></value><next>')
    .replace('</statement>\n    <statement name="SUBMARKET">', '</next></block></statement>\n    <statement name="SUBMARKET">')
    .replace('<block type="six_contract_loop_run">', '<block type="six_contract_loop_run"><value name="RECOVERY_CHOICE"><block type="variables_get"><field name="VAR" id="six_loop_recovery">Recovery contract (Even/Odd)</field></block></value>');
