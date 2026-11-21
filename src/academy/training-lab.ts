// One scalar linear model, analytic derivative and SGD; no automatic differentiation.
export const trainingExamples = [[1, 2], [2, 4], [3, 6], [4, 8]] as const;
export function scalarStep(weight: number, rate: number, x = 2, target = 4) {
  if (![weight, rate, x, target].every(Number.isFinite) || Math.abs(weight) > 1e6 || rate < 0 || rate > 0.5 || Math.abs(x) > 4 || Math.abs(target) > 8) throw Error("Use bounded finite model values and learning rate 0–0.5.");
  const prediction = weight * x;
  const loss = (prediction - target) ** 2;
  const gradient = 2 * (prediction - target) * x;
  const nextWeight = weight - rate * gradient;
  return { prediction, loss, gradient, nextWeight, nextLoss: (nextWeight * x - target) ** 2 };
}
export function trainEpochs(initial: number, epochs: number) {
  if (!Number.isInteger(epochs) || epochs < 1 || epochs > 1000) throw Error("Use 1–1000 whole epochs.");
  let weight = initial;
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (const [x, target] of trainingExamples) weight = scalarStep(weight, 0.01, x, target).nextWeight;
  }
  return { weight, predictionFor5: weight * 5, meanLoss: trainingExamples.reduce((sum, [x, y]) => sum + (weight * x - y) ** 2, 0) / trainingExamples.length };
}
