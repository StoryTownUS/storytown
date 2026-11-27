'use client';
import { useSegments } from '@/stores/segment-store';
import { reconcileWithClips } from '@/lib/segments';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { installElectronShim } from './electron-runtime-shim';
import { VideoEditor } from '@ltx-editor/views/VideoEditor';
import { ProjectProvider } from '@ltx-editor/contexts/ProjectContext';
import { AppSettingsProvider } from '@ltx-editor/contexts/AppSettingsContext';
import { KeyboardShortcutsProvider } from '@ltx-editor/contexts/KeyboardShortcutsContext';
import type { Project } from '@ltx-editor/types/project-model';
import { useProjectStore } from '@/stores/project-store';
import { loadLtxProject, saveLtxProject, listLtxVersions, restoreLtxVersion, reconcileCloudMuybridgeCut, type TimelineVersion } from './ltx-persist';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { bell } from '@/stores/error-log-store';
import MuybridgeAutosave from './MuybridgeAutosave';
import { openProjectData } from '@/lib/project-data-store';

installElectronShim();

function blankProject(id: string): Project {
  const now = Date.now();
  return {
    version: 2, id, name: 'Muybridge', createdAt: now, updatedAt: now,
    bins: {}, assets: [],
    timelines: [{
      id: 'tl-1', name: 'Timeline', createdAt: now,
      tracks: [
        { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' },
        { id: 'track-a1', name: 'A1', muted: false, locked: false, sourcePatched: true, kind: 'audio' },
      ],
      clips: [], subtitles: [],
    }],
    activeTimelineId: 'tl-1',
  } as Project;
}

export default function LtxEditorMount({ centerContent }: { centerContent?: ReactNode } = {}) {
  // One LTX project per Story Town project, so each film keeps its own cut.
  const storyProjectId = useProjectStore(s => s.project?.id) ?? 'muybridge';

  // The saved cut is read from localStorage and its clips re-resolved, which is async —
  // so the editor waits for it. Mounting with a blank project first would let LTX's own
  // autosave fire and overwrite the very cut we're loading.
  // `loaded.pid` says WHICH film this cut belongs to. The editor only shows (and saves) when it
  // matches the open film, and it is rebuilt from scratch per film (key below): the editor keeps
  // its timeline inside itself, so reusing it across a switch saved the old film's timeline under
  // the new film's name — that is how Klotho First's cut was wiped (2026-10-21).
  const [loaded, setLoaded] = useState<{ pid: string; project: Project; n: number } | null>(null);
  const [reloadN, setReloadN] = useState(0);
  const [versions, setVersions] = useState<TimelineVersion[] | null>(null);
  // Segments belong to the same film (src/stores/segment-store.ts)
  const useSegmentProject = useSegments(s => s.useProject);
  // BIG SAVE (2026-11-13): the film's saved cut + shots live in IndexedDB (lib/project-data-store). Read them
  // into memory FIRST (and move an old localStorage copy over); only then does anything compare or read them.
  const [dataPid, setDataPid] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    void openProjectData(storyProjectId).then(ok => {
      // Unreadable (loud already): no editor, no shots — a blank one would save over the cut we couldn't read.
      if (off || !ok) return;
      // MUYB-CLOUD step 2: pull the cloud copy of the cut + shots down into this browser's saved copy
      // BEFORE anything reads it — `loadLtxProject` (next effect) and `useSegmentProject` (right below).
      reconcileCloudMuybridgeCut(storyProjectId, useProjectStore.getState().project?.muybridgeCut);
      useSegmentProject(storyProjectId);
      setDataPid(storyProjectId);
    });
    return () => { off = true; };
  }, [storyProjectId, useSegmentProject]);
  const loadedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (dataPid !== storyProjectId) return;
    let cancelled = false;
    loadedForRef.current = null;
    void loadLtxProject(storyProjectId).then(saved => {
      if (cancelled) return;
      const opened = saved ?? blankProject(storyProjectId);
      setLoaded({ pid: storyProjectId, project: opened, n: reloadN });
      loadedForRef.current = storyProjectId;
      // Authorship: what the editor opened is the baseline (opening is never a decision). Not after File → Earlier
      // Saves: putting an earlier cut back IS a decision, so its first save is compared with the cut before it.
      if (restoredRef.current) restoredRef.current = false;
      else window.dispatchEvent(new CustomEvent('st:muybridge-opened', { detail: { projectId: storyProjectId, cut: { project: opened }, segments: useSegments.getState().segments } }));
      // Owner 2026-11-14: opening the timeline is NOT a Bell notice (routine); a failed open stays loud below.
    }).catch(e => bell('Your timeline could not be opened.', 'error', e instanceof Error ? e.message : String(e), 'Timeline'));
    return () => { cancelled = true; };
  }, [storyProjectId, reloadN, dataPid]);

  const pendingRestoreRef = useRef<number | null>(null);
  const restoredRef = useRef(false);
  useEffect(() => {
    if (loaded || pendingRestoreRef.current == null) return;
    const at = pendingRestoreRef.current;
    pendingRestoreRef.current = null;
    loadedForRef.current = null;
    restoreLtxVersion(storyProjectId, at);
    restoredRef.current = true;
    setReloadN(n => n + 1);
  }, [loaded, storyProjectId]);

  // File → Earlier Saves… (the menu sends this event)
  useEffect(() => {
    const open = () => {
      const list = listLtxVersions(storyProjectId);
      if (!list.length) { bell('No earlier saves of this timeline yet.', 'info', undefined, 'Timeline'); return; }
      setVersions(list);
    };
    window.addEventListener('st:ltx-earlier-saves', open);
    return () => window.removeEventListener('st:ltx-earlier-saves', open);
  }, [storyProjectId]);

  const saveProject = useCallback((next: Project) => {
    // Ignore saves that arrive before the load settles — LTX autosaves on unmount too,
    // and an early empty save would wipe the stored cut.
    if (loadedForRef.current !== storyProjectId) return;
    // A save carrying another film's timeline is refused here and in saveLtxProject (identity guard).
    if (next.id && next.id !== storyProjectId && !(storyProjectId === 'muybridge')) {
      bell('A timeline from another project tried to save over this one — blocked.', 'error', `${next.id} → ${storyProjectId}`, 'Timeline');
      return;
    }
    if (!saveLtxProject(storyProjectId, next)) return;
    // Segments follow their clips (moved / trimmed / deleted in the editor)
    const tl = next.timelines.find(t => t.id === next.activeTimelineId) ?? next.timelines[0];
    if (tl) {
      const seg = useSegments.getState();
      const r = reconcileWithClips(seg.segments.filter(x => x.timelineId === tl.id), tl.clips, tl.tracks);
      const others = seg.segments.filter(x => x.timelineId !== tl.id);
      if (r.some((x, i) => x !== seg.segments.filter(y => y.timelineId === tl.id)[i])) seg.setAll([...others, ...r]);
    }
  }, [storyProjectId]);

  if (!loaded || loaded.pid !== storyProjectId) return null;
  const project = loaded.project;

  return (
    // Story Town: `.ltx-editor` is the theming scope (#32). The vendor UI is ~1500 zinc
    // utilities deep; rather than rewrite them, globals.css re-points --color-zinc-* inside
    // this scope, so LTX picks up Story Town's cool dark ramp with no vendor edits.
    <div className="ltx-editor contents">
    <AppSettingsProvider>
      <KeyboardShortcutsProvider>
        <ProjectProvider>
          <VideoEditor key={`${loaded.pid}:${loaded.n}`} currentProject={project} saveProject={saveProject}
            pendingRetakeUpdate={null} pendingIcLoraUpdate={null}
            centerContent={<>{centerContent}<MuybridgeAutosave projectId={storyProjectId} currentProject={project} /></>} />
        </ProjectProvider>
      </KeyboardShortcutsProvider>
    </AppSettingsProvider>
    <Dialog open={!!versions} onOpenChange={o => { if (!o) setVersions(null); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>Earlier Saves</DialogTitle></DialogHeader>
        <div className="flex flex-col text-sm">
          {(versions ?? []).map(v => (
            <button key={v.at} className="flex justify-between gap-6 rounded px-2 py-1.5 text-left hover:bg-muted"
              onClick={() => {
                // Close the editor FIRST (it saves what it shows as it closes), THEN put the earlier
                // save back — otherwise that closing save would land on top of the restored cut.
                setVersions(null);
                pendingRestoreRef.current = v.at;
                setLoaded(null);
              }}>
              <span>{new Date(v.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
              <span className="text-muted-foreground">{v.clips} clips</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
    </div>
  );
}
