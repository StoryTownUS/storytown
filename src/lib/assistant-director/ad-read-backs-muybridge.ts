/**
 * Read-backs (CONFIRMS) for the Muybridge timeline / canvas / storyboard-take tools — see ad-read-back-kit.ts and
 * docs/ad/truth-checks.md. Each one reads the app AFTER the step, BY ID, from the app's own readers (the timeline
 * edit door, the Muybridge reader, the canvas readers, the stores), compares with what was ASKED (args), and uses
 * ctx.changes for counts / before-values / no-ops. Never the tool's own words. Muybridge closed → an honest no().
 * Keys here REPLACE weaker ones in ad-change-check OWN_CONFIRMS (setShotTake, sendShotsToTimeline, sendSoundToCanvas).
 */
import {
    type Confirm, type ConfirmCtx, yes, no, arg, data, str, project, plural, near, settle, changesOf, addedOf, beforeOf,
} from './ad-read-back-kit';
import { getTimelineEditDoor, getMuybridgeReader, readSoundCard, getPlayOrderReader, readCanvasShotPictures,
    getCanvasCardDoors, getPictureToolDoor, getExportStatus, getToolCardRunDeps } from '@/components/vpb/ltx/muybridge-handle';
import type { TimelineEditView } from '@/components/vpb/ltx/timeline-edit-door';

type Clip = TimelineEditView['clips'][number];
const s2 = (n: number) => `${Math.round(n * 100) / 100}`;
const at = (c: { start: number; end: number }) => `${s2(c.start)}–${s2(c.end)} s`;
const where = (c: Clip) => `the ${c.kind} clip on ${c.trackName ?? 'a track'} at ${at(c)}`;
const idList = (v: unknown): string[] =>
    (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map((x) => String(x).trim()).filter(Boolean);
const CLIPS = /^timeline\.clips\[/;

/** The open timeline, read through the editor's own door — or the honest "closed" answer. */
function timeline(what: string): TimelineEditView | ReturnType<typeof no> {
    const door = getTimelineEditDoor();
    return door ? door.read() : no(`Muybridge is closed, so ${what} cannot be read back`);
}
const isView = (v: unknown): v is TimelineEditView => !!v && Array.isArray((v as TimelineEditView).clips);
const clipOf = (v: TimelineEditView, id: string) => v.clips.find((c) => c.id === id);
const trackOf = (v: TimelineEditView, id: string) => v.tracks.find((t) => t.id === id);
/** New clips the step added, read from the after-values in the diff (by id). */
const addedClips = (ctx: ConfirmCtx, v: TimelineEditView): Clip[] =>
    addedOf(ctx, CLIPS).map((c) => clipOf(v, c.key.slice('timeline.clips['.length, -1))).filter((c): c is Clip => !!c);

async function segment(id: string) {
    const { useSegments } = await import('@/stores/segment-store');
    return useSegments.getState().segments.find((s) => s.id === id);
}

/* ── setShotTake: the storyboard CARD's own picture, not just the saved row ── */
const setShotTake: Confirm = async (args, r, ctx) => {
    const d = data(r), shotId = str(d.shotId) || arg(args, 'shotId'), takeRef = str(d.takeRef);
    const row = project()?.shotRows.find((x) => x.id === shotId);
    if (!row) return no('that shot is not on the storyboard any more');
    const meta = row.media?.imageVersionMeta?.find((m) => m.ref === takeRef);
    const take = meta?.label || `the take ${arg(args, 'take')}`;
    if (row.media?.imageRef !== takeRef) return no(`the saved shot does not hold ${take}`);
    // No-op: the saved row did not change, yet the reply claims a switch.
    const rowChanged = changesOf(ctx, new RegExp(`^project\\.shotRows\\[${shotId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]`)).length > 0;
    if (!rowChanged && !/already/i.test(r.message)) return no(`${take} was already the current take before this step, but the reply says it switched`);
    const { getVpbStates, getVpbTakeShower } = await import('@/hooks/use-auto-save');
    if (!getVpbTakeShower()) return yes(`the storyboard isn't open; the saved shot holds ${take}`);
    const { findTakeRefByUrl } = await import('@/lib/shot-picture-edit');
    const { getCachedMediaUrl } = await import('@/lib/media-url-cache');
    type CardState = { shotRowId?: string; image?: { url?: string } | null; imageHistory?: Array<{ url: string }>; activeVersion: number };
    const shownRef = () => {
        const st = (getVpbStates().shotStates as CardState[]).find((s) => s.shotRowId === shotId);
        if (!st) return 'no-card';
        const url = st.activeVersion >= 0 ? st.imageHistory?.[st.activeVersion]?.url : st.image?.url;
        return (url && findTakeRefByUrl(row.media?.imageVersions ?? [], url, getCachedMediaUrl)) || 'unknown';
    };
    const got = await settle(() => shownRef() === takeRef);   // the card re-renders on React's next commit
    if (got) return yes(`the storyboard card shows ${take}`);
    const now = shownRef();
    if (now === 'no-card') return yes(`the storyboard isn't showing this shot; the saved shot holds ${take}`);
    const nowLabel = row.media?.imageVersionMeta?.find((m) => m.ref === now)?.label;
    return no(`the storyboard card still shows ${nowLabel ?? 'a different take'}, not ${take} — the picture on screen did not change`);
};

/* ── sendShotsToTimeline: WHICH shot landed WHERE, read from the timeline itself ── */
const sendShotsToTimeline: Confirm = async (_a, r) => {
    // model-names-1 C (live: "put 1A on the timeline" with 1A already there → a true reply + a "didn't work" step): every
    // asked shot already on the board = a successful no-op, read back from the segment store by shotRowId.
    const alreadyRows = (data(r).alreadyRows ?? []) as string[];
    if (alreadyRows.length && !((data(r).placedShots ?? []) as unknown[]).length && !((data(r).placed ?? []) as unknown[]).length) {
        const segs = (await import('@/stores/segment-store')).useSegments.getState().segments;
        const gone = alreadyRows.find((id) => !segs.some((x) => x.shotRowId === id));
        return gone ? no(`storyboard shot ${gone} is not on the Muybridge board after all`) : yes('already on the timeline — nothing added');
    }
    const read = getMuybridgeReader();
    if (!read) return no('Muybridge is closed, so the timeline cannot be read back');
    // H9 (Klotho 2026-11-17): Storyboard shots put on the Muybridge board first — each must be a shot in the segment
    // store linked to ITS Storyboard shot by id (shotRowId).
    const shots = (data(r).placedShots ?? []) as Array<{ segmentId: string; rowId: string }>;
    const said: string[] = [];
    if (shots.length) {
        const segs = (await import('@/stores/segment-store')).useSegments.getState().segments;
        const off = shots.find((p) => segs.find((x) => x.id === p.segmentId)?.shotRowId !== p.rowId);
        if (off) return no(`the Muybridge shot for storyboard shot ${off.rowId} is not on the board`);
        said.push(`${shots.length} storyboard shot${shots.length === 1 ? '' : 's'} on the Muybridge board, each linked to its Storyboard shot`);
    }
    const placed = (data(r).placed ?? []) as Array<{ shotId: string; clipId: string; kind: string; start: number }>;
    if (!placed.length) return shots.length ? yes(said.join('; ')) : no('no clip came back from the send');
    const clips = read().clips;
    for (const p of placed) {
        const c = clips.find((x) => x.id === p.clipId);
        if (!c) return no(`the clip for shot ${p.shotId} is not on the timeline`);
        if (!str(c.assetId).startsWith(`send-${p.kind}-${p.shotId}-`)) return no(`the clip at ${at(c)} holds a different shot's media, not shot ${p.shotId}`);
        if (!near(c.start, p.start)) return no(`shot ${p.shotId} landed at ${s2(c.start)} s, not ${s2(p.start)} s`);
        said.push(`${c.name} on ${c.trackName ?? 'a track'} at ${at(c)}`);
    }
    return yes(said.join('; '));
};

/* ── sendSoundToCanvas: the card commits on the next render → look up to 1 s ── */
const sendSoundToCanvas: Confirm = async (args, r) => {
    const id = str(data(r).nodeId);
    const card = await settle(() => readSoundCard(id));
    if (!card?.mediaKey) return no('the sound card is not on the canvas');
    const clipId = arg(args, 'clipId');
    if (clipId && card.sourceClipId && card.sourceClipId !== clipId) return no(`the sound card points at clip ${card.sourceClipId}, not ${clipId}`);
    return yes(`the green sound card "${card.label}" is on the canvas with its saved sound`);
};

/* ── the timeline edit tools: the door's view after, by id ── */
const timelineReadBacks: Record<string, Confirm> = {
    splitClip: (args, r, ctx) => {
        const v = timeline('the split'); if (!isView(v)) return v;
        const ids = idList(data(r).splitClipIds ?? args.clipIds), time = Number(data(r).time ?? args.time);
        const added = addedOf(ctx, CLIPS).length;
        if (added < ids.length) return no(`the timeline gained ${plural(added, 'clip')} for ${plural(ids.length, 'split')}`);
        for (const id of ids) {
            const track = clipOf(v, id)?.trackId ?? beforeOf<Clip>(ctx, `timeline.clips[${id}]`)?.trackId;
            const onTrack = v.clips.filter((c) => c.trackId === track);
            if (!onTrack.some((c) => near(c.end, time)) || !onTrack.some((c) => near(c.start, time))) return no(`there is no cut at ${s2(time)} s on clip ${id}'s track`);
        }
        return yes(`${plural(ids.length, 'clip')} cut at ${s2(time)} s (${plural(added, 'new piece')})`);
    },
    trimClip: (args, _r, ctx) => {
        const v = timeline('the trim'); if (!isView(v)) return v;
        const id = arg(args, 'clipId'), c = clipOf(v, id);
        if (!c) return no('the clip is not on the timeline any more');
        const was = beforeOf<Clip>(ctx, `timeline.clips[${id}]`);
        if (!was) return no(`${where(c)} did not change`);
        const edge = arg(args, 'edge'), moved = edge === 'start' ? c.start - was.start : c.end - was.end;
        if (Math.abs(moved) < 0.001 || Math.sign(moved) !== Math.sign(Number(args.seconds))) return no(`the clip's ${edge} did not move the way asked (it now runs ${at(c)})`);
        return yes(`it now runs ${at(c)} (its ${edge} moved ${s2(moved)} s)`);
    },
    rippleDelete: (args) => {
        const v = timeline('the delete'); if (!isView(v)) return v;
        const left = idList(args.clipIds).filter((id) => clipOf(v, id));
        return left.length ? no(`${left.map((id) => where(clipOf(v, id)!)).join(', ')} is still on the timeline`) : yes('the clips are gone from the timeline');
    },
    setClipSpeed: (args) => {
        const v = timeline('the speed'); if (!isView(v)) return v;
        const c = clipOf(v, arg(args, 'clipId')), want = Number(args.speed);
        if (!c) return no('the clip is not on the timeline any more');
        return c.speed === want ? yes(`${where(c)} plays at ${want}×`) : no(`${where(c)} plays at ${c.speed}×, not ${want}×`);
    },
    undoEdit: (_a, r, ctx) => {
        // The one undo order may have undone a canvas / AD project step (H-RUN-40) — read THAT system back.
        const sys = str(data(r).system);
        if (sys === 'canvas') return changesOf(ctx, /^canvas\./).length ? yes('the canvas cards went back') : no('nothing on the canvas went back');
        if (sys === 'ad') return changesOf(ctx, /./).length ? yes('the AD\'s project change went back') : no('nothing in the project went back');
        const v = timeline('the undo'); if (!isView(v)) return v;
        if (v.canRedo) return yes('the editor can redo it now (the undo really happened)');
        return changesOf(ctx, /^(timeline\.|segments\[)/).length ? yes('the timeline\'s shots went back (that step has no redo)') : no('nothing on the timeline went back and there is nothing to redo');
    },
    redoEdit: (_a, _r, ctx) => {
        const v = timeline('the redo'); if (!isView(v)) return v;
        if (!v.canUndo) return no('the editor has nothing to undo, so the redo did not happen');
        return changesOf(ctx, /^(timeline\.|segments\[)/).length ? yes('the change is back on the timeline') : yes('the editor redid the step (no clip, track or mark moved)');
    },
    addTrack: (args, r) => {
        const v = timeline('the new track'); if (!isView(v)) return v;
        const t = trackOf(v, str(data(r).trackId));
        if (!t) return no('the new track is not on the timeline');
        const kind = arg(args, 'kind');
        return t.kind === kind ? yes(`${kind === 'audio' ? 'sound' : 'video'} track ${t.name} is on the timeline`) : no(`track ${t.name} is a ${t.kind} track, not ${kind}`);
    },
    renameTrack: (args) => {
        const v = timeline('the track name'); if (!isView(v)) return v;
        const t = trackOf(v, arg(args, 'trackId')), want = arg(args, 'name');
        if (!t) return no('that track is not on the timeline any more');
        return t.name === want ? yes(`the track is named ${t.name}`) : no(`the track is still named ${t.name}`);
    },
    // F-9: the editor's open timeline IS the one the tool opened (by id).
    switchTimeline: (_args, r) => {
        const v = timeline('the open timeline'); if (!isView(v)) return v;
        const want = str(data(r).timelineId);
        return v.timeline?.id === want ? yes(`"${v.timeline.name}" is the open timeline`) : no(`the open timeline is "${v.timeline?.name ?? 'none'}", not the one asked`);
    },
    deleteTrack: (args) => {
        const v = timeline('the track'); if (!isView(v)) return v;
        const t = trackOf(v, arg(args, 'trackId'));
        return t ? no(`track ${t.name} is still on the timeline`) : yes('the track is gone from the timeline');
    },
    ...Object.fromEntries((['muted', 'locked'] as const).map((f) => [f === 'muted' ? 'setTrackMute' : 'setTrackLock', ((args) => {
        const v = timeline('the track'); if (!isView(v)) return v;
        const t = trackOf(v, arg(args, 'trackId')), want = args[f] === true;
        if (!t) return no('that track is not on the timeline any more');
        const word = (on: boolean) => (f === 'muted' ? (on ? 'muted' : 'not muted') : (on ? 'locked' : 'unlocked'));
        return t[f] === want ? yes(`track ${t.name} is ${word(want)}`) : no(`track ${t.name} is ${word(t[f])}`);
    }) as Confirm])),
    setInOut: (args) => {
        const v = timeline('the In/Out marks'); if (!isView(v)) return v;
        const given = (k: string) => args[k] !== undefined && args[k] !== null && args[k] !== '';
        const ok = (now: number | null, k: string) => !given(k) || near(now, Number(args[k]), 0.005);
        const words = `In ${v.inPoint === null ? 'not set' : `${s2(v.inPoint)} s`}, Out ${v.outPoint === null ? 'not set' : `${s2(v.outPoint)} s`}`;
        return ok(v.inPoint, 'inPoint') && ok(v.outPoint, 'outPoint') ? yes(words) : no(`the timeline holds ${words}`);
    },
    clearInOut: () => {
        const v = timeline('the In/Out marks'); if (!isView(v)) return v;
        return v.inPoint === null && v.outPoint === null ? yes('no In/Out marks') : no('the In/Out marks are still set');
    },
    copyClips: (args) => {
        const v = timeline('the clipboard'); if (!isView(v)) return v;
        const ids = idList(args.clipIds);
        const tracks = (xs: Array<{ trackId: string | null }>) => xs.map((x) => x.trackId ?? '').sort().join(',');
        if (v.clipboard.length !== ids.length) return no(`the clipboard holds ${plural(v.clipboard.length, 'clip')}, not ${ids.length}`);
        const named = ids.map((id) => clipOf(v, id)).filter((c): c is Clip => !!c);
        if (named.length === ids.length && tracks(named) !== tracks(v.clipboard)) return no('the clipboard holds clips from other tracks than the ones named');
        return yes(`the clipboard holds ${plural(ids.length, 'clip')}`);
    },
    cutClips: (args) => {
        const v = timeline('the cut'); if (!isView(v)) return v;
        const ids = idList(args.clipIds), left = ids.filter((id) => clipOf(v, id));
        if (left.length) return no(`${plural(left.length, 'clip')} still on the timeline`);
        return v.clipboard.length === ids.length ? yes(`the clips are off the timeline and the clipboard holds ${ids.length}`) : no(`the clipboard holds ${plural(v.clipboard.length, 'clip')}, not ${ids.length}`);
    },
    pasteClips: (args, _r, ctx) => {
        const v = timeline('the paste'); if (!isView(v)) return v;
        const added = addedClips(ctx, v), time = Number(args.time);
        if (!added.length) return no('no new clip is on the timeline');
        if (added.length !== v.clipboard.length) return no(`${plural(added.length, 'clip')} landed, but ${v.clipboard.length} were copied`);
        const first = Math.min(...added.map((c) => c.start));
        return near(first, time) ? yes(`${plural(added.length, 'clip')} pasted from ${s2(first)} s`) : no(`the pasted clips start at ${s2(first)} s, not ${s2(time)} s`);
    },
    duplicateClips: (args, _r, ctx) => {
        const v = timeline('the copies'); if (!isView(v)) return v;
        const added = addedClips(ctx, v);
        for (const id of idList(args.clipIds)) {
            const c = clipOf(v, id);
            if (!c) return no(`clip ${id} is not on the timeline any more`);
            if (!added.some((a) => a.trackId === c.trackId && near(a.start, c.end))) return no(`there is no copy right after ${where(c)}`);
        }
        // H-RUN-47: a copy owns its sound — no copy may stay linked to an original's piece.
        const newIds = new Set(added.map((a) => a.id));
        const shared = added.filter((a) => a.linkedClipIds.some((l) => !newIds.has(l)));
        if (shared.length) return no(`${shared.length} of the copies ${shared.length === 1 ? 'is' : 'are'} still linked to the original's sound`);
        return yes(`${plural(added.length, 'new clip')}, each copy right after its clip`);
    },
    moveClips: (args, _r, ctx) => {
        const v = timeline('the move'); if (!isView(v)) return v;
        const id = arg(args, 'clipId'), c = clipOf(v, id), time = Number(args.time);
        if (!c) return no('the clip is not on the timeline any more');
        const wantTrack = arg(args, 'trackId') || beforeOf<Clip>(ctx, `timeline.clips[${id}]`)?.trackId || c.trackId;
        if (!near(c.start, time)) return no(`${where(c)} starts at ${s2(c.start)} s, not ${s2(time)} s`);
        return c.trackId === wantTrack ? yes(`${where(c)}`) : no(`${where(c)} is not on the asked track`);
    },
};

/* ── Muybridge shots / canvas ── */
const shotReadBacks: Record<string, Confirm> = {
    setTimelineOrder: (args) => {
        const read = getPlayOrderReader();
        if (!read) return no('Muybridge is closed, so the play order cannot be read back');
        const order = read();
        const pos = (id: string) => order.findIndex((p) => (p.shotRowId ?? `shot-${p.shotIndex}`) === id || `shot-${p.shotIndex}` === id);
        const mode = arg(args, 'mode'), me = pos(arg(args, 'shotId'));
        if (mode === 'off') return me < 0 ? yes('the shot is out of the play order') : no(`the shot is still number ${me + 1} in the play order`);
        if (me < 0) return no('the shot is not in the play order');
        if (mode === 'put') {
            const anchor = pos(arg(args, 'goesRightAfter'));
            return anchor >= 0 && me === anchor + 1 ? yes(`it plays right after the asked shot (number ${me + 1})`) : no(`it is number ${me + 1}, not right after the asked shot`);
        }
        const want = Math.max(1, Math.min(Math.round(Number(args.position)), order.length));
        return me + 1 === want ? yes(`it is number ${want} of ${order.length}`) : no(`it is number ${me + 1}, not ${want}`);
    },
    setShotFormat: async (args) => {
        const id = arg(args, 'segmentId'), seg = await segment(id);
        if (!seg) return no('that shot is not there any more');
        const bad: string[] = [];
        if (args.job != null && seg.job !== args.job) bad.push(`its kind is ${seg.job}`);
        if (args.bitrateMode != null && seg.bitrateMode !== args.bitrateMode) bad.push(`bitrate is ${seg.bitrateMode ?? 'default'}`);
        if (args.beatSync != null && seg.beatSync !== args.beatSync) bad.push(`beat sync is ${seg.beatSync ? 'on' : 'off'}`);
        if (args.seconds != null && !near(seg.duration, Number(args.seconds))) bad.push(`it runs ${seg.duration} s`);
        if (args.frameRate != null) {
            const raw = String(args.frameRate).trim().toLowerCase();
            const want = raw === 'auto' ? undefined : Number(raw.replace(/\s*fps$/, ''));
            if (seg.fps !== want) bad.push(`frame rate is ${seg.fps ?? 'auto'}`);
        }
        if (args.resolution != null) {
            const { shotChoices, resolutionFromWord } = await import('@/lib/shot-choices');
            const { userKeySet } = await import('@/lib/capability-keys');
            const m = shotChoices(seg, userKeySet()).model;
            if (seg.resolution !== resolutionFromWord(m?.manifestId, String(args.resolution), m?.modelId)) bad.push(`its size is ${seg.resolution ?? 'the engine default'}`);
        }
        if (args.aspect != null) {
            // H-RUN-38: the shape the take will be sent at = the shot's own shape, else the film's (one store).
            const { useOutputAspect } = await import('@/stores/output-aspect-store');
            const film = useOutputAspect.getState().aspect ?? '16:9', now = seg.aspect || film;
            const { shapeFromWord } = await import('@/lib/shot-choices');
            const want = shapeFromWord(String(args.aspect)) || (args.wholeFilm === true ? '' : film);
            if (want && now !== want) bad.push(`its frame shape is ${now}`);
            if (args.wholeFilm === true && want && film !== want) bad.push(`the film's shape is ${film}`);
        }
        return bad.length ? no(`the shot does not hold what was asked: ${bad.join(', ')}`) : yes('the shot holds every asked format field');
    },
    setShotSettings: async (args) => {
        const id = arg(args, 'segmentId'), seg = await segment(id);
        if (!seg) return no('that shot is not there any more');
        const bad: string[] = [];
        let lora = '';
        const onOff = (v: unknown) => v === 'on' || v === true;
        if (args.sound != null && (seg.syncAudio !== false) !== onOff(args.sound)) bad.push('synced sound');
        if (args.promptRewrite != null && seg.promptRewrite !== args.promptRewrite) bad.push('prompt rewrite');
        if (args.promptStrength != null && seg.promptStrength !== Number(args.promptStrength)) bad.push('prompt strength');
        if (args.enhancePrompt != null && !!seg.enhancePrompt !== onOff(args.enhancePrompt)) bad.push('enhance prompt');
        if (args.cameraMove != null) {
            const { CAMERA_MOVES } = await import('@/lib/shot-choices');
            const v = String(args.cameraMove).trim().toLowerCase();
            const pick = CAMERA_MOVES.find(([k, label]) => (k || 'none') === v || label.toLowerCase() === v);
            if (pick && (seg.cameraMotion ?? '') !== pick[0]) bad.push('camera move');
        }
        if (typeof args.negativePrompt === 'string' && (seg.negativePrompt ?? '') !== args.negativePrompt) bad.push('avoid');
        if (args.seed != null) {
            const raw = String(args.seed).trim();
            if ((seg.seed ?? '') !== (raw === 'none' ? '' : raw)) bad.push('seed');
        }
        if (args.referencePictures != null) {
            const said = idList(Array.isArray(args.referencePictures) ? args.referencePictures : String(args.referencePictures).replace(/\s+/g, ','));
            const bin = project()?.binAssets ?? [];
            if (said.length === 1 && said[0] === 'none') { if (seg.refKeys?.length) bad.push('references'); }
            else if (said.some((b) => { const k = bin.find((x) => x.id === b)?.mediaKey; return !k || !(seg.refKeys ?? []).includes(k); })) bad.push('references');
        }
        if (args.styleLora != null || args.styleLoraStrength != null) { // the slot's saved value, read through the ONE resolver
            const { loraAskFromWords, shotLora, shotLoraWords } = await import('@/lib/project-lora');
            const a = args.styleLora != null ? loraAskFromWords(project(), args.styleLora) : null;
            if (a && 'lora' in a && (seg.styleLora ?? null) !== a.lora) bad.push(`Style LoRA (the shot holds ${seg.styleLora ?? 'the project default'})`);
            if (args.styleLoraStrength != null && seg.styleLoraStrength !== Number(args.styleLoraStrength)) bad.push('Style LoRA strength');
            if (!bad.length) {
                const pk = (await import('@/components/vpb/ltx/segment-provider-pick')).effectivePick(seg);
                lora = shotLoraWords(shotLora(seg, project(), pk)) ?? 'no Style LoRA';
            }
        }
        if (args.take != null) {
            const read = getMuybridgeReader();
            if (!read) return no('Muybridge is closed, so the take cannot be read back');
            const c = read().clips.find((x) => x.id === seg.clipId);
            // SHIP R-10: ONE take number — readTimeline's `take` (shownTake: 1-based, the take the clip PLAYS) is the
            // director's number as-is. (It was read as 0-based after S3-4: "Take 2 of 5" checked as "shows take 3".)
            const shown = c ? (await import('@/components/vpb/ltx/muybridge-handle')).shownTakeOfClip(c) : undefined;
            if (shown !== Number(args.take)) bad.push(`take (the clip shows take ${shown ?? 'none'})`);
        }
        return bad.length ? no(`the shot does not hold the asked ${bad.join(', ')}`) : yes(`the shot holds every asked setting${lora ? ` — Style LoRA: ${lora}` : ''}`);
    },
    // owner GO 2026-11-14: read the SHOT back by id — the input sits there (or is gone) and the mode is what the decider says.
    setShotInput: async (args, r) => {
        const id = arg(args, 'segmentId'), d = data(r);
        const { useSegments } = await import('@/stores/segment-store');
        const { shotModeNow } = await import('@/components/vpb/ltx/muybridge-handle');
        const seg = useSegments.getState().segments.find((s) => s.id === id);
        if (!seg) return no('the shot is not in the open project');
        const field = ({ first: 'firstKey', last: 'lastKey', refs: 'refKeys', audio: 'inputAudioKey', video: 'inputVideoKey' } as const)[str(d.input) as 'first'];
        if (!field) return no('the answer names no input');
        const held = ([] as string[]).concat((seg[field] as string | string[] | undefined) ?? []);
        const want = Array.isArray(d.keys) ? (d.keys as string[]) : [];
        const okInput = d.removed === true ? held.length === 0 : want.every((k) => held.includes(k));
        if (!okInput) return no(d.removed === true ? `the shot still holds its ${str(d.input)}` : `the shot does not hold the ${str(d.input)} asked`);
        const now = shotModeNow(id);
        if (!now || now.job !== d.job) return no(`the shot's mode is ${now?.mode ?? 'unknown'}, not what the answer said`);
        return yes(`the shot holds it and its mode is ${now.mode}${now.model ? ` on ${now.model}` : ''}`);
    },
    setSegmentPicture: (args, r) => {
        const id = arg(args, 'segmentId'), d = data(r), key = str(d.key), slot = str(d.slot);
        const wired = readCanvasShotPictures(id);
        if (!wired) return no('Muybridge is closed, so the shot\'s pictures cannot be read back');
        const there = slot === 'first' ? wired.first === key : slot === 'last' ? wired.last === key : wired.keys.includes(key);
        return there ? yes(`the picture is wired into the shot as its ${slot === 'first' ? 'first frame' : slot === 'last' ? 'last frame' : 'keyframe picture'} (${plural(wired.count, 'picture')} wired)`)
            : no(`the canvas does not show that picture wired into the shot${slot ? ` as its ${slot}` : ''}`);
    },
    setToolCard: async (args, r, ctx) => {
        const doors = getCanvasCardDoors();
        if (!doors) return no('the canvas is closed, so the tool card cannot be read back');
        const id = arg(args, 'cardId');
        if (!doors.read(id)) return no('the tool card is not on the canvas');
        if (data(r).changed !== true) return yes('the tool card is on the canvas with the picks');
        // H-RUN-103: the picks are written to the canvas's run nodes at once, but the card the director sees (React
        // Flow's store, which the door + the after-look read) takes them on React's NEXT render — the after-look ran
        // first, saw no change and said "the card did not take SeedVR2". Settle on the card itself, against the ARGS.
        // G-2 (live 2026-11-24: "engine didn't stick… topaz-precision vs Topaz Precision"): the director's words are
        // matched to an engine ONCE (writeToolCardPicks → findEngineRow); the check compares the card to THAT id.
        const want = arg(args, 'engine');
        const picked = data(r).engine as { manifestId?: string; modelId?: string } | undefined;
        const written = JSON.stringify(getToolCardRunDeps()?.getNodes().find((n) => n.id === id)?.data ?? null);
        const changed = () => changesOf(ctx, /^canvas\.nodes\[/).some((c) => c.key.startsWith(`canvas.nodes[${id}]`));
        const shows = await settle(() => {
            const d = doors.read(id)?.data ?? {};
            const e = d.engine as { manifestId?: string; modelId?: string } | undefined;
            const engineOk = !want || /^exact$/i.test(want) || (!!e && (picked?.manifestId
                ? e.manifestId === picked.manifestId && e.modelId === picked.modelId
                : `${e.manifestId}|${e.modelId}` === want));
            return engineOk && (changed() || JSON.stringify(d) === written);
        });
        if (!shows) return no(want ? `the tool card does not show the engine asked (${want})` : 'the tool card holds the same picks as before');
        return yes('the tool card is on the canvas with the picks');
    },
    relinkShotClip: async (args, r) => {
        const shotId = arg(args, 'shotId'), clipId = arg(args, 'clipId'), seg = await segment(shotId);
        if (!seg) return no('that shot is not there any more');
        if (seg.clipId !== clipId) return no('the shot does not hold that clip');
        const dropped = str(data(r).droppedCardId);
        if (dropped && (await segment(dropped))) return no('the duplicate card is still there');
        const read = getMuybridgeReader();
        if (read && !read().clips.some((c) => c.id === clipId)) return no('the clip is not on the timeline any more');
        return yes(`the shot holds the clip${dropped ? ' and the duplicate card is gone' : ''}`);
    },
    addPictureToolCard: async (args, r) => {
        const door = getPictureToolDoor();
        if (!door) return no('the canvas is closed, so the new card cannot be read back');
        const id = str(data(r).cardId), src = arg(args, 'cardId');
        if (!(await settle(() => door.read(id)))) return no('the new tool card is not on the canvas');
        const edges = getCanvasCardDoors()?.list?.().edges;
        if (edges && !edges.some((e) => (e.source === src && e.target === id) || (e.source === id && e.target === src))) return no('the new tool card is not wired to the card asked');
        return yes('the tool card is on the canvas, wired to the card');
    },
    placeMediaOnTimeline: (_a, r, ctx) => {
        const v = timeline('the placed clip'); if (!isView(v)) return v;
        const ids = idList(data(r).clipIds), time = Number(data(r).time);
        const clips = ids.map((id) => clipOf(v, id));
        if (!ids.length || clips.some((c) => !c)) return no('the placed clip is not on the timeline');
        const added = new Set(addedOf(ctx, CLIPS).map((c) => c.key));
        if (!ids.every((id) => added.has(`timeline.clips[${id}]`))) return no('the clip was not added by this step');
        const first = Math.min(...clips.map((c) => c!.start));
        return near(first, time) ? yes(clips.map((c) => where(c!)).join(', ')) : no(`it starts at ${s2(first)} s, not ${s2(time)} s`);
    },
    exportTimeline: (args, r) => {
        const s = getExportStatus();
        if (data(r).kind === 'package') {
            // H-RUN-52: the package posts its own status (edit-package.ts) after checking its zip holds every file its XML names.
            const want = str(data(r).fileName);
            if (!s || s.kind !== 'package' || s.status !== 'done' || s.savedAs !== want) return no(`the export status does not show ${want} as made${s?.error ? ` (${s.error})` : ''}`);
            return yes(`${want} was made and handed to the browser's download`, 'the app cannot see the browser\'s downloads — the director must check the file arrived');
        }
        if (!s) return no('the Export window posts no status, so the export cannot be read back');
        if (s.status === 'error') return no(`the Export window says it failed: ${s.error ?? 'no reason given'}`);
        if (s.status === 'done') return yes(`the Export window says it is saved${s.savedAs ? ` as ${s.savedAs}` : ''}`);
        if (s.status === 'exporting') return yes(`the Export window is exporting (${s.progress}%)`, 'it is not saved yet');
        return no(`the Export window is ${s.status}, not exporting (${str(data(r).kind)})`);
    },
    renameBinItem: (args, r) => {
        const id = arg(args, 'id'), item = project()?.binAssets?.find((a) => a.id === id);
        if (!item) return no('that Bin item is not there any more');
        const want = str(data(r).name) || arg(args, 'name');
        return item.label === want ? yes(`the Bin item is named "${item.label}"`) : no(`the Bin item is named "${item.label ?? '(no name)'}"`);
    },
    deleteBinItem: (args) => {
        // H-RUN-43: read the Bin itself after the delete, by id.
        const id = arg(args, 'id'), item = project()?.binAssets?.find((a) => a.id === id);
        return item ? no(`"${item.label ?? 'the item'}" is still in the Bin`) : yes('the item is no longer in the Bin');
    },
    switchPersonality: async (args) => {
        const { resolvePersonalityId } = await import('./ad-persona-switch');
        const { activePersonalityOrPlain } = await import('./ad-persona-presets');
        const want = resolvePersonalityId(arg(args, 'id')), now = activePersonalityOrPlain();
        return now === want ? yes(`Settings has ${now === 'plain' ? 'no personality (Plain AD)' : now} on`) : no(`Settings has ${now} on, not ${want}`);
    },
    setPictureSettings: async (args, r) => {
        const id = str(data(r).modelId);
        const patch: Record<string, unknown> = { ...(args.settings && typeof args.settings === 'object' ? args.settings as Record<string, unknown> : {}) };
        if (args.promptStrength != null) patch.promptStrength = Number(args.promptStrength);
        if (args.promptRewrite != null) patch.promptRewrite = args.promptRewrite === true || args.promptRewrite === 'true';
        const keys = Object.keys(patch).filter((k) => patch[k] != null);
        if (!keys.length) return yes('nothing was asked to change');
        const { useImageEngine } = await import('@/stores/image-engine-store');
        const held = (useImageEngine.getState().promptByModel[id] ?? {}) as Record<string, unknown>;
        const off = keys.filter((k) => String(held[k]) !== String(patch[k]));
        return off.length ? no(`the picture settings do not hold the asked ${off.join(', ')}`) : yes(`the picture settings hold ${keys.join(', ')}`);
    },
};

/* ── finishFilm: the Finished timeline is the open one and each shot the tool calls done SHOWS its last card's result
   there — the clip's live media key (the editor's clip reader) against the card's own result (the canvas), by id ── */
const finishFilm: Confirm = async (_args, r) => {
    const read = getMuybridgeReader();
    if (!read) return no('Muybridge is closed, so the Finished timeline cannot be read back');
    const d = data(r);
    const tl = read().timeline;
    if (!tl || tl.id !== d.finishedTimelineId) return no('the Finished timeline is not the open timeline');
    const done = (d.done as Array<{ name: string; finishedClipId: string; cardId: string }> | undefined) ?? [];
    const nodes = getToolCardRunDeps()?.getNodes() ?? [];
    const { getClipKeyReader } = await import('@/components/vpb/ltx/muybridge-handle');
    const wrong = done.filter((x) => {
        const want = nodes.find((n) => n.id === x.cardId)?.data?.resultMediaKey;
        const shown = getClipKeyReader()?.(x.finishedClipId)?.mediaKey;
        return !want || shown !== want;
    });
    if (wrong.length) return no(`${wrong.map((x) => x.name).join(', ')} ${wrong.length === 1 ? 'does' : 'do'} not show the finished result on "${tl.name}"`);
    return yes(`"${tl.name}" is open and ${plural(done.length, 'finished shot')} show${done.length === 1 ? 's' : ''} ${done.length === 1 ? 'its' : 'their'} card's result`);
};

export const MUYBRIDGE_READ_BACKS: Readonly<Record<string, Confirm>> = {
    setShotTake, sendShotsToTimeline, sendSoundToCanvas, finishFilm, ...timelineReadBacks, ...shotReadBacks,
};
