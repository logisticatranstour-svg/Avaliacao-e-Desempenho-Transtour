const CRITERIA = [
  ['interesse', 'Interesse pelo trabalho', 3],
  ['iniciativa', 'Iniciativa', 4],
  ['disciplina', 'Disciplina e cumprimento de normas', 3],
  ['assiduidade', 'Assiduidade', 30],
  ['pontualidade', 'Pontualidade', 3],
  ['relacionamento', 'Relacionamento interpessoal', 5],
  ['cooperacao', 'Cooperação / trabalho em equipe', 5],
  ['qualidade', 'Qualidade e precisão do trabalho', 5],
  ['produtividade', 'Produtividade, metas e prazos', 4],
  ['responsabilidade', 'Responsabilidade pelos resultados', 3]
];
const WEIGHTS = Object.fromEntries(CRITERIA.map(([key, , weight]) => [key, weight]));
const WEIGHT_SUM = CRITERIA.reduce((sum, [, , weight]) => sum + weight, 0);
const SCORING_VERSION = 'transtour-2026-v1';
const RH_KEYS = ['assiduidade', 'pontualidade'];

function validScore(value) { return Number.isInteger(value) && value >= 0 && value <= 10; }
function calculate(managerScores, rhScores = null, weights = WEIGHTS) {
  if (!managerScores || CRITERIA.some(([key]) => !validScore(managerScores[key]))) {
    throw Error('Preencha as dez notas do gestor, de 0 a 10.');
  }
  if (rhScores && RH_KEYS.some(key => !validScore(rhScores[key]))) {
    throw Error('O RH deve atribuir notas de 0 a 10 para Assiduidade e Pontualidade.');
  }
  const weightSum = CRITERIA.reduce((sum, [key]) => sum + weights[key], 0);
  if (weightSum <= 0 || CRITERIA.some(([key]) => !Number.isFinite(weights[key]) || weights[key] <= 0)) {
    throw Error('Pesos inválidos no registro.');
  }
  const considered = Object.fromEntries(CRITERIA.map(([key]) => [
    key, rhScores && RH_KEYS.includes(key) ? (managerScores[key] + rhScores[key]) / 2 : managerScores[key]
  ]));
  const sum = CRITERIA.reduce((n, [key]) => n + considered[key] * weights[key], 0);
  const total = Math.round(sum * 100 / weightSum) / 10;
  const classification = total >= 90 ? 'Excelente desempenho' : total >= 80 ? 'Muito bom desempenho'
    : total >= 70 ? 'Bom desempenho' : total >= 60 ? 'Em desenvolvimento' : 'Acompanhamento prioritário';
  return { total, considered, classification, critical: CRITERIA.filter(([key]) => considered[key] <= 4).map(([, label]) => label) };
}
globalThis.TT_SCORING = { CRITERIA, WEIGHTS, WEIGHT_SUM, SCORING_VERSION, RH_KEYS, calculate };
if (typeof module !== 'undefined') module.exports = globalThis.TT_SCORING;
