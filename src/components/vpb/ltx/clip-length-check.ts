// LENGTH = FILE (owner 2026-11-13) — the Story Town side of the clip length lock.
//  1. MEASURE ONCE: a video / sound clip whose shown take has no recorded length gets it read from the file
//     (`probeMedia`, the app's own measure) and written onto that take (or the asset) — no undo step, it is a fact.
//     Until it is known the clip can only be shortened (`selectClipMaxDurationFromAssets` answers its own length).
//  2. REPAIR ONCE: a clip already longer than its file (live "AD Full Run": Shot B 10.5 s on a 4.2 s file) is
//     shortened to the file — never deleted, never moved — in ONE undo step, one plain Bell line per clip; the shot
//     box follows on the next save (`reconcileWithClips`, by clip id). An undone repair is never redone.
//  3. SQUISHED SOUND (owner 2026-11-13): a shot's linked same-file sound clip squished to the 0.5 s minimum (live
//     Shot B: video 6.12 s, sound 0.5 s → the start edge could not move) gets its video's range back — same undo
//     step as 2, one plain Bell line, never deleted. "Trimmed alone" is NOT recorded anywhere, so only the squish
//     signature is repaired (exactly 0.5 s, starts with its video): `refitSquishedLinkedSound` (clip-length.ts).
import { useEffect, useRef } from 'react';
import { useEditorGetState, useEditorStore, useEditorStoreSetStateWithHistory, useEditorStoreSetStateWithoutHistory } from '@ltx-editor/views/editor/editor-store';
import { selectActiveTimeline, selectAssets, selectClipPathFromAssets, selectLiveAssetForClipFromAssets, clipFileSeconds } from '@ltx-editor/views/editor/editor-selectors';
import { setTimelineClips } from '@ltx-editor/views/editor/editor-actions';
import { fitClipsToFiles, isLengthLockedClip, refitSquishedLinkedSound, type ShortenedClip } from '@ltx-editor/views/editor/clip-length';
import type { EditorState } from '@ltx-editor/views/editor/editor-state';
import type { Asset, AssetTake, TimelineClip } from '@ltx-editor/types/project-model';
import { pathToFileUrl } from '@ltx-editor/lib/file-url';
import { probeMedia } from './clip-ai';
import { sourceSizeOf } from './source-size';
import { bell } from '@/stores/error-log-store';
import { useSegments } from '@/stores/segment-store';
import { shotName } from '@/lib/assistant-director/ad-plain-names';

/** Pure: write a measured file length (and, SOURCE-SIZE TRUTH, its measured pixels) onto the take the clip SHOWS (or
 *  the asset when it has no takes) — by id, in `editorModel.assets` and in any clip-only `clip.asset` copy. */
export function recordFileSeconds(state: EditorState, clipId: string, seconds: number | undefined, size?: { width?: number; height?: number }): EditorState {
    const tl = selectActiveTimeline(state);
    const clip = tl?.clips.find((c) => c.id === clipId);
    const px = size?.width && size.height ? { width: size.width, height: size.height } : {};
    if (!clip || (!(seconds && seconds > 0) && !px.width)) return state;
    const len = seconds && seconds > 0 ? { duration: seconds } : {};
    const live = selectLiveAssetForClipFromAssets(selectAssets(state), clip);
    if (!live) return state;
    const idx = live.takes?.length ? Math.max(0, Math.min(clip.takeIndex ?? live.activeTakeIndex ?? 0, live.takes.length - 1)) : -1;
    const stamp = (a: Asset): Asset => idx < 0
        ? { ...a, ...len, ...(a.width && a.height ? {} : px) }
        : { ...a, takes: (a.takes ?? []).map((t, i) => (i === idx ? { ...t, ...len, ...(t.width && t.height ? {} : px) } : t)) };
    const id = live.id;
    return {
        ...state,
        editorModel: {
            ...state.editorModel,
            assets: state.editorModel.assets.map((a) => (a.id === id ? stamp(a) : a)),
            timelines: state.editorModel.timelines.map((t) => ({
                ...t,
                clips: t.clips.map((c) => (c.asset && c.asset.id === id ? { ...c, asset: stamp(c.asset) } : c)),
            })),
        },
    };
}

/** SOURCE-SIZE TRUTH: write a take's measured pixels onto THAT take (by asset id + take index; -1 = the takeless asset),
 *  in `editorModel.assets` and any clip-only `clip.asset` copy. A take that already has its size keeps it. Pure. */
export function recordTakeSize(state: EditorState, assetId: string, takeIndex: number, s: { w: number; h: number }): EditorState {
    const px = { width: s.w, height: s.h };
    const stamp = (a: Asset): Asset => takeIndex < 0
        ? (a.width && a.height ? a : { ...a, ...px })
        : { ...a, takes: (a.takes ?? []).map((t, i) => (i === takeIndex && !(t.width && t.height) ? { ...t, ...px } : t)) };
    return {
        ...state,
        editorModel: {
            ...state.editorModel,
            assets: state.editorModel.assets.map((a) => (a.id === assetId ? stamp(a) : a)),
            timelines: state.editorModel.timelines.map((t) => ({ ...t, clips: t.clips.map((c) => (c.asset && c.asset.id === assetId ? { ...c, asset: stamp(c.asset) } : c)) })),
        },
    };
}

/** take-recipe: rewrite ONE take (by asset id + its file path — identity by file, never position) in `editorModel.assets`
 *  and any clip-only `clip.asset` copy. A take no longer there is left alone. Pure. */
export function recordTakeByPath(state: EditorState, assetId: string, path: string, patch: (t: AssetTake) => AssetTake): EditorState {
    const stamp = (a: Asset): Asset => (a.takes?.some((t) => t.path === path) ? { ...a, takes: a.takes.map((t) => (t.path === path ? patch(t) : t)) } : a);
    return {
        ...state,
        editorModel: {
            ...state.editorModel,
            assets: state.editorModel.assets.map((a) => (a.id === assetId ? stamp(a) : a)),
            timelines: state.editorModel.timelines.map((t) => ({ ...t, clips: t.clips.map((c) => (c.asset && c.asset.id === assetId ? { ...c, asset: stamp(c.asset) } : c)) })),
        },
    };
}

/** The plain Bell line for one squished sound clip given its video's length back. */
/** The shown take's measured pixels (source-size `sourceSizeOf`), null = not measured yet. */
function shownTakeSize(assets: Asset[], c: TimelineClip) {
    const live = selectLiveAssetForClipFromAssets(assets, c);
    const t = live?.takes?.length ? live.takes[Math.max(0, Math.min(c.takeIndex ?? live.activeTakeIndex ?? 0, live.takes.length - 1))] : live;
    return sourceSizeOf(t);
}

export function refitWords(name: string, to: number): string {
    return `${name}'s sound clip was squished to 0.5 s — stretched back to match its video (${to.toFixed(1)} s).`;
}

/** Pure: steps 2 + 3 together (files first, then the sound copies its now-fitted video) — ONE undo step. */
export function repairClipLengths(
    clips: TimelineClip[], fileSecondsOf: (c: TimelineClip) => number | undefined,
    skipFit: ReadonlySet<string>, skipRefit: ReadonlySet<string>,
) {
    const fit = fitClipsToFiles(clips, fileSecondsOf, skipFit);
    const sound = refitSquishedLinkedSound(fit.clips, skipRefit);
    return { clips: sound.clips, shortened: fit.shortened, refit: sound.refit };
}

/** The plain Bell line for one repaired clip. */
export function repairWords(name: string, kind: TimelineClip['type'], to: number): string {
    return `${name}'s clip was longer than its ${kind === 'audio' ? 'sound' : 'video'} — shortened to ${to.toFixed(1)} s.`;
}

function clipName(clip: TimelineClip, trackName: string | undefined): string {
    const segs = useSegments.getState().segments;
    const shot = segs.find((s) => s.clipId === clip.id);
    if (shot) return shotName(shot.id, segs);
    return `A clip on ${trackName ?? 'the timeline'}`;
}

export function useClipLengthCheck(): void {
    const getState = useEditorGetState();
    const setNoHistory = useEditorStoreSetStateWithoutHistory();
    const setWithHistory = useEditorStoreSetStateWithHistory();
    // Re-run when a clip's id / take / length changes, or an asset gains a length.
    const key = useEditorStore((st) => {
        const assets = selectAssets(st);
        return (selectActiveTimeline(st)?.clips ?? [])
            .filter(isLengthLockedClip)
            .map((c) => `${c.id}:${c.takeIndex ?? ''}:${c.duration}:${clipFileSeconds(assets, c) ?? '?'}`)
            .join('|');
    });
    const repaired = useRef(new Set<string>());
    // Squished-sound refit judges a clip ONCE, the first time it is seen (the load): a sound clip the director
    // Alt-trims to 0.5 s later is their edit, never stretched back. ponytail: per-session, by clip id.
    const seen = useRef(new Set<string>());
    const tried = useRef(new Set<string>()); // paths already measured (or failed) this session — measure ONCE

    useEffect(() => {
        let dead = false;
        void (async () => {
            const st = getState();
            const assets = selectAssets(st);
            const clips = selectActiveTimeline(st)?.clips ?? [];
            // 1. measure every unknown file once (by path; one probe per file)
            // SOURCE-SIZE TRUTH: a shown video take with no measured pixels is measured by the same probe (once).
            const unknown = clips.filter((c) => isLengthLockedClip(c) && (clipFileSeconds(assets, c) === undefined || (c.type === 'video' && !shownTakeSize(assets, c))));
            const unknownLen = new Set(unknown.filter((c) => clipFileSeconds(assets, c) === undefined).map((c) => c.id));
            const byPath = new Map<string, string[]>();
            for (const c of unknown) {
                const path = selectClipPathFromAssets(assets, c);
                if (!path || tried.current.has(path)) continue;
                byPath.set(path, [...(byPath.get(path) ?? []), c.id]);
            }
            for (const [path, ids] of byPath) {
                tried.current.add(path);
                const url = pathToFileUrl(path);
                const probed = await probeMedia(url, 'video').catch((e) => {
                    console.warn('[clip length] could not read the file length', path, e);
                    return {} as { duration?: number; width?: number; height?: number };
                });
                const seconds = probed.duration;
                if (probed.width && probed.height) setNoHistory((s) => ids.reduce((acc, id) => recordFileSeconds(acc, id, undefined, probed), s));
                // The length is a fact about the file: record it even if this run went stale (by clip id).
                const lenUnknown = ids.filter((id) => unknownLen.has(id));
                if (!lenUnknown.length) continue; // only its pixels were missing
                if (!seconds || !Number.isFinite(seconds)) {
                    // Loud, not silent: an online file whose length can't be read can only be shortened. Offline
                    // footage (a disk path) already rings its own OFFLINE line — don't ring twice.
                    if (/^(https?|blob|data):/i.test(url)) bell('A clip\'s video length could not be read — it can be shortened, but not made longer, until the file opens.', 'warning', path, 'Timeline');
                    continue;
                }
                setNoHistory((s) => lenUnknown.reduce((acc, id) => recordFileSeconds(acc, id, seconds), s));
            }
            if (dead) return;
            // 2. repair over-long clips once — ONE undo step for all of them
            const now = getState();
            const nowAssets = selectAssets(now);
            const tl = selectActiveTimeline(now);
            const skip = new Set(repaired.current);
            const skipRefit = new Set(seen.current);
            for (const c of tl?.clips ?? []) seen.current.add(c.id);
            const plan = repairClipLengths(tl?.clips ?? [], (c) => clipFileSeconds(nowAssets, c), skip, skipRefit);
            if (!plan.shortened.length && !plan.refit.length) return;
            for (const s of plan.shortened) repaired.current.add(s.id);
            setWithHistory((st2) => {
                const a = selectAssets(st2);
                const r = repairClipLengths(selectActiveTimeline(st2)?.clips ?? [], (c) => clipFileSeconds(a, c), skip, skipRefit);
                return r.shortened.length || r.refit.length ? setTimelineClips(st2, r.clips) : st2;
            });
            const byId = new Map((tl?.clips ?? []).map((c) => [c.id, c]));
            const cut = new Set(plan.shortened.map((s) => s.id));
            for (const s of plan.shortened as ShortenedClip[]) {
                const c = byId.get(s.id);
                if (!c) continue;
                // One line per shot: a shot's own sound shortened with its picture is said once (the picture's line).
                if (c.type === 'audio' && (c.linkedClipIds ?? []).some((l) => cut.has(l) && byId.get(l)?.type === 'video')) continue;
                bell(repairWords(clipName(c, tl?.tracks[c.trackIndex]?.name), c.type, s.to), 'warning', `was ${s.from.toFixed(2)} s`, 'Timeline');
            }
            for (const r of plan.refit) {
                const v = byId.get(r.videoId);
                if (!v) continue;
                bell(refitWords(clipName(v, tl?.tracks[v.trackIndex]?.name), r.to), 'warning', `sound clip ${r.id} was ${r.from.toFixed(2)} s`, 'Timeline');
            }
        })();
        return () => { dead = true; };
    }, [key, getState, setNoHistory, setWithHistory]);
}
