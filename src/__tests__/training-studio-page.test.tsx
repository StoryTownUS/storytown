// @vitest-environment jsdom
// TRAINING STUDIO PAGE — renders for real: Free sees the Pro upsell (no studio); a paid user opened from a Story Bible
// character sees the drop zone, the checklist, and a Train button that is OFF and says why.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

let tier = 'free';
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1' }, tier, proStorageGb: 10, planKnown: true }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('entity=e1&kind=actor') }));
vi.mock('@/lib/training/training-storage', () => ({ clipPreviewUrl: vi.fn(async () => 'https://signed.example/clip.mp4') }));
let typed: string | null = null;
vi.mock('@/components/ui/confirm-host', () => ({ askText: vi.fn(async () => typed), askConfirm: vi.fn(async () => false) }));

import TrainingStudio from '@/components/training/TrainingStudio';
import { useProjectStore } from '@/stores/project-store';
import { useTrainingStore } from '@/stores/training-store';
import { bucketsOf } from '@/lib/training/training-choices';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let el: HTMLDivElement;
beforeEach(() => {
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  useProjectStore.setState({ isHydrated: true, project: { id: 'p1', name: 'Objetos', bibleEntities: [{ id: 'e1', type: 'character', name: 'Ana', description: '' }] } as never });
  useTrainingStore.setState({ target: null, job: null, clips: [] });
});
afterEach(() => { act(() => root.unmount()); el.remove(); });

describe('Training Studio page', () => {
  it('Free: the Pro upsell, no studio', () => {
    tier = 'free';
    act(() => root.render(<TrainingStudio />));
    expect(el.textContent).toContain('part of the Pro plan');
    expect(el.textContent).not.toContain('Drop clips');
  });
  it('Pro, opened from Ana: drop zone, settings, checklist, Train off with the reason', () => {
    tier = 'pro';
    act(() => root.render(<TrainingStudio />));
    const text = el.textContent ?? '';
    // the target name moved into the title's hover card (owner 2026-11-21: header = stages + "Training STUDIO" only)
    expect(el.querySelector('[data-testid="training-title"]')?.textContent).toBe('TrainingSTUDIO');
    expect(text).toContain('Drop clips or whole folders here');
    expect(text).toContain('Ready to train?');
    expect(text).toContain('Likeness consent not confirmed');
    const train = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Finish the checklist'));
    expect(train?.disabled).toBe(true);
    expect(train?.title).toContain('20+ needed');
    expect(el.querySelector('input[type=file][multiple]')).not.toBeNull(); // many files at once
    expect(el.querySelector('input[webkitdirectory]')).not.toBeNull(); // whole folders
  });

  // Settings shows ONLY the kind already picked in "What do you want to train?" + Change (owner 2026-11-20) — never the old list.
  it('"What to train" = one line (the picked kind) + Change; no Actor / Performance / Film look list', () => {
    tier = 'pro';
    act(() => root.render(<TrainingStudio />));
    const line = el.querySelector('[data-train-kind-line]')!;
    expect(line.textContent).toContain('Actor');
    expect(line.querySelector('button')?.textContent).toBe('+ New LoRA');
    expect(el.textContent).not.toContain('Performance transfer');
    expect(el.textContent).not.toContain('Film look');
    expect(el.querySelector('.trs-3col')?.children.length).toBe(3); // upload · clips and captions · settings + Train
  });

  it('a Music → picture run moves the clip size to 768×448 · 97; a size picked by hand stays (owner 2026-11-19)', () => {
    tier = 'pro';
    useTrainingStore.setState({ target: { kind: 'actor', entityId: 'e1', name: 'Ana' }, captioning: null,
      choices: { preset: 'actor', trigger: 'ANA_ST', length: 'normal', strength: 'normal' } });
    act(() => root.render(<TrainingStudio />));
    const button = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(t))!;
    act(() => button('Advanced').click());
    expect(el.textContent).toContain('1280×704 ▾');
    const pick = (preset: 'music' | 'actor') => act(() => useTrainingStore.getState().setChoices({ preset, voice: undefined, start_frame: undefined }));
    pick('music');
    expect(el.textContent).toContain('768×448 ▾');
    expect(el.textContent).toContain('97 · 4 s ▾');
    expect(bucketsOf(useTrainingStore.getState().choices)).toEqual([[768, 448, 97]]);
    pick('actor');
    expect(el.textContent).toContain('1280×704 ▾');
    act(() => useTrainingStore.getState().setChoices({ bucket: [960, 544, 121] })); // picked by hand
    pick('music');
    expect(bucketsOf(useTrainingStore.getState().choices)).toEqual([[960, 544, 121]]);
    expect(el.textContent).toContain('960×544 ▾');
  });

  const clip = (i: number, o: Record<string, unknown> = {}) => ({ id: `c${i}`, name: `orch${i}.mp4`, scene: 'Hall A', seconds: 5, hasVoice: false,
    people: null, caption: '', captionBy: 'person', reviewed: false, leftOut: false, heldOut: false, uploaded: true, storagePath: `p/orch${i}.mp4`, ...o });
  const btn = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(t));

  it('Caption all (AI): on when a clip has no words, off (with why) when every clip has words; no "coming next"', () => {
    tier = 'pro';
    useTrainingStore.setState({ target: { kind: 'actor', entityId: 'e1', name: 'Ana' }, captioning: null, clips: [clip(1), clip(2, { caption: 'T, mine' })] as never });
    act(() => root.render(<TrainingStudio />));
    expect(el.textContent).not.toContain('coming next');
    expect(btn('Caption all (AI)')?.disabled).toBe(false);
    act(() => useTrainingStore.setState({ clips: [clip(2, { caption: 'T, mine' })] as never }));
    expect(btn('Caption all (AI)')?.disabled).toBe(true);
    expect(btn('Caption all (AI)')?.title).toContain('already has words');
  });

  it('while captioning: "Captioning 3 of 120" + Stop; a failed clip shows its error', () => {
    tier = 'pro';
    useTrainingStore.setState({ target: { kind: 'actor', entityId: 'e1', name: 'Ana' }, captioning: { at: 3, total: 120, captioned: 2, failed: 0 }, clips: [clip(1, { captionError: 'Google AI error (429)' })] as never });
    act(() => root.render(<TrainingStudio />));
    expect(el.textContent).toContain('Captioning 3 of 120');
    expect(btn('Stop')).toBeTruthy();
    expect(btn('Caption all (AI)')).toBeUndefined();
    expect(el.textContent).toContain('Caption failed: Google AI error (429)');
    useTrainingStore.setState({ target: { kind: 'actor', entityId: 'e1', name: 'Ana' }, captioning: null });
  });

  it('Add direction uses the app\'s own text box: Cancel changes nothing, words go on every caption of the scene', async () => {
    tier = 'pro';
    useTrainingStore.setState({ target: { kind: 'actor', entityId: 'e1', name: 'Ana' }, captioning: null, clips: [clip(1, { caption: 'T, wide' }), clip(2, { caption: 'T, close', reviewed: true })] as never });
    act(() => root.render(<TrainingStudio />));
    typed = null;
    await act(async () => { btn('Add direction to the scene')!.click(); });
    expect(useTrainingStore.getState().clips.map((c) => c.caption)).toEqual(['T, wide', 'T, close']);
    typed = 'hopeful';
    await act(async () => { btn('Add direction to the scene')!.click(); });
    expect(useTrainingStore.getState().clips.map((c) => c.caption)).toEqual(['T, wide Direction: hopeful', 'T, close Direction: hopeful']);
    expect(useTrainingStore.getState().clips[1].reviewed).toBe(false);
  });
});
