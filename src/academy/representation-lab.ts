import { cosine } from "./rag-math";
export const sceneFeatures = {
  drama_scene: [0.8, 0.9, 0.7],
  thriller_scene: [0.9, 0.8, 0.6],
  comedy_scene: [0.3, 0.2, 0.1],
  documentary_scene: [0.7, 0.9, 0.8],
} as const;
export const featureLabels = ["Emotional intensity", "Audience knowledge", "Character isolation"];
export function compareSceneFeatures(candidate: readonly number[], scale: number) {
  if (candidate.length !== 3 || candidate.some(x => !Number.isFinite(x) || x < 0 || x > 1)) throw Error("Use three feature values between 0 and 1.");
  if (!Number.isFinite(scale) || scale < 0 || scale > 2) throw Error("Scale must be between 0 and 2.");
  const reference = [...sceneFeatures.drama_scene];
  const vector = candidate.map(x => x * scale);
  return { reference, vector, cosine: cosine(reference, vector), magnitude: Math.hypot(...vector), distance: Math.hypot(...reference.map((x,i) => x - vector[i])) };
}
export type Point = { x: number; y: number };
export function translatedBlocking(shift: number, moveAll: boolean) {
  if (!Number.isFinite(shift) || shift < 0 || shift > 4) throw Error("Shift must be 0–4 meters.");
  const camera: Point = { x: 2 + (moveAll ? shift : 0), y: 1 };
  const actorA: Point = { x: 4 + shift, y: 3 };
  const actorB: Point = { x: 7 + (moveAll ? shift : 0), y: 3 };
  const relativeA = { x: actorA.x - camera.x, y: actorA.y - camera.y };
  return { camera, actorA, actorB, relativeA, distanceA: Math.hypot(relativeA.x, relativeA.y) };
}
