import { buildAnchorTransitionMatrixXml } from './anchor-transition-matrix';

export const SIX_CONTRACT_LOOP_XML = buildAnchorTransitionMatrixXml(true, false)
    .replace(/anchor_matrix_/g, 'six_loop_')
    .replace(/six_loop_min_probability/g, 'six_loop_confirmation')
    .replace('anchor_transition_matrix_run', 'six_contract_loop_run')
    .replace('<block type="six_contract_loop_run">', '<block type="six_contract_loop_run"><field name="RECOVERY_PARITY">EVEN</field>')
    .replace(/Minimum Probability \(%\)/g, 'Consecutive parity ticks')
    .replace('name="MIN_PROBABILITY"', 'name="CONFIRMATION"')
    .replace('<field name="NUM">75</field>', '<field name="NUM">2</field>')
    .replace('<field name="VAR" id="six_loop_martingale">Martingale multiplier (1 disables)</field><value name="VALUE"><block type="math_number"><field name="NUM">1</field>',
        '<field name="VAR" id="six_loop_martingale">Martingale multiplier (1 disables)</field><value name="VALUE"><block type="math_number"><field name="NUM">2</field>');
