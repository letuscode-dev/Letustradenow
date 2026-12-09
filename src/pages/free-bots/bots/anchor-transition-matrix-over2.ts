import { buildAnchorTransitionMatrixXml } from './anchor-transition-matrix';

export const ANCHOR_TRANSITION_MATRIX_OVER2_XML = buildAnchorTransitionMatrixXml(true)
    .replace(/anchor_matrix_/g, 'anchor_matrix_over2_')
    .replace('anchor_transition_matrix_run', 'anchor_transition_matrix_over2_run')
    .replace('matchesdiffers', 'overunder')
    .replace('DIGITDIFF', 'DIGITOVER')
    .replace('<value name="PREDICTION"><block type="math_number"><field name="NUM">0</field>', '<value name="PREDICTION"><block type="math_number"><field name="NUM">2</field>');
