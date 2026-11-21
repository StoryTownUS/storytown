'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — the durable save for the Muybridge cut (P0 t_91bac5a7).

   WHY THIS EXISTS. LTX's own autosave (VideoEditor.tsx) is a debounce whose cleanup
   CANCELS the pending save on every editorModel change:

       const t = setTimeout(save, 500)
       return () => clearTimeout(t)          // ← runs on every change

   So a save only lands if the user pauses editing for a full 500 ms. Someone hand-cutting
   for hours (drag, trim, drag) never pauses that long → NOTHING is written for the whole
   session. The only other save is the unmount effect, and a tab killed by memory pressure
   never unmounts. The user's cut therefore died with the tab, leaving the blank shell LTX
   wrote at mount. Verified: 12 edits @200 ms → 0 saves; first save only after editing stops.

   We do not edit the vendor fork for this (it must stay re-pullable). Instead this bridge
   component sits INSIDE the LTX editor provider and guarantees a save:

     • on a max-wait interval (never starved, however long the user keeps cutting),
     • whenever the model actually changed since the last write,
     • on pagehide / visibilitychange — the tab being torn down, which unmount misses.

   And, per the task's guard, it will NEVER overwrite a stored cut that has clips with a
   blank/empty one: an empty model is only written when there is nothing stored to protect.
   ═══════════════════════════════════════════════════════════════ */
import { useEffect, useRef } from 'react';
import { useEditorGetState } from '@ltx-editor/views/editor/editor-store';
import { updatedProject } from '@ltx-editor/views/editor/editor-project-bridging';
import type { Project } from '@ltx-editor/types/project-model';
import { saveLtxProject } from './ltx-persist';
import { getProjectData } from '@/lib/project-data-store';
import { beforeADWorkEnds } from '@/lib/assistant-director/ad-recorder';

/** Longest the editor may go without a durable save while the user keeps working. */
export const MAX_WAIT_MS = 5_000;

const clipCount = (p: Project): number =>
  (p.timelines ?? []).reduce((n, t) => n + (t.clips?.length ?? 0), 0);

/**
 * Identity of the *content* we last wrote. It MUST capture clip GEOMETRY, not just counts:
 * hand-cutting is mostly TRIMS and MOVES, and a trim changes no count at all — a count-only
 * fingerprint would early-return on the heartbeat and the trim the user just made would
 * never reach disk (the exact loss this task is about). Per clip we keep id/track + the real
 * LTX geometry (startTime, duration, trimStart, trimEnd, speed) — a trim moves those with no
 * count change — plus the asset ids and active timeline.
 */
export function projectFingerprint(p: Project): string {
  return JSON.stringify({
    a: (p.assets ?? []).map((x) => (x as { id?: string })?.id ?? null),
    at: p.activeTimelineId ?? null,
    t: (p.timelines ?? []).map((t) => [
      t.id,
      (t.tracks ?? []).map((tr) => (tr as { id?: string })?.id ?? null),
      (t.clips ?? []).map((c) => {
        // Real LTX clip geometry (see timelineClipSchema): a TRIM moves startTime/duration/
        // trimStart/trimEnd with NO count change, so every one of these must be in the key.
        const k = c as unknown as Record<string, unknown>;
        return [
          k.id ?? null, k.trackIndex ?? null,
          k.startTime ?? null, k.duration ?? null,
          k.trimStart ?? null, k.trimEnd ?? null, k.speed ?? null,
        ];
      }),
    ]),
  });
}

/** True when `next` would throw away a stored cut: the stored project has clips and `next` does not. */
export function wouldBlankStoredCut(projectId: string, next: Project): boolean {
  if (clipCount(next) > 0) return false;
  try {
    const raw = getProjectData(`st:ltx-project:${projectId}`);
    if (!raw) return false;
    const saved = JSON.parse(raw) as { project?: { timelines?: Array<{ clips?: unknown[] }> } };
    const storedClips = (saved?.project?.timelines ?? []).reduce((n, t) => n + (t.clips?.length ?? 0), 0);
    return storedClips > 0;
  } catch (err) {
    // Unreadable store: don't pretend we know better — but say so loudly (a silent
    // catch here would hide exactly the kind of persistence failure this guard exists for).
    console.warn('[MuybridgeAutosave] could not read stored project; allowing save', err);
    return false;
  }
}

export default function MuybridgeAutosave({
  projectId, currentProject,
}: { projectId: string; currentProject: Project }) {
  const getState = useEditorGetState();
  // Keep the project prop fresh without re-arming the interval.
  const projectRef = useRef(currentProject);
  projectRef.current = currentProject;
  // A stable identity for "what we last wrote", so we can tell a real change from a no-op.
  const lastWrittenRef = useRef<string | null>(null);

  // The whole cut as last written by `flush(true)` (volume, colour, effects… aren't in the geometry fingerprint).
  const lastWholeRef = useRef<string | null>(null);

  useEffect(() => {
    const flush = (whole = false) => {
      const state = getState();
      const model = state?.editorModel;
      if (!model) return;
      const next = updatedProject(projectRef.current, model);
      // Geometry-aware identity: a trim or a move must count as a change (see projectFingerprint).
      const fingerprint = projectFingerprint(next);
      const all = whole ? JSON.stringify([next.timelines, next.assets]) : null;
      if (fingerprint === lastWrittenRef.current && (!whole || all === lastWholeRef.current)) return;
      // THE GUARD (task acceptance): never let a blank overwrite a stored cut.
      if (wouldBlankStoredCut(projectId, next)) return;
      saveLtxProject(projectId, next);
      lastWrittenRef.current = fingerprint;
      if (all) lastWholeRef.current = all;
    };
    // The AD's timeline edits: save BEFORE its tool run ends, so the authorship record says the AD made them
    // (the editor's own save is debounced 500 ms and would land after — recorded as "you").
    const offAd = beforeADWorkEnds(() => flush(true));

    // Max-wait heartbeat: fires whether or not the user ever pauses. This is the fix for the
    // starved debounce — a save lands every MAX_WAIT_MS of continuous editing, at worst.
    const interval = window.setInterval(() => flush(), MAX_WAIT_MS);

    // The tab is being torn down (reload, close, or an OS memory kill). Save NOW — unmount
    // may never run.
    const onHide = () => flush();
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onHide);
    document.addEventListener('visibilitychange', onHide);

    return () => {
      offAd();
      window.clearInterval(interval);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onHide);
      document.removeEventListener('visibilitychange', onHide);
      flush();   // last-chance save on a clean unmount
    };
  }, [getState, projectId]);

  return null;
}
