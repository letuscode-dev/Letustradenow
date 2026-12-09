import { ANCHOR_TRANSITION_MATRIX_XML } from './anchor-transition-matrix';

/** Reuse the same configurable trade parameters with a separate strategy runner. */
export const ANCHOR_TRANSITION_MATRIX_LEAST_XML = ANCHOR_TRANSITION_MATRIX_XML
    .replace(/anchor_matrix_/g, 'anchor_matrix_least_')
    .replace('anchor_transition_matrix_run', 'anchor_transition_matrix_least_run');
