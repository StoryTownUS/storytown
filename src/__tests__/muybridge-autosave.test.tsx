// @vitest-environment jsdom
/* P0 t_91bac5a7 — regression tests for the durable Muybridge save.

   Root cause: LTX's own autosave debounce (VideoEditor.tsx) cancels its pending save on
   every editorModel change, so a user who edits continuously never pauses the 500 ms the
   debounce needs → nothing is written for the whole session, and a tab killed by memory
   pressure never runs the unmount save either. Fix: MuybridgeAutosave, mounted inside the
   LTX provider, guarantees a save (max-wait heartbeat + teardown hooks) and never lets a
   blank overwrite a stored cut.
*/
import { describe, it, expect, vi } from 'vitest';
import { getProjectData, __resetProjectData } from '@/lib/project-data-store';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

vi.mock('@/lib/media-url-cache', () => ({ resolveMediaUrls: async () => new Map() }));

import LtxEditorMount from '@/components/vpb/ltx/LtxEditorMount';
import { wouldBlankStoredCut, projectFingerprint, MAX_WAIT_MS } from '@/components/vpb/ltx/MuybridgeAutosave';
import { useProjectStore } from '@/stores/project-store';
import { useEditorActions } from '@ltx-editor/views/editor/editor-store';
import type { Project } from '@ltx-editor/types/project-model';

const flush = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const grabbed: { actions?: ReturnType<typeof useEditorActions> } = {};
function Probe() { grabbed.actions = useEditorActions(); return null; }
const clipsAt = (k: string) => {
  const raw = getProjectData(k); if (!raw) return -1;
  return JSON.parse(raw).project.timelines.flatMap((t: { clips: unknown[] }) => t.clips).length;
};
const proj = (clips: number): Project => ({
  version: 2, id: 'p', name: 'x', createdAt: 0, updatedAt: 0, bins: {}, assets: [],
  timelines: [{ id: 'tl-1', name: 'T', createdAt: 0, tracks: [], subtitles: [],
    clips: Array.from({ length: clips }, (_, i) => ({
      id: `c${i}`, trackIndex: 0, startTime: i * 2, duration: 2, trimStart: 0, trimEnd: 0, speed: 1,
    })) }],
  activeTimelineId: 'tl-1',
} as unknown as Project);

describe('Muybridge durable autosave (P0 t_91bac5a7)', () => {
  // DETERMINISM (was timing-fragile, t_8f49a159): this burst used to run on REAL timers —
  // 20 edits * 200 ms + a 150 ms warm-up = 4.15 s of awaited wall-clock delay, while the
  // heartbeat interval (MAX_WAIT_MS = 5 000 ms) only fires 5 s after mount. The test could
  // ONLY pass if incidental per-iteration overhead (microtask/act/render cost, CPU load)
  // happened to push real elapsed time past 5 s before the loop ended — true under a busy
  // full suite run, false running this file alone on a quiet CPU. That is a timing-fragile
  // test, not a product regression: a real user who keeps editing for 5 s+ straight DOES get
  // a heartbeat save every time. Fixed with fake timers: we advance SIMULATED time by exactly
  // enough to guarantee at least one heartbeat lands inside the burst, with margin, regardless
  // of real wall-clock speed — deterministic AND fast (fake timers advance instantly).
  it('a cut is written to localStorage WHILE the user edits without pausing', { timeout: 40000 }, async () => {
    vi.useFakeTimers();
    try {
      useProjectStore.setState({ project: { id: 'proj-F' } as never });
      localStorage.clear(); await __resetProjectData();
      const c = document.createElement('div'); document.body.appendChild(c);
      const root = createRoot(c);
      await act(async () => {
        root.render(React.createElement(LtxEditorMount, { centerContent: React.createElement(Probe) }));
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(150); });

      // Steady cutting — an edit every 200 ms, never a 500 ms pause (the old debounce would
      // write NOTHING for this entire burst; that is the bug this test guards). Run enough
      // iterations that the simulated elapsed time clears MAX_WAIT_MS with real margin, so the
      // heartbeat is GUARANTEED to fire mid-burst — never a race against real overhead.
      const STEP_MS = 200;
      const MARGIN_MS = 1000;
      const iterations = Math.ceil((MAX_WAIT_MS + MARGIN_MS - 150) / STEP_MS);
      const seen: number[] = [];
      for (let i = 0; i < iterations; i++) {
        await act(async () => {
          grabbed.actions!.insertAssetsToTimeline({
            assets: [{ id: `f-${i}`, type: 'video', path: `https://x/${i}.mov`,
              prompt: `shot ${i}`, resolution: '1920x1080', duration: 2, createdAt: Date.now() } as never],
            trackIndex: 0,
          });
        });
        await act(async () => { await vi.advanceTimersByTimeAsync(STEP_MS); });
        seen.push(clipsAt('st:ltx-project:proj-F'));
      }
      // The heartbeat must have written real clips before the burst ended.
      expect(seen.some((n) => n > 0)).toBe(true);
      expect(clipsAt('st:ltx-project:proj-F')).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  // Regression for the review's blocking flaw: hand-cutting is mostly TRIMS and MOVES, which
  // change NO count. The save fingerprint must therefore capture clip GEOMETRY — a count-only
  // fingerprint would early-return on the heartbeat and the trim would never reach disk.
  it('the save fingerprint changes on a TRIM even though no count changed', () => {
    const base = proj(3);
    const before = projectFingerprint(base);

    // Same clip COUNT, same timeline/track counts — a pure geometry edit (resizeClip on the
    // start edge lowers duration and raises trimStart).
    const trimmed = JSON.parse(JSON.stringify(base)) as Project;
    const clip = trimmed.timelines[0].clips[0] as unknown as Record<string, unknown>;
    clip.duration = (clip.duration as number) - 1.5;
    clip.trimStart = (clip.trimStart as number) + 1.5;
    clip.startTime = (clip.startTime as number) + 1.5;

    expect(projectFingerprint(trimmed)).not.toBe(before);   // geometry edit ⇒ new key ⇒ a save lands
    expect(projectFingerprint(JSON.parse(JSON.stringify(base)))).toBe(before);   // no-op ⇒ same key
  });

  it('a MOVE (track change, no count change) also changes the fingerprint', () => {
    const base = proj(2);
    const moved = JSON.parse(JSON.stringify(base)) as Project;
    (moved.timelines[0].clips[0] as unknown as Record<string, unknown>).trackIndex = 3;
    expect(projectFingerprint(moved)).not.toBe(projectFingerprint(base));
  });

  // NOTE: the live-editor TRIM test lives in its own file (muybridge-autosave-trim.test.tsx)
  // because LtxEditorMount's editor store is a single shared singleton per module registry —
  // mounting twice inside one file lets the first test's model leak into the second's read.

  it('the guard refuses to overwrite a stored cut with a blank', async () => {
    localStorage.setItem('st:ltx-project:p', JSON.stringify({
      project: { timelines: [{ id: 'tl-1', clips: [{ id: 'c1' }] }] },
    }));
    expect(wouldBlankStoredCut('p', proj(0))).toBe(true);    // blank vs stored cut → refuse
    expect(wouldBlankStoredCut('p', proj(3))).toBe(false);   // a real cut → allowed
    localStorage.clear(); await __resetProjectData();
    expect(wouldBlankStoredCut('p', proj(0))).toBe(false);   // nothing stored → allowed
  });

  it('an unreadable store warns loudly instead of failing silently', async () => {
    localStorage.setItem('st:ltx-project:bad', '{ not json');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Unreadable store: guard can't tell → allows the save, but must say so.
    expect(wouldBlankStoredCut('bad', proj(0))).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    localStorage.clear(); await __resetProjectData();
  });

  it('the heartbeat interval is real and bounded', () => {
    expect(MAX_WAIT_MS).toBeGreaterThan(0);
    expect(MAX_WAIT_MS).toBeLessThanOrEqual(10_000);
  });
});
