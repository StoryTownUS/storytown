/* ═══════════════════════════════════════════════════════════════
   Segment store — the project's segments (src/lib/segments.ts), persisted per
   project next to the editor's saved cut (`st:segments:<projectId>`, in IndexedDB through
   lib/project-data-store — never localStorage, BIG SAVE 2026-11-13; LtxEditorMount opens it first).
   Shared by the timeline (placeholders, menus) and Muybridge (cards).
   Identity by id only. Every change saves; nothing is silently dropped.

   Selection (2026-10-21, t_134bc6b6): the dashed shot boxes are NOT clips, so the
   editor's clip selection can never hold them. Their selection lives HERE, by id,
   and is NEVER saved to disk (a selection is not part of the film).
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { create } from 'zustand';
import { keepMadeFrom, shotLetterTop, NO_LETTER_TOP, type Segment, type ShotLetterTop } from '@/lib/segments';
import { shotLengthRule } from '@/lib/shot-length-rule';
import { useToastStore } from '@/stores/toast-store';
import { markProjectHasWork, syncMuybridgeCut } from '@/stores/project-store';
import { getProjectData, setProjectData } from '@/lib/project-data-store';
import { useCardPanel } from '@/stores/card-panel-store';

const key = (projectId: string) => `st:segments:${projectId}`;
/* MUYB-CLOUD fix 3: the shots' OWN save clock, independent of the LTX cut's `savedAt` — written
   every time segments are saved HERE, read by `reconcileCloudMuybridgeCut` (ltx-persist.ts) to
   decide whether a cloud copy is actually newer than this browser's own shots, never piggybacked
   on the cut's clock (the two halves save at different times). */
const savedAtKey = (projectId: string) => `st:segments-saved-at:${projectId}`;

/** This browser's own shots-save clock (0 when nothing saved locally yet). */
export function localSegmentsSavedAt(projectId: string): number {
    if (typeof window === 'undefined' || !projectId) return 0;
    const raw = getProjectData(savedAtKey(projectId));
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) ? n : 0;
}

/* stable-shot-names: the highest shot letter ever given in this film, so a deleted shot's letter is never reused.
   ponytail: kept in this browser only (not in the cloud copy) — on another browser the top is the live shots' highest. */
const lettersKey = (projectId: string) => `st:shot-letters:${projectId}`;
function loadLetterTop(projectId: string): ShotLetterTop {
    if (typeof window === 'undefined' || !projectId) return NO_LETTER_TOP;
    try {
        const v = JSON.parse(getProjectData(lettersKey(projectId)) ?? 'null');
        return v && Number.isFinite(v.pic) && Number.isFinite(v.snd) ? { pic: v.pic, snd: v.snd } : NO_LETTER_TOP;
    } catch (e) {
        console.error('[segments] could not read the shot letters', e);
        return NO_LETTER_TOP;
    }
}

function load(projectId: string): Segment[] {
    if (typeof window === 'undefined' || !projectId) return [];
    try {
        const raw = getProjectData(key(projectId));
        const v = raw ? JSON.parse(raw) : [];
        return Array.isArray(v) ? v.filter((s) => s && typeof s.id === 'string') : [];
    } catch (e) {
        console.error('[segments] could not read saved segments', e);
        return [];
    }
}

function save(projectId: string, segments: Segment[]) {
    if (typeof window === 'undefined' || !projectId) return;
    // A failed IndexedDB write is reported by project-data-store (Bell + the header's save indicator).
    try {
        setProjectData(key(projectId), () => JSON.stringify(segments));   // text once per flush, not per commit
        // MUYB-CLOUD fix 3: stamp THIS save's own clock before telling project-store about it —
        // same pattern saveLtxProject uses for the cut's `savedAt`.
        const segmentsSavedAt = Date.now();
        setProjectData(savedAtKey(projectId), String(segmentsSavedAt));
        // MUYB-CLOUD step 1: ≥1 shot counts as real work (same choke point ltx-persist uses for
        // the cut's own clip count) — tells project-store so the project is no longer an unsaved blank.
        if (segments.length > 0) markProjectHasWork(projectId, segments.length, 'shots'); // shots, never the clip count
        // MUYB-CLOUD step 2: the shot list travels with the project (project_data), not just this
        // browser's localStorage. ltx-persist.ts's saveLtxProject supplies the `cut` half.
        syncMuybridgeCut(projectId, { segments, segmentsSavedAt });
    } catch (e) {
        // Loud: a failed save must not look like success.
        console.error('[segments] could not save segments', e);
        useToastStore.getState().showToast(`Could not save your shots: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
}

/** How a `select()` call combines its ids with the current selection. */
export type SegmentSelectMode = 'replace' | 'add' | 'toggle';

interface SegmentState {
    projectId: string;
    segments: Segment[];
    /** which segment's card is open in Muybridge */
    openId: string | null;
    /** Selected shot BOXES on the timeline (ids of segments). Never persisted. */
    selectedIds: string[];
    /** stable-shot-names: highest shot letter ever given (pass to `nameShots`). */
    letterTop: ShotLetterTop;
    useProject: (projectId: string) => void;
    add: (...segs: Segment[]) => void;
    update: (id: string, patch: Partial<Segment>) => void;
    replace: (id: string, segs: Segment[]) => void;
    remove: (id: string) => void;
    setAll: (segs: Segment[]) => void;
    open: (id: string | null) => void;
    /** Select shot boxes by id. 'toggle' removes an id that is already selected. */
    select: (ids: readonly string[], mode?: SegmentSelectMode) => void;
    clearSelection: () => void;
}

/* LENGTH LOCK (owner 2026-11-13): a shot can only be a length its engine really makes. The rule (video-cell
   `lockedLength`) is registered by the module that knows the engines — this store stays registry-free. Every
   `update` that changes a shot's engine, kind or length goes through it: the shot is SET to the nearest allowed
   length in the same write, and the notice is said once (toast) and kept for the AD (`takeLengthNotice`). */
const lengthNotices = new Map<string, string>();
export { setShotLengthRule } from '@/lib/shot-length-rule'; // the holder is server-safe (S3-24)
/** Apply the length lock to this shot NOW (the runner, before a make): the same write + notice as an engine change. */
export function lockShotLength(id: string): void {
    const s = useSegments.getState().segments.find((x) => x.id === id);
    if (s) useSegments.getState().update(id, { duration: s.duration });
}
/** The length this shot WOULD be locked to at `duration` — no write, no notice (a shot box edge drag asks this per
 *  mouse move so the box only ever shows a length its engine makes; the drop's `update` then says nothing new). */
export function lockedDurationOf(seg: Segment, duration: number): number {
    return shotLengthRule()?.({ ...seg, duration }, useSegments.getState().segments)?.seconds ?? duration;
}
/** The last length-lock notice for this shot (then forgotten) — an AD tool appends it to its result. */
export function takeLengthNotice(id: string): string {
    const w = lengthNotices.get(id) ?? '';
    lengthNotices.delete(id);
    return w;
}
/* KR3-7 (Klotho 2026-11-17: one send = 43 Bell lines): a batch (sendShotsToTimeline) holds the per-shot notices and
   says ONE info line for the real changes when it ends — "3 shots set to 6 s — MiniMax H3 Max makes 6 s, not 5". */
let held: Array<{ from: number; to: number; maker: string }> | null = null;
/** Hold length notices until the returned `release()`; it posts at most ONE Bell line (info) and returns it ('' = none). */
export function holdLengthNotices(): () => string {
    const mine: Array<{ from: number; to: number; maker: string }> = [];
    held = mine;
    return () => {
        if (held === mine) held = null;
        const line = lengthBatchLine(mine);
        if (line) useToastStore.getState().showToast(line, 'info');
        return line;
    };
}
/** The one line for a batch of length changes, grouped by engine + new length. Pure. */
export function lengthBatchLine(changes: ReadonlyArray<{ from: number; to: number; maker: string }>): string {
    const groups = new Map<string, { to: number; maker: string; n: number; from: Set<number> }>();
    for (const c of changes) {
        const k = `${c.maker}|${c.to}`;
        const g = groups.get(k) ?? { to: c.to, maker: c.maker, n: 0, from: new Set<number>() };
        g.n++; g.from.add(+c.from.toFixed(2));
        groups.set(k, g);
    }
    return [...groups.values()].map((g) => `${g.n} shot${g.n === 1 ? '' : 's'} set to ${g.to} s — ${g.maker} makes ${g.to} s, not ${[...g.from].join(' or ')}`).join('; ') + (groups.size ? '.' : '');
}
const LOCK_FIELDS = ['modelPick', 'job', 'duration'] as const;
function lockLength(s: Segment, patch: Partial<Segment>, all: readonly Segment[]): Segment {
    // A take's own measured length (`clipId` written with it) is the film, not an ask — never snapped.
    const lengthRule = shotLengthRule();
    if (!lengthRule || patch.clipId != null || !LOCK_FIELDS.some((k) => k in patch)) return s;
    const r = lengthRule(s, all);
    if (!r) return s;
    lengthNotices.set(s.id, r.words);
    if (held) held.push({ from: s.duration, to: r.seconds, maker: r.maker ?? 'Its engine' });
    else useToastStore.getState().showToast(r.words, 'info');
    return { ...s, duration: r.seconds, durationAuto: false };
}

/** open-speed (2026-11-13): a shot by id in O(1) — one id map per `segments` array (the store replaces the array on
 *  every write, so the map is built once per write, not once per card per write). For per-card selectors:
 *  `useSegments(s => segmentById(s.segments, id))` instead of `s.segments.find(...)` (1000 cards × 1000 shots). */
const _byIdCache = new WeakMap<readonly Segment[], Map<string, Segment>>();
export function segmentById(list: readonly Segment[], id: string | null | undefined): Segment | undefined {
    if (!id) return undefined;
    let m = _byIdCache.get(list);
    if (!m) { m = new Map(list.map(x => [x.id, x])); _byIdCache.set(list, m); }
    return m.get(id);
}

export const useSegments = create<SegmentState>((set, get) => {
    const commit = (next: Segment[]) => {
        const { projectId, letterTop } = get();
        // stable-shot-names: a copy / split piece carries its parent's letter — only one shot keeps it (the one already
        // here, else the oldest); the other gets its own next letter on the canvas pass.
        const had = new Set(get().segments.map((s) => s.id));
        const keeper = new Map<string, Segment>();
        for (const s of next) {
            if (!s.shotLetter) continue;
            const k = keeper.get(s.shotLetter);
            if (!k || (!had.has(k.id) && (had.has(s.id) || s.createdAt < k.createdAt))) keeper.set(s.shotLetter, s);
        }
        const segments = next.map((s) => (s.shotLetter && keeper.get(s.shotLetter) !== s ? { ...s, shotLetter: undefined } : s));
        const top = shotLetterTop(segments, letterTop);
        if (top.pic !== letterTop.pic || top.snd !== letterTop.snd) {
            set({ letterTop: top });
            if (typeof window !== 'undefined' && projectId) setProjectData(lettersKey(projectId), () => JSON.stringify(top));
        }
        set({ segments }); save(projectId, segments);
    };
    return {
        projectId: '',
        segments: [],
        openId: null,
        selectedIds: [],
        letterTop: NO_LETTER_TOP,
        useProject: (projectId) => {
            if (projectId === get().projectId) return;
            // A selection belongs to the film you were looking at, never the next one.
            const segments = load(projectId);
            set({ projectId, segments, openId: null, selectedIds: [], letterTop: shotLetterTop(segments, loadLetterTop(projectId)) });
        },
        add: (...segs) => { const all = [...get().segments, ...segs]; commit(all.map((s) => (segs.includes(s) ? lockLength(s, s, all) : s))); },
        update: (id, patch) => {
            const cur = get().segments;
            commit(cur.map((s) => (s.id === id ? lockLength(keepMadeFrom(s, { ...s, ...patch, updatedAt: Date.now() }), patch, cur) : s)));
        },
        replace: (id, segs) => {
            const cur = get().segments;
            const i = cur.findIndex((s) => s.id === id);
            if (i < 0) return;
            commit([...cur.slice(0, i), ...segs, ...cur.slice(i + 1)]);
        },
        remove: (id) => {
            commit(get().segments.filter((s) => s.id !== id));
            const next: Partial<SegmentState> = {};
            if (get().openId === id) next.openId = null;
            if (get().selectedIds.includes(id)) next.selectedIds = get().selectedIds.filter((x) => x !== id);
            if (Object.keys(next).length) set(next);
        },
        setAll: (segs) => {
            // Keep the selection honest: a segment that no longer exists can't stay selected.
            const alive = new Set(segs.map((s) => s.id));
            set({ selectedIds: get().selectedIds.filter((id) => alive.has(id)) });
            commit(segs);
        },
        // Opening a shot = Properties shows it AND opens (job list, timeline, the AD's showShot — card-panel-store).
        // A canvas SELECT only follows: it writes `openId` directly (MuybridgeNodeGraph onSelectionChange).
        open: (id) => { set({ openId: id }); if (id) useCardPanel.getState().show({ id: `segment-${id}`, type: 'segmentNode' }, true); },
        select: (ids, mode = 'replace') => {
            const picking = ids.filter((id) => typeof id === 'string' && id.length > 0);
            if (mode === 'replace') { set({ selectedIds: [...new Set(picking)] }); return; }
            const cur = new Set(get().selectedIds);
            if (mode === 'add') { for (const id of picking) cur.add(id); }
            else { for (const id of picking) { if (cur.has(id)) cur.delete(id); else cur.add(id); } }
            set({ selectedIds: [...cur] });
        },
        clearSelection: () => { if (get().selectedIds.length) set({ selectedIds: [] }); },
    };
});

export const segmentStorageKey = key;
export const segmentsSavedAtKey = savedAtKey;
