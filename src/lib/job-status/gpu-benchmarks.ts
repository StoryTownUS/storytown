/* BENCHMARK table (owner 2026-11-15, items 16–17): measured GPU runs, by GPU type + recipe (= the workflow manifest id)
   + size / length / model build. Until the director has ≥2 runs of their own, "usual" = these, said as "typical on an
   A100" — never "your usual". `scripts/ltx-recipes/smoke.ts` APPENDS each measured smoke run above the marker line,
   so every rental refreshes it. Seed: the live A100 test 2026-11-15 (~/StoryTown/handoffs/gpu-smoke-2026-11-15.md).
   Times are seconds from submit to done; `recipe: 'boot'` = rent → ready (setup). Read by gpu-runs.ts only. */
import type { GpuRunRecord } from './gpu-runs';

/** RunPod's id of the A100 SXM 80GB (= cloud-gpu DEFAULT_GPU_ID; kept here so this table imports nothing). */
export const A100_ID = 'NVIDIA A100-SXM4-80GB';
const A100 = A100_ID;

export const GPU_BENCHMARKS: readonly GpuRunRecord[] = [
  { recipe: 'boot', gpu: A100, wallS: 960, waitS: 0, at: '2026-11-15', source: 'smoke' }, // B1: rented 12:34 → ready 12:51
  { recipe: 'ltx-2.5-two-stage-hires-v1', gpu: A100, width: 1920, height: 1088, seconds: 5, build: 'distilled', wallS: 458, waitS: 0, at: '2026-11-15', source: 'smoke' }, // Q1
  { recipe: 'ltx-2.5-two-stage-hires-v1', gpu: A100, width: 2560, height: 1088, seconds: 2, build: 'distilled', wallS: 163, waitS: 0, at: '2026-11-15', source: 'smoke' }, // T2
  { recipe: 'ltx-2.5-text-image-to-video-v2', gpu: A100, width: 2560, height: 1088, seconds: 2, build: 'distilled', wallS: 240, waitS: 0, at: '2026-11-15', source: 'smoke' }, // T1 (the two-stage template)
  { recipe: 'ltx-2.5-text-image-to-video-v2-draft', gpu: A100, width: 960, height: 544, seconds: 5, build: 'distilled', wallS: 163, waitS: 0, at: '2026-11-15', source: 'smoke' }, // D1
  { recipe: 'ltx-2.5-upscale-2x', gpu: A100, width: 1920, height: 1088, seconds: 5, wallS: 414, waitS: 0, at: '2026-11-15', source: 'smoke' }, // F1: draft 960×544 → 1920×1088
  { recipe: 'ltx-extend', gpu: A100, width: 2560, height: 1088, seconds: 5.4, wallS: 833, waitS: 0, at: '2026-11-15', source: 'smoke' }, // N3: 2 s → 5.4 s
  { recipe: 'ltx-long-shot', gpu: A100, width: 1280, height: 704, seconds: 20, wallS: 991, waitS: 0, at: '2026-11-15', source: 'smoke' }, // N4c
  { recipe: 'ltx-cross-eyed', gpu: A100, width: 1280, height: 544, seconds: 2, wallS: 314, waitS: 0, at: '2026-11-15', source: 'smoke' }, // N2
  { recipe: "ltx-2.5-two-stage-hires-v1", gpu: "NVIDIA A100-SXM4-80GB", width: 1920, height: 1088, seconds: 5.04, build: 'dev', wallS: 730, waitS: 0, at: '2026-11-15', source: 'smoke' }, // smoke.ts
  { recipe: "ltx-foley", gpu: "NVIDIA A100-SXM4-80GB", wallS: 409, waitS: 0, at: '2026-11-15', source: 'smoke' }, // smoke.ts
  // smoke.ts appends measured runs above this line
];
