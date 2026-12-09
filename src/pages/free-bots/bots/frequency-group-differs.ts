import { ANCHOR_TRANSITION_MATRIX_XML } from './anchor-transition-matrix';

export const FREQUENCY_GROUP_DIFFERS_XML = ANCHOR_TRANSITION_MATRIX_XML
    .replace(/anchor_matrix_/g, 'frequency_group_')
    .replace('anchor_transition_matrix_run', 'frequency_group_differs_run');
