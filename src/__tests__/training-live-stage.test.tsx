// @vitest-environment jsdom
// The Training stage renders the live view for real: the pod's step rows, Last activity, the stuck alert with Details +
// Stop, and one filmstrip row per test (the original first, then step 0 → 250, a "making…" cell for the round running).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('@/lib/training/training-storage', () => ({ clipPreviewUrl: vi.fn(async () => 'https://signed.example/clip.mp4') }));
vi.mock('@/components/ui/confirm-host', () => ({ askConfirm: vi.fn(async () => false) }));

import { TrainingStage } from '@/components/training/TrainingStage';
import { useTrainingStore } from '@/stores/training-store';
import type { TrainStatus } from '@/lib/training/training-gate';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollTo = () => {};
let root: Root;
let el: HTMLDivElement;
const f = (step: number, index: number) => ({ step, index, url: `/gate/train/j/file?path=samples/step_${String(step).padStart(6, '0')}_${index}.mp4` });
const status: TrainStatus = { jobId: 'j', phase: 'training', step: 412, total: 2000, metrics: {}, s_per_step: null, checkpoints: [], error: null, started: 1,
  previews: [f(250, 1), f(0, 1)], previews_at: 500, now: 'Making previews 1 of 1 (step 500)', last_output: 100, quiet_s: 11 * 60, seen_at: Date.now(),
  log_tail: 'line one\nline two', steps: [
    { id: 'download', label: 'Download clips', state: 'done', started: 1, ended: 61 },
    { id: 'train', label: 'Training', state: 'running', started: 61, ended: null },
    { id: 'finish', label: 'Save the last version', state: 'pending', started: null, ended: null }] };
beforeEach(() => {
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  useTrainingStore.setState({ job: { jobId: 'j', datasetId: 'd', startedAt: Date.now(), status, published: {}, publishErrors: {},
    choices: { preset: 'music', trigger: 'T', previews: [{ prompt: 'the orchestra plays', audio: 'tests/a.mp4.wav' }] },
    clips: [], tests: [{ id: 'a', name: 'a.mp4', path: 'u/d/a.mp4', caption: 'c' }] }, refresh: vi.fn(async () => status) } as never);
});
afterEach(() => { act(() => root.unmount()); el.remove(); });

describe('Training stage — live', () => {
  it('step rows, stuck alert with Details + Stop, filmstrip in step order with the original first', async () => {
    await act(async () => root.render(<TrainingStage onDone={() => {}} />));
    const steps = [...el.querySelectorAll('[data-testid="train-steps"] li')].map((li) => li.textContent);
    expect(steps[0]).toBe('✓ Download clips · 1 min');
    expect(steps[1]).toMatch(/^● Training — step 412 of 2000 · Making previews 1 of 1 \(step 500\) · \d+ min so far$/);
    expect(steps[2]).toBe('○ Save the last version');
    expect(el.querySelector('[data-testid="train-last-activity"]')?.textContent).toBe('Last activity: 11 min ago');
    const stuck = el.querySelector('[data-testid="train-stuck"]')!;
    expect(stuck.textContent).toContain('No progress for 11 min — it may be stuck');
    expect(stuck.textContent).toContain('Stop · keep versions');
    expect(stuck.querySelector('pre')?.textContent).toBe('line one\nline two');
    const strip = el.querySelector('[data-testid="filmstrip-1"]')!;
    const labels = [...strip.querySelectorAll('.trs-card > div:last-child')].map((d) => d.textContent);
    // not yet copied to storage → each cell says so (the GPU's copy dies with the GPU; run 2, 2026-11-21)
    expect(labels).toEqual(['the original', 'step 0 · on the GPU only', 'step 250 · on the GPU only', 'step 500']); // 500 = the 'making…' cell
    expect(strip.textContent).toContain('making…');
    expect(strip.querySelector('video')?.getAttribute('src')).toBe('https://signed.example/clip.mp4');
  });
});
