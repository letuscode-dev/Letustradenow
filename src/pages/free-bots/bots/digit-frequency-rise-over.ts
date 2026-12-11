import { buildAnchorTransitionMatrixXml } from './anchor-transition-matrix';

export const DIGIT_FREQUENCY_RISE_OVER_XML = buildAnchorTransitionMatrixXml()
    .replace(/anchor_matrix_/g, 'frequency_rise_over_')
    .replace('anchor_transition_matrix_run', 'digit_frequency_rise_over_run')
    .replace('matchesdiffers', 'overunder')
    .replace('DIGITDIFF', 'DIGITOVER')
    .replace('<value name="PREDICTION"><block type="math_number"><field name="NUM">0</field>', '<value name="PREDICTION"><block type="math_number"><field name="NUM">2</field>')
    .replace('<field name="VAR" id="frequency_rise_over_martingale">Martingale multiplier (1 disables)</field><value name="VALUE"><block type="math_number"><field name="NUM">1</field>',
        '<field name="VAR" id="frequency_rise_over_martingale">Martingale multiplier (1 disables)</field><value name="VALUE"><block type="math_number"><field name="NUM">2</field>');
