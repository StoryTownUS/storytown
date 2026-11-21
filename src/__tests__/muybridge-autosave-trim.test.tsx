// @vitest-environment jsdom
/* P0 t_91bac5a7 — the LIVE-EDITOR half of the trim regression.

   Review blocker (glmdev): hand-cutting is mostly TRIMS and MOVES, which change NO count, so a
   count-only save fingerprint would early-return on the heartbeat and the trim would never
   reach disk. This file drives the real LTX editor (mount → insert a clip → resizeClip) and
   asserts the trimmed geometry is on disk even though nothing was added.

   It lives in its OWN file: LtxEditorMount's editor store is a single shared singleton per
   module registry, so mounting a second editor inside the same file lets the first test's
   model leak into the second's read (seen: 40 clips from a prior burst under the new key).
*/
import { describe, it, expect, vi } from 'vitest';
import { getProjectData, __resetProjectData } from '@/lib/project-data-store';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

vi.mock('@/lib/media-url-cache', () => ({ resolveMediaUrls: async () => new Map() }));

import LtxEditorMount from '@/components/vpb/ltx/LtxEditorMount';
import { MAX_WAIT_MS } from '@/components/vpb/ltx/MuybridgeAutosave';
import { useProjectStore } from '@/stores/project-store';
import { useEditorActions } from '@ltx-editor/views/editor/editor-store';

const flush = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const grabbed: { actions?: ReturnType<typeof useEditorActions> } = {};
function Probe() { grabbed.actions = useEditorActions(); return null; }

interface DBClip { id: string; duration: number; trimStart: number; startTime: number }

describe('Muybridge autosave — live editor TRIM (P0 t_91bac5a7)', () => {
  it('a TRIM with no count change reaches localStorage via the heartbeat', { timeout: 40000 }, async () => {
    useProjectStore.setState({ project: { id: 'proj-TRIM' } as never });
    localStorage.clear(); await __resetProjectData();
    const c = document.createElement('div'); document.body.appendChild(c);
    const root = createRoot(c);
    await act(async () => {
      root.render(React.createElement(LtxEditorMount, { centerContent: React.createElement(Probe) }));
    });
    await flush(150);

    await act(async () => {
      grabbed.actions!.insertAssetsToTimeline({
        assets: [{ id: 'f-t', type: 'video', path: 'https://x/t.mov',
          prompt: 'shot', resolution: '1920x1080', duration: 10, createdAt: Date.now() } as never],
        trackIndex: 0,
      });
    });
    // Wait out one heartbeat so the inserted clip itself is durable before we look for it.
    await flush(MAX_WAIT_MS + 500);

    const readClips = (): DBClip[] => {
      const raw = getProjectData('st:ltx-project:proj-TRIM') as string;
      return JSON.parse(raw).project.timelines.flatMap((t: { clips: DBClip[] }) => t.clips);
    };
    const clipId = readClips()[0].id;
    const before = readClips().find((k) => k.id === clipId) as DBClip;
    const clipCountBefore = readClips().length;

    // Hand-cut for ~7 s: a TRIM every 200 ms with never a 500 ms pause. The vendor debounce is
    // starved the whole time, so ONLY the 5 s heartbeat can land a save — which is exactly the
    // real-world case where the old code lost the cut. Each trim changes duration/trimStart
    // (geometry) but NEVER the clip count, so a count-only fingerprint would early-return here
    // and the stored geometry would stay frozen at `before`.
    const durAtStart = before.duration;
    const sawGeometryDuringBurst = new Set<string>();
    for (let i = 0; i < 35; i++) {
      await act(async () => { grabbed.actions!.resizeClip({ clipId, edge: 'start', deltaTime: 0.1 } as never); });
      await flush(200);
      const live = readClips().find((k) => k.id === clipId) as DBClip;
      if (live && live.duration !== durAtStart) sawGeometryDuringBurst.add(`${live.duration}`);
    }

    // A geometry-only change DID reach disk while the burst was still running.
    expect(sawGeometryDuringBurst.size).toBeGreaterThan(0);
    const after = readClips();
    const trimmed = after.find((k) => k.id === clipId) as DBClip;
    expect(after.length).toBe(clipCountBefore);              // NO count changed
    expect(trimmed.duration).not.toBe(durAtStart);           // geometry IS on disk
    expect(trimmed.duration).not.toBe(before.duration);
    // No explicit unmount: a vendor context's subscription does not return a valid cleanup in
    // jsdom, and this file owns its module registry, so vitest tears the tree down itself.
    void root;
  });
});
