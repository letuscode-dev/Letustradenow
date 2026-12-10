import { buildAnchorTransitionMatrixXml } from './anchor-transition-matrix';

export const SUDDEN_SURGE_DIFFERS_XML = buildAnchorTransitionMatrixXml(true)
    .replace(/anchor_matrix_/g, 'sudden_surge_')
    .replace(/sudden_surge_min_probability/g, 'sudden_surge_min_occurrences')
    .replace('anchor_transition_matrix_run', 'sudden_surge_differs_run')
    .replace(/Tick window/g, 'Ticks per window')
    .replace(/Minimum Probability \(%\)/g, 'Minimum occurrences')
    .replace('name="MIN_PROBABILITY"', 'name="MIN_OCCURRENCES"')
    .replace('<field name="NUM">1000</field>', '<field name="NUM">10</field>')
    .replace('<field name="NUM">75</field>', '<field name="NUM">3</field>');
