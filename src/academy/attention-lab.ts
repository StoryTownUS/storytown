export const attentionKeys = [[1, 0], [0, 1], [1, 1]] as const;
export const attentionValues = [[1, 0], [0, 1], [2, 2]] as const;
// One query row, hand-assigned projections, d_k = 2. Mask before softmax.
export function attentionRow(query: readonly number[], position: number, causal: boolean) {
  if (query.length !== 2 || query.some(x => !Number.isFinite(x) || Math.abs(x) > 2) || !Number.isInteger(position) || position < 0 || position > 2) throw Error("Use two finite query values −2–2 and a position 0–2.");
  const scores = attentionKeys.map(k => (query[0] * k[0] + query[1] * k[1]) / Math.sqrt(2));
  const allowed = scores.map((_, i) => !causal || i <= position);
  const maximum = Math.max(...scores.filter((_, i) => allowed[i]));
  const exponentials = scores.map((s, i) => allowed[i] ? Math.exp(s - maximum) : 0);
  const denominator = exponentials.reduce((a, b) => a + b, 0);
  const weights = exponentials.map(e => e / denominator);
  const output = [0, 1].map(d => weights.reduce((sum, w, i) => sum + w * attentionValues[i][d], 0));
  return { scores, allowed, weights, output };
}
