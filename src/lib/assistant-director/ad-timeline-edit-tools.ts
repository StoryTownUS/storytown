/**
 * ad-timeline-edit-tools — the AD edits the Muybridge timeline like an editor (AD-DOOR-2, 2026-11-08).
 *
 * ONE action, TWO doors: every tool goes through the timeline edit door (components/vpb/ltx/timeline-edit-door.ts),
 * whose methods are the SAME editor functions the keys / menus / track buttons call — so every AD edit is ONE
 * Ctrl+Z step, exactly like the director's own:
 *   splitClip → Add Edit (splitClipsAtTime) · trimClip → the edge drag (computeGroupTrim) · rippleDelete → the
 *   Ripple Delete key (rippleDeleteTimelineItems) · setClipSpeed → the clip menu's Speed (clipAtSpeed) ·
 *   undoEdit / redoEdit → Ctrl+Z / Ctrl+Shift+Z (undoTimelineEdit / redo) · tracks → the track header + ruler menu ·
 *   setInOut / clearInOut → I / O / Clear In-Out · copy / cut / paste / duplicate → Ctrl+C / X / V, Duplicate.
 *
 * RULES: ids come from readTimeline and are checked against the open timeline first (an unknown id refuses, nothing
 * changes). Locked tracks are never touched. Paste / duplicate ADD, NEVER COVER: if the new clips would land on top
 * of the director's clips, the tool refuses (pick a free time). Ripple delete, cut and delete-track ask first
 * (destroys → the red button on the AD's ask card). Insert vs overwrite placement of SHOTS is sendShotsToTimeline
 * (mode insert / overwrite — the send door asks before covering anything).
 *
 * SELF-CHECKED (ad-change-check SELF_CHECKED): each tool re-reads the editor after the edit and refuses a change
 * that did not land.
 */
import type { ADTool, ADToolResult } from './ad-types';
import { getTimelineEditDoor } from '@/components/vpb/ltx/muybridge-handle';
// TYPE-only from the door (it pulls the editor in via @ltx-editor, which the headless MCP server can't load).
import type { TimelineEditDoor, TimelineEditView } from '@/components/vpb/ltx/timeline-edit-door';
// The clip menu's own Speed list (premiere-edits has no runtime imports — safe for the headless server too).
import { CLIP_SPEEDS } from '@/vendor/ltx-editor/frontend/views/editor/premiere-edits';

type Clip = TimelineEditView['clips'][number];
type Track = TimelineEditView['tracks'][number];

const NOT_OPEN: ADToolResult = { ok: false, message: 'Muybridge is not open, so I can\'t edit the timeline. Open Muybridge first (openSection muybridge), then ask again.' };
const ids = (v: unknown): string[] =>
    (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? v.split(',') : []).map((x) => String(x).trim()).filter(Boolean);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const sec = (n: number) => `${Math.round(n * 100) / 100} s`;
const num = (v: unknown): number | null => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
};
/** Plain words for a clip: "the video clip on V1 (2–5 s)". */
export const clipWords = (c: Pick<Clip, 'kind' | 'trackName' | 'start' | 'end'>) => `the ${c.kind} clip on ${c.trackName ?? 'a track'} (${sec(c.start)}–${sec(c.end)})`;
const trackWords = (t: Track) => `track ${t.name}`;

/** The door + a fresh view, or the plain "open Muybridge" refusal. */
function open(): { door: TimelineEditDoor; view: TimelineEditView } | ADToolResult {
    const door = getTimelineEditDoor();
    if (!door) return NOT_OPEN;
    return { door, view: door.read() };
}
const isResult = (x: unknown): x is ADToolResult => typeof (x as ADToolResult)?.ok === 'boolean';

/** Pure (tested): the named clips, or the plain refusal naming the ids that aren't on the timeline. */
export function findClips(view: TimelineEditView, wanted: string[]): Clip[] | ADToolResult {
    if (!wanted.length) return { ok: false, message: 'No clip named. Read the timeline (readTimeline) and pass clip ids (clips[].id).' };
    const byId = new Map(view.clips.map((c) => [c.id, c]));
    const unknown = wanted.filter((id) => !byId.has(id));
    if (unknown.length) return { ok: false, message: `Not on the open timeline: ${unknown.join(', ')}. Nothing was changed. Read the timeline (readTimeline) for the real clip ids.` };
    return [...new Set(wanted)].map((id) => byId.get(id)!);
}
/** Pure (tested): the named track, or the plain refusal. */
export function findTrack(view: TimelineEditView, trackId: unknown): Track | ADToolResult {
    const id = String(trackId ?? '').trim();
    if (!id) return { ok: false, message: 'No track named. Read the timeline (readTimeline) and pass a track id (tracks[].id).' };
    const t = view.tracks.find((x) => x.id === id);
    return t ?? { ok: false, message: `Track ${id} is not on the open timeline. Nothing was changed. Read the timeline (readTimeline) for the real track ids.` };
}
const refuseLocked = (clips: Clip[]): ADToolResult | null => {
    const locked = clips.filter((c) => c.locked);
    return locked.length ? { ok: false, message: `${locked.map(clipWords).join(', ')} ${locked.length === 1 ? 'is' : 'are'} on a locked track. Nothing was changed. Unlock the track first (setTrackLock) if the director wants it.` } : null;
};

/** Pure (tested): the director's clips a new clip would land on top of (same track, overlapping by more than 1/100 s). */
export function clipsUnder(view: TimelineEditView, landing: Array<{ trackId: string | null; start: number; end: number }>): Clip[] {
    const hit = new Map<string, Clip>();
    for (const l of landing) for (const c of view.clips) {
        if (c.trackId === l.trackId && c.start < l.end - 0.01 && c.end > l.start + 0.01) hit.set(c.id, c);
    }
    return [...hit.values()];
}
const tooBusy = (under: Clip[], what: string): ADToolResult => ({
    ok: false,
    message: `${what} would land on top of ${under.map(clipWords).join(', ')} — the AD adds, never covers the director's clips. Nothing was changed. Pick a free time (readTimeline shows the gaps).`,
});
/** "fingerprint" of what the director sees — clips + tracks + In/Out — to tell if undo/redo changed anything. */
const seen = (v: TimelineEditView) => JSON.stringify([v.clips, v.tracks, v.inPoint, v.outPoint]);

/* ── 1. Clip edits ──────────────────────────────────────────────────────────── */

export const splitClip: ADTool = {
    key: 'splitClip',
    area: 'muybridge',
    label: 'Split a clip',
    description:
        'Split clips on the Muybridge timeline in two at a time in seconds — the SAME Add Edit the timeline key does. Each clip ' +
        'must run through that time (not within 0.1 s of its ends); clips on locked tracks are refused. One Ctrl+Z puts it back. ' +
        'Ids come from readTimeline (clips[].id).',
    classification: 'reversible',
    params: [
        { id: 'clipIds', type: 'string', required: true, description: 'Comma-separated clip ids (readTimeline clips[].id).' },
        { id: 'time', type: 'number', required: true, description: 'Where to split, in seconds on the timeline.' },
    ],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const clips = findClips(o.view, ids(args.clipIds)); if (isResult(clips)) return clips;
        const time = num(args.time);
        if (time === null || time < 0) return { ok: false, message: 'The split time must be a number of seconds on the timeline (0 or more).' };
        const locked = refuseLocked(clips); if (locked) return locked;
        const outside = clips.filter((c) => !(time - c.start > 0.1 && time - c.start < c.duration - 0.1));
        if (outside.length) return { ok: false, message: `${outside.map(clipWords).join(', ')} ${outside.length === 1 ? 'does' : 'do'} not run through ${sec(time)}. Nothing was split. Pick a time inside the clip.` };
        o.door.split(clips.map((c) => c.id), time);
        const after = o.door.read();
        const added = after.clips.length - o.view.clips.length;
        if (added < clips.length) return { ok: false, message: `The editor did not split ${clips.length === 1 ? 'the clip' : 'every clip'} (${plural(Math.max(0, added), 'new piece')} for ${plural(clips.length, 'clip')}). Tell the director plainly.` };
        return { ok: true, message: `Split ${clips.map(clipWords).join(', ')} at ${sec(time)}. Ctrl+Z puts it back.`, data: { time, splitClipIds: clips.map((c) => c.id) } };
    },
};

export const trimClip: ADTool = {
    key: 'trimClip',
    area: 'muybridge',
    label: 'Trim a clip',
    description:
        'Trim a clip\'s start or end by seconds — the SAME math as dragging the clip\'s edge. edge "start" or "end"; seconds is ' +
        'signed: + moves that edge later, − earlier (start +1 = 1 s shorter at the head; end −1 = 1 s shorter at the tail; end +1 = ' +
        'longer, only if the source has picture left). Its linked sound trims with it. Never shorter than half a second, never ' +
        'past the source; locked tracks refused. Reports the real new start/end. One Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [
        { id: 'clipId', type: 'string', required: true, description: 'The clip id (readTimeline clips[].id).' },
        { id: 'edge', type: 'enum', options: ['start', 'end'], required: true, description: 'Which end of the clip moves.' },
        { id: 'seconds', type: 'number', required: true, description: 'How far, signed: + later, − earlier.' },
    ],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const found = findClips(o.view, ids(args.clipId)); if (isResult(found)) return found;
        const clip = found[0];
        const edge = String(args.edge ?? '').trim();
        if (edge !== 'start' && edge !== 'end') return { ok: false, message: 'edge must be "start" or "end".' };
        const by = num(args.seconds);
        if (by === null || by === 0) return { ok: false, message: 'seconds must be a number other than 0 (+ later, − earlier).' };
        const locked = refuseLocked([clip]); if (locked) return locked;
        o.door.trim(clip.id, edge, by);
        const now = o.door.read().clips.find((c) => c.id === clip.id);
        if (!now) return { ok: false, message: `${clipWords(clip)} is no longer on the timeline after the trim. Tell the director plainly.` };
        if (now.start === clip.start && now.end === clip.end) {
            return { ok: false, message: `${clipWords(clip)} could not move that way — it is at its half-second minimum, at the start of the timeline, or out of source picture. Nothing changed.` };
        }
        const moved = edge === 'start' ? now.start - clip.start : now.end - clip.end;
        const short = Math.abs(moved - by) > 0.01 ? ` (asked for ${sec(by)}, the clip only had room for ${sec(moved)})` : '';
        return { ok: true, message: `Trimmed the ${edge} of ${clipWords(clip)}: it now runs ${sec(now.start)}–${sec(now.end)}${short}. Ctrl+Z puts it back.`, data: { clipId: clip.id, start: now.start, end: now.end } };
    },
};

export const rippleDelete: ADTool = {
    key: 'rippleDelete',
    area: 'muybridge',
    label: 'Ripple delete clips',
    description:
        'Ripple delete clips — the SAME Ripple Delete the timeline key does: the clips (and their linked pieces) go AND everything ' +
        'after them on that track slides left to close the space, in ONE step (deleteFromTimeline leaves the gap instead). Locked ' +
        'tracks stay put. The app asks the director first with a red button — never ask in words as well. One Ctrl+Z brings it back.',
    classification: 'reversible',
    params: [{ id: 'clipIds', type: 'string', required: true, description: 'Comma-separated clip ids (readTimeline clips[].id).' }],
    destroys: (args) => {
        const door = getTimelineEditDoor();
        if (!door) return 'Muybridge isn\'t open, so I can\'t see what this would delete. Ripple delete anyway?';
        const view = door.read(), want = ids(args.clipIds);
        const what = want.map((id) => { const c = view.clips.find((x) => x.id === id); return c ? clipWords(c) : `an unknown clip (${id})`; });
        if (!what.length) return null; // nothing named → run() refuses loudly
        return `Ripple delete ${what.join(', ')}? Linked pieces go too and everything after slides left to close the space. Ctrl+Z brings it back.`;
    },
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const clips = findClips(o.view, ids(args.clipIds)); if (isResult(clips)) return clips;
        const locked = refuseLocked(clips); if (locked) return locked;
        const r = o.door.rippleDelete(clips.map((c) => c.id));
        const stillThere = new Set(o.door.read().clips.map((c) => c.id));
        const left = clips.filter((c) => stillThere.has(c.id));
        if (left.length || !r.deletedClipIds.length) return { ok: false, message: `The editor did not delete ${left.map(clipWords).join(', ') || 'the clips'}. Tell the director plainly.` };
        return { ok: true, message: `Ripple deleted ${clips.map(clipWords).join(', ')}${r.deletedClipIds.length > clips.length ? ` (+ ${plural(r.deletedClipIds.length - clips.length, 'linked piece')})` : ''}; what came after slid left. Ctrl+Z brings it back.`, data: r };
    },
};

export const setClipSpeed: ADTool = {
    key: 'setClipSpeed',
    area: 'muybridge',
    label: 'Change a clip\'s speed',
    description:
        `Change a clip's playback speed — the SAME Speed choice as the clip's right-click menu: one of ${CLIP_SPEEDS.join(', ')} ` +
        '(1 = normal, 0.5 = half speed / slow motion, 2 = double). The clip keeps the same piece of its source, so it gets ' +
        'longer when slower and shorter when faster (never longer than the source allows, never under half a second). Locked ' +
        'tracks refused. One Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [
        { id: 'clipId', type: 'string', required: true, description: 'The clip id (readTimeline clips[].id).' },
        { id: 'speed', type: 'number', required: true, description: `One of ${CLIP_SPEEDS.join(', ')}.` },
    ],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const found = findClips(o.view, ids(args.clipId)); if (isResult(found)) return found;
        const clip = found[0];
        const speed = num(args.speed);
        if (speed === null || !CLIP_SPEEDS.includes(speed)) return { ok: false, message: `The speed must be one of the clip menu's choices: ${CLIP_SPEEDS.join(', ')}.` };
        const locked = refuseLocked([clip]); if (locked) return locked;
        if (clip.speed === speed) return { ok: true, message: `${clipWords(clip)} already plays at ${speed}×. Nothing changed.`, data: { clipId: clip.id, speed } };
        o.door.setSpeed(clip.id, speed);
        const now = o.door.read().clips.find((c) => c.id === clip.id);
        if (!now || now.speed !== speed) return { ok: false, message: `The editor did not change the speed of ${clipWords(clip)}. Tell the director plainly.` };
        return { ok: true, message: `${clipWords(clip)} now plays at ${speed}× and runs ${sec(now.duration)} (${sec(now.start)}–${sec(now.end)}). Ctrl+Z puts it back.`, data: { clipId: clip.id, speed, duration: now.duration } };
    },
};

/* ── 2. History ─────────────────────────────────────────────────────────────── */

/** Pure (tested, H-RUN-46): what really changed on the timeline between two reads, clip by clip, BY ID — so an undo /
 *  redo report says what came back, went, or moved (including anything the director didn't expect). '' = nothing. */
export function timelineChangeWords(before: TimelineEditView, after: TimelineEditView): string {
    const was = new Map(before.clips.map((c) => [c.id, c]));
    const now = new Map(after.clips.map((c) => [c.id, c]));
    const lines: string[] = [];
    for (const c of after.clips) {
        const b = was.get(c.id);
        if (!b) lines.push(`back: ${c.id} (${clipWords(c)})`);
        else if (b.trackId !== c.trackId || Math.abs(b.start - c.start) > 0.005 || Math.abs(b.end - c.end) > 0.005) {
            lines.push(`moved: ${c.id} from ${b.trackName ?? 'a track'} ${sec(b.start)}–${sec(b.end)} to ${c.trackName ?? 'a track'} ${sec(c.start)}–${sec(c.end)}`);
        }
    }
    for (const c of before.clips) if (!now.has(c.id)) lines.push(`gone: ${c.id} (${clipWords(c)})`);
    const tb = new Set(before.tracks.map((t) => t.id)), ta = new Set(after.tracks.map((t) => t.id));
    for (const t of after.tracks) if (!tb.has(t.id)) lines.push(`track back: ${t.name}`);
    for (const t of before.tracks) if (!ta.has(t.id)) lines.push(`track gone: ${t.name}`);
    return lines.join('; ');
}

/** Let an undone AD request's other steps (queued right after the first) and the screen catch up before reading back. */
const settle = () => new Promise((r) => setTimeout(r, 60));

export const undoEdit: ADTool = {
    key: 'undoEdit',
    area: 'muybridge',
    label: 'Undo the last change',
    description:
        'Undo the last change — the SAME Ctrl+Z the keyboard does, in the app\'s one undo order: the newest change, wherever it is ' +
        '(a timeline edit, a canvas arrange / card move, a Coverage change, an AD change to the project). Everything the AD did for ONE director ' +
        'request goes back together (five steps for one ask = one undo). The result lists, by clip id, what really came back, ' +
        'went or moved on the timeline — report THAT, never a guess.',
    classification: 'reversible',
    params: [],
    run: async () => {
        const { undoNewest, registerUndoDoor } = await import('@/lib/undo/undo-order');
        // leftovers-ad 10 (live 2026-11-25: "its undo is not open here" for a Coverage step): Coverage keeps its own history
        // (coverage-undo, module-level — no page needed) but never registered a door, so the one order could not reach it.
        // Its door = the SAME coverageUndoDoor the ↶ arrow and Ctrl+Z call (no toast here: the AD says the result).
        const { coverageUndoDoor } = await import('@/lib/undo/coverage-undo');
        registerUndoDoor('coverage', () => coverageUndoDoor('undo', () => {}));
        const door = getTimelineEditDoor();
        const before = door?.read() ?? null;
        const r = undoNewest();
        if (!r.ok) return { ok: false, message: r.message, data: { system: r.system } };
        await settle();
        const after = door?.read() ?? null;
        const changed = before && after ? timelineChangeWords(before, after) : '';
        const where = r.system === 'canvas' ? 'the last canvas change (cards back where they were)' : r.system === 'ad' ? `the AD's project change — ${r.message}`
            : r.system === 'coverage' ? `the last Coverage change — ${r.message}` : 'the last timeline change';
        return {
            ok: true,
            message: `Undid ${where}.${changed ? ` On the timeline — ${changed}.` : before ? ' No clip or track on the timeline moved.' : ''}${after?.canRedo ? ' redoEdit brings the timeline change back.' : ''}`,
            data: { system: r.system, changed, canRedo: after?.canRedo ?? false },
        };
    },
};

export const redoEdit: ADTool = {
    key: 'redoEdit',
    area: 'muybridge',
    label: 'Redo a timeline edit',
    description: 'Redo the timeline change the last undo took back — the SAME Ctrl+Shift+Z the timeline does. The result lists, by clip id, everything that came back or moved — report THAT.',
    classification: 'reversible',
    params: [],
    run: () => {
        const o = open(); if (isResult(o)) return o;
        if (!o.view.canRedo) return { ok: false, message: 'There is no undone timeline change to redo.' };
        o.door.redo();
        const after = o.door.read();
        if (after.canUndo === false) return { ok: false, message: 'The editor did not redo. Tell the director plainly.' };
        const changed = timelineChangeWords(o.view, after);
        return { ok: true, message: changed ? `Redid the timeline change — ${changed}. undoEdit takes it back again.` : 'Redid the step (it changed nothing on the clips, tracks or In/Out).', data: { changed } };
    },
};

/* ── 3. Tracks ──────────────────────────────────────────────────────────────── */

export const addTrack: ADTool = {
    key: 'addTrack',
    area: 'muybridge',
    label: 'Add a track',
    description: 'Add an empty video or sound track to the Muybridge timeline — the SAME "Add track" as the track menu (named V2, A3 …). Returns the new track id. One Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [{ id: 'kind', type: 'enum', options: ['video', 'audio'], required: true, description: '"video" or "audio" (sound).' }],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const kind = String(args.kind ?? '').trim();
        if (kind !== 'video' && kind !== 'audio') return { ok: false, message: 'kind must be "video" or "audio".' };
        const id = o.door.addTrack(kind);
        const t = id ? o.door.read().tracks.find((x) => x.id === id) : undefined;
        if (!t) return { ok: false, message: 'The editor did not add the track. Tell the director plainly.' };
        return { ok: true, message: `Added ${kind === 'audio' ? 'sound' : 'video'} ${trackWords(t)} (id ${t.id}). Ctrl+Z puts it back.`, data: { trackId: t.id, name: t.name } };
    },
};

export const renameTrack: ADTool = {
    key: 'renameTrack',
    area: 'muybridge',
    label: 'Rename a track',
    description: 'Rename a timeline track — the SAME Rename as the track menu. One Ctrl+Z puts the old name back.',
    classification: 'reversible',
    params: [
        { id: 'trackId', type: 'string', required: true, description: 'The track id (readTimeline tracks[].id).' },
        { id: 'name', type: 'string', required: true, description: 'The new name.' },
    ],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const t = findTrack(o.view, args.trackId); if (isResult(t)) return t;
        const name = String(args.name ?? '').trim();
        if (!name) return { ok: false, message: 'The new track name is empty. Nothing was changed.' };
        o.door.renameTrack(t.id, name);
        const now = o.door.read().tracks.find((x) => x.id === t.id);
        if (now?.name !== name) return { ok: false, message: `The editor did not rename ${trackWords(t)}. Tell the director plainly.` };
        return { ok: true, message: `Renamed ${trackWords(t)} to ${name}. Ctrl+Z puts the old name back.`, data: { trackId: t.id, name } };
    },
};

export const deleteTrack: ADTool = {
    key: 'deleteTrack',
    area: 'muybridge',
    label: 'Delete a track',
    description:
        'Delete a whole timeline track and everything on it — the SAME Delete track as the track menu. The last track can\'t go, and a ' +
        'locked track is refused. The app asks the director first with a red button — never ask in words as well. One Ctrl+Z brings it back.',
    classification: 'reversible',
    params: [{ id: 'trackId', type: 'string', required: true, description: 'The track id (readTimeline tracks[].id).' }],
    destroys: (args) => {
        const door = getTimelineEditDoor();
        if (!door) return 'Muybridge isn\'t open, so I can\'t see what this would delete. Delete the track anyway?';
        const view = door.read();
        const t = view.tracks.find((x) => x.id === String(args.trackId ?? '').trim());
        if (!t) return null; // unknown → run() refuses loudly
        const n = view.clips.filter((c) => c.trackId === t.id).length;
        return `Delete ${trackWords(t)}${n ? ` and its ${plural(n, 'clip')}` : ' (it is empty)'}? Ctrl+Z brings it back.`;
    },
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const t = findTrack(o.view, args.trackId); if (isResult(t)) return t;
        if (o.view.tracks.length <= 1) return { ok: false, message: 'That is the only track — the timeline needs at least one. Nothing was deleted.' };
        if (t.locked) return { ok: false, message: `${trackWords(t)} is locked. Nothing was deleted. Unlock it first (setTrackLock) if the director wants it gone.` };
        o.door.deleteTrack(t.id);
        if (o.door.read().tracks.some((x) => x.id === t.id)) return { ok: false, message: `The editor did not delete ${trackWords(t)}. Tell the director plainly.` };
        return { ok: true, message: `Deleted ${trackWords(t)} and everything on it. Ctrl+Z brings it back.`, data: { trackId: t.id } };
    },
};

const trackSwitch = (key: 'setTrackMute' | 'setTrackLock', field: 'muted' | 'locked'): ADTool => {
    const on = field === 'muted' ? 'muted' : 'locked', off = field === 'muted' ? 'unmuted' : 'unlocked';
    return {
        key,
        area: 'muybridge',
        label: field === 'muted' ? 'Mute or unmute a track' : 'Lock or unlock a track',
        description: field === 'muted'
            ? 'Mute or unmute a timeline track — the SAME Mute button as the track header (muted = not heard / not shown on playback). One Ctrl+Z puts it back.'
            : 'Lock or unlock a timeline track — the SAME Lock button as the track header (a locked track can\'t be edited, by the director or the AD). One Ctrl+Z puts it back.',
        classification: 'reversible',
        params: [
            { id: 'trackId', type: 'string', required: true, description: 'The track id (readTimeline tracks[].id).' },
            { id: field, type: 'boolean', required: true, description: `true = ${on}, false = ${off}.` },
        ],
        run: (args) => {
            const o = open(); if (isResult(o)) return o;
            const t = findTrack(o.view, args.trackId); if (isResult(t)) return t;
            if (typeof args[field] !== 'boolean') return { ok: false, message: `${field} must be true or false.` };
            const want = args[field] as boolean;
            if (t[field] === want) return { ok: true, message: `${trackWords(t)} is already ${want ? on : off}. Nothing changed.`, data: { trackId: t.id, [field]: want } };
            if (field === 'muted') o.door.toggleTrackMute(t.id); else o.door.toggleTrackLock(t.id);
            const now = o.door.read().tracks.find((x) => x.id === t.id);
            if (!now || now[field] !== want) return { ok: false, message: `The editor did not set ${trackWords(t)} to ${want ? on : off}. Tell the director plainly.` };
            return { ok: true, message: `${trackWords(t)} is now ${want ? on : off}. Ctrl+Z puts it back.`, data: { trackId: t.id, [field]: want } };
        },
    };
};
export const setTrackMute = trackSwitch('setTrackMute', 'muted');
export const setTrackLock = trackSwitch('setTrackLock', 'locked');

/* ── 4. In / Out ────────────────────────────────────────────────────────────── */

export const setInOut: ADTool = {
    key: 'setInOut',
    area: 'muybridge',
    label: 'Set In / Out points',
    description: 'Set the timeline\'s In and/or Out point in seconds — the SAME marks as the I / O keys (they choose the part that plays and exports). Pass one or both; In must come before Out.',
    classification: 'reversible',
    params: [
        { id: 'inPoint', type: 'number', description: 'In point, seconds on the timeline.' },
        { id: 'outPoint', type: 'number', description: 'Out point, seconds on the timeline.' },
    ],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const hasIn = args.inPoint !== undefined && args.inPoint !== null && args.inPoint !== '';
        const hasOut = args.outPoint !== undefined && args.outPoint !== null && args.outPoint !== '';
        if (!hasIn && !hasOut) return { ok: false, message: 'Give an In point, an Out point, or both (seconds).' };
        const inP = hasIn ? num(args.inPoint) : null, outP = hasOut ? num(args.outPoint) : null;
        if ((hasIn && (inP === null || inP < 0)) || (hasOut && (outP === null || outP < 0))) return { ok: false, message: 'In and Out must be seconds on the timeline (0 or more).' };
        const finalIn = hasIn ? inP : o.view.inPoint, finalOut = hasOut ? outP : o.view.outPoint;
        if (finalIn !== null && finalOut !== null && finalIn >= finalOut) return { ok: false, message: `In (${sec(finalIn)}) must come before Out (${sec(finalOut)}). Nothing was changed.` };
        // The editor nudges a mark that crosses the OTHER current mark, so set them in the order that never crosses.
        const outFirst = hasIn && hasOut && o.view.outPoint !== null && (inP as number) >= o.view.outPoint;
        if (outFirst) { o.door.setOut(outP); o.door.setIn(inP); }
        else { if (hasIn) o.door.setIn(inP); if (hasOut) o.door.setOut(outP); }
        const after = o.door.read();
        const close = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) < 0.005;
        if ((hasIn && !close(after.inPoint, inP)) || (hasOut && !close(after.outPoint, outP))) return { ok: false, message: 'The editor did not take the In/Out marks as asked. Tell the director plainly.' };
        return { ok: true, message: `In ${after.inPoint === null ? 'not set' : sec(after.inPoint)}, Out ${after.outPoint === null ? 'not set' : sec(after.outPoint)}.`, data: { inPoint: after.inPoint, outPoint: after.outPoint } };
    },
};

export const clearInOut: ADTool = {
    key: 'clearInOut',
    area: 'muybridge',
    label: 'Clear In / Out points',
    description: 'Clear the timeline\'s In and Out marks — the SAME Clear In/Out as the Mark menu. Only the marks change; every clip stays.',
    classification: 'reversible',
    params: [],
    run: () => {
        const o = open(); if (isResult(o)) return o;
        if (o.view.inPoint === null && o.view.outPoint === null) return { ok: true, message: 'There are no In/Out marks. Nothing changed.' };
        o.door.clearInOut();
        const after = o.door.read();
        if (after.inPoint !== null || after.outPoint !== null) return { ok: false, message: 'The editor did not clear the In/Out marks. Tell the director plainly.' };
        return { ok: true, message: 'Cleared the In and Out marks; the whole timeline plays and exports again.' };
    },
};

/* ── 5. Clipboard ───────────────────────────────────────────────────────────── */

export const copyClips: ADTool = {
    key: 'copyClips',
    area: 'muybridge',
    label: 'Copy clips',
    description: 'Copy clips — the SAME Ctrl+C as the timeline (it selects exactly those clips, then copies). Nothing on the timeline changes; pasteClips puts the copies down.',
    classification: 'reversible',
    params: [{ id: 'clipIds', type: 'string', required: true, description: 'Comma-separated clip ids (readTimeline clips[].id).' }],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const clips = findClips(o.view, ids(args.clipIds)); if (isResult(clips)) return clips;
        o.door.copy(clips.map((c) => c.id));
        const after = o.door.read();
        if (after.clipboard.length !== clips.length) return { ok: false, message: 'The editor did not copy the clips. Tell the director plainly.' };
        return { ok: true, message: `Copied ${clips.map(clipWords).join(', ')}. pasteClips puts them down at a time.`, data: { copied: clips.length } };
    },
};

export const cutClips: ADTool = {
    key: 'cutClips',
    area: 'muybridge',
    label: 'Cut clips',
    description:
        'Cut clips — the SAME Ctrl+X as the timeline: the clips are copied AND taken out of the timeline (the space stays as a gap); ' +
        'pasteClips puts them down elsewhere. To MOVE a clip use moveClips. Locked tracks refused. The app asks the director first with a red button — never ask in ' +
        'words as well. One Ctrl+Z brings them back.',
    classification: 'reversible',
    params: [{ id: 'clipIds', type: 'string', required: true, description: 'Comma-separated clip ids (readTimeline clips[].id).' }],
    destroys: (args) => {
        const door = getTimelineEditDoor();
        if (!door) return 'Muybridge isn\'t open, so I can\'t see what this would cut. Cut anyway?';
        const view = door.read();
        const what = ids(args.clipIds).map((id) => { const c = view.clips.find((x) => x.id === id); return c ? clipWords(c) : `an unknown clip (${id})`; });
        if (!what.length) return null;
        return `Cut ${what.join(', ')} off the timeline (ready to paste)? The space stays as a gap. Ctrl+Z brings them back.`;
    },
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const clips = findClips(o.view, ids(args.clipIds)); if (isResult(clips)) return clips;
        const locked = refuseLocked(clips); if (locked) return locked;
        o.door.cut(clips.map((c) => c.id));
        const after = o.door.read();
        const still = clips.filter((c) => after.clips.some((x) => x.id === c.id));
        if (still.length || after.clipboard.length !== clips.length) return { ok: false, message: 'The editor did not cut the clips. Tell the director plainly.' };
        return { ok: true, message: `Cut ${clips.map(clipWords).join(', ')} — ready to paste (pasteClips). The space stays as a gap. Ctrl+Z brings them back.`, data: { cut: clips.map((c) => c.id) } };
    },
};

export const pasteClips: ADTool = {
    key: 'pasteClips',
    area: 'muybridge',
    label: 'Paste clips',
    description:
        'Paste the clips last copied (copyClips) at a time in seconds — the SAME Ctrl+V as the timeline (each lands on the track it came from, ' +
        'spaced as copied). ADD, NEVER COVER: if they would land on top of the director\'s clips the tool refuses — pick a free time ' +
        'from readTimeline. To MOVE a clip use moveClips. One Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [{ id: 'time', type: 'number', required: true, description: 'Where the first pasted clip starts, seconds on the timeline.' }],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const time = num(args.time);
        if (time === null || time < 0) return { ok: false, message: 'The paste time must be a number of seconds on the timeline (0 or more).' };
        const cb = o.view.clipboard;
        if (!cb.length) return { ok: false, message: 'Nothing is copied yet. Copy or cut clips first (copyClips / cutClips).' };
        const landing = cb.map((c) => ({ trackId: c.trackId, start: time + c.offset, end: time + c.offset + c.duration }));
        const lockedTrack = o.view.tracks.find((t) => t.locked && landing.some((l) => l.trackId === t.id));
        if (lockedTrack) return { ok: false, message: `The clips would land on ${trackWords(lockedTrack)}, which is locked. Nothing was pasted.` };
        const under = clipsUnder(o.view, landing);
        if (under.length) return tooBusy(under, `Pasting at ${sec(time)}`);
        o.door.paste(time);
        const after = o.door.read();
        const added = after.clips.length - o.view.clips.length;
        if (added <= 0) return { ok: false, message: 'The editor did not paste (the copied clips\' media may be gone from the project). Tell the director plainly.' };
        return { ok: true, message: `Pasted ${plural(added, 'clip')} at ${sec(time)}. Ctrl+Z puts it back.`, data: { time, pasted: added } };
    },
};

export const duplicateClips: ADTool = {
    key: 'duplicateClips',
    area: 'muybridge',
    label: 'Duplicate clips',
    description:
        'Duplicate clips — the SAME Duplicate as the timeline: each copy lands right after its clip on the same track. ADD, NEVER ' +
        'COVER: if a copy would land on top of the director\'s clips the tool refuses (copyClips + pasteClips at a free time instead). ' +
        'Locked tracks refused. One Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [{ id: 'clipIds', type: 'string', required: true, description: 'Comma-separated clip ids (readTimeline clips[].id).' }],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const clips = findClips(o.view, ids(args.clipIds)); if (isResult(clips)) return clips;
        const locked = refuseLocked(clips); if (locked) return locked;
        // H-RUN-47: a copy owns its sound — the editor copies each clip's linked pieces with it (same offset), so their
        // landing spots must be free too.
        const asked = new Set(clips.map((c) => c.id));
        const partners = clips.flatMap((c) => c.linkedClipIds.filter((l) => !asked.has(l)).map((l) => ({ p: o.view.clips.find((x) => x.id === l), by: c.duration })))
            .filter((x): x is { p: NonNullable<typeof x.p>; by: number } => !!x.p);
        const spots = [...clips.map((c) => ({ trackId: c.trackId, start: c.end, end: c.end + c.duration })),
            ...partners.map(({ p, by }) => ({ trackId: p.trackId, start: p.start + by, end: p.end + by }))];
        const under = clipsUnder(o.view, spots);
        if (under.length) return tooBusy(under, 'A copy right after the clip (or its sound copy)');
        o.door.duplicate(clips.map((c) => c.id));
        const added = o.door.read().clips.length - o.view.clips.length;
        if (added < clips.length) return { ok: false, message: 'The editor did not duplicate the clips. Tell the director plainly.' };
        const withSound = partners.length ? ` Each copy has its OWN sound copy (${plural(partners.length, 'piece')}) — editing a copy never touches the original.` : '';
        return { ok: true, message: `Duplicated ${clips.map(clipWords).join(', ')} — each copy sits right after its clip.${withSound} Ctrl+Z puts it back.`, data: { duplicated: clips.length, soundCopies: partners.length } };
    },
};

/* ── 6. Move ────────────────────────────────────────────────────────────────── */

export const moveClips: ADTool = {
    key: 'moveClips',
    area: 'muybridge',
    label: 'Move a clip',
    description:
        'Move a clip to a new start time (and optionally another track of the same kind) — the SAME move as dragging the clip on ' +
        'the timeline: its linked pieces (its sound) move by the same time, its shot card stays with it (same clip id). ADD, NEVER ' +
        'COVER: if it would land on top of the director\'s clips the tool refuses — pick a free time from readTimeline. Locked ' +
        'tracks refused. Reports the real new start. One Ctrl+Z puts it back. Use this to move a clip (never a copy + paste: that makes a second clip).',
    classification: 'reversible',
    params: [
        { id: 'clipId', type: 'string', required: true, description: 'The clip id (readTimeline clips[].id).' },
        { id: 'time', type: 'number', required: true, description: 'The new start, seconds on the timeline.' },
        { id: 'trackId', type: 'string', description: 'Optional: the track to move it to (readTimeline tracks[].id). Missing = same track.' },
    ],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const found = findClips(o.view, ids(args.clipId)); if (isResult(found)) return found;
        const clip = found[0];
        const time = num(args.time);
        if (time === null || time < 0) return { ok: false, message: 'The new start must be a number of seconds on the timeline (0 or more).' };
        let track: Track | undefined = o.view.tracks.find((t) => t.id === clip.trackId);
        if (args.trackId !== undefined && args.trackId !== null && String(args.trackId).trim()) {
            const t = findTrack(o.view, args.trackId); if (isResult(t)) return t;
            if (t.kind !== (track?.kind ?? t.kind) || t.subtitle) return { ok: false, message: `${clipWords(clip)} can't go on ${trackWords(t)} — a clip moves only to a track of its own kind. Nothing was moved.` };
            track = t;
        }
        // The move takes its linked pieces along (by id), so every one of them is checked too.
        const group = new Map<string, Clip>([[clip.id, clip]]);
        for (const queue = [clip]; queue.length;) {
            for (const l of queue.pop()!.linkedClipIds) {
                const c = o.view.clips.find((x) => x.id === l);
                if (c && !group.has(c.id)) { group.set(c.id, c); queue.push(c); }
            }
        }
        const locked = refuseLocked([...group.values()]); if (locked) return locked;
        if (track?.locked) return { ok: false, message: `${trackWords(track)} is locked. Nothing was moved. Unlock it first (setTrackLock) if the director wants it.` };
        const dt = time - clip.start;
        if ([...group.values()].some((c) => c.start + dt < -0.0005)) return { ok: false, message: `Its linked sound would start before 0 s. Nothing was moved. Pick a later time.` };
        if (Math.abs(dt) < 0.0005 && track?.id === clip.trackId) return { ok: true, message: `${clipWords(clip)} already starts at ${sec(time)}. Nothing changed.`, data: { clipId: clip.id, start: clip.start } };
        const others = { ...o.view, clips: o.view.clips.filter((c) => !group.has(c.id)) };
        const landing = [...group.values()].map((c) => ({ trackId: c.id === clip.id ? (track?.id ?? c.trackId) : c.trackId, start: c.start + dt, end: c.end + dt }));
        const under = clipsUnder(others, landing);
        if (under.length) return tooBusy(under, `Moving it to ${sec(time)}`);
        o.door.move(clip.id, time, track?.id !== clip.trackId ? track?.id : undefined);
        const now = o.door.read().clips.find((c) => c.id === clip.id);
        if (!now) return { ok: false, message: `${clipWords(clip)} is no longer on the timeline after the move. Tell the director plainly.` };
        if (Math.abs(now.start - time) > 0.01 || now.trackId !== (track?.id ?? clip.trackId)) return { ok: false, message: `The editor did not move ${clipWords(clip)} as asked (it now starts at ${sec(now.start)} on ${now.trackName ?? 'a track'}). Tell the director plainly.` };
        const linked = group.size - 1;
        return { ok: true, message: `Moved ${clipWords(clip)}: it now starts at ${sec(now.start)} on ${now.trackName ?? 'its track'}${linked ? ` (its ${plural(linked, 'linked piece')} moved with it)` : ''}. Ctrl+Z puts it back.`, data: { clipId: clip.id, start: now.start, end: now.end, trackId: now.trackId } };
    },
};

/* F-9 (Axon paid run 2026-11-23: the AD could not leave "Timeline — Finished"): open another timeline BY NAME —
   the SAME as clicking its tab (door.switchTimeline = openTimelineTab + switchActiveTimeline). The name is matched
   once (case, spaces and - – — the same), then everything is by id; unknown → refused with the real names. */
export const nameKey = (v: string) => v.toLowerCase().replace(/[-–—]+/g, '-').replace(/\s+/g, ' ').replace(/\s*-\s*/g, ' - ').trim();
/** Pure (tested): the timeline named (or its id), or the plain refusal listing every timeline by name. */
export function findTimeline(view: Pick<TimelineEditView, 'timelines'>, wanted: unknown): { id: string; name: string } | ADToolResult {
    const w = String(wanted ?? '').trim();
    const names = view.timelines.map((t) => `"${t.name}"`).join(', ') || 'none';
    if (!w) return { ok: false, message: `Say which timeline to open. The timelines are: ${names}.` };
    const hit = view.timelines.find((t) => t.id === w) ?? view.timelines.filter((t) => nameKey(t.name) === nameKey(w)).find((_, i, all) => all.length === 1);
    return hit ?? { ok: false, message: `There is no timeline "${w}"${view.timelines.filter((t) => nameKey(t.name) === nameKey(w)).length > 1 ? ' (two timelines have that name — pass its id)' : ''}. Nothing was changed. The timelines are: ${names}.` };
}

export const switchTimeline: ADTool = {
    key: 'switchTimeline',
    area: 'muybridge',
    label: 'Open another timeline',
    description: 'Open another timeline of the film by its name (e.g. "Timeline", "Timeline — Finished") — the SAME as clicking its tab ' +
        'above the timeline. readTimeline says which one is open and the others (timeline, otherTimelines). Nothing on any timeline changes.',
    classification: 'reversible',
    params: [{ id: 'timeline', type: 'string', required: true, description: 'The timeline\'s name as the tab shows it (or its id from readTimeline).' }],
    run: (args) => {
        const o = open(); if (isResult(o)) return o;
        const t = findTimeline(o.view, args.timeline); if (isResult(t)) return t;
        if (o.view.timeline?.id === t.id) return { ok: true, message: `"${t.name}" is already the open timeline.`, data: { timelineId: t.id, name: t.name } };
        o.door.switchTimeline(t.id);
        const now = o.door.read().timeline;
        if (now?.id !== t.id) return { ok: false, message: `The editor did not open "${t.name}" — "${now?.name ?? 'no timeline'}" is still open. Tell the director plainly.` };
        return { ok: true, message: `Opened the timeline "${t.name}"${o.view.timeline ? ` — "${o.view.timeline.name}" is still there, unchanged` : ''}.`, data: { timelineId: t.id, name: t.name } };
    },
};

/** Appended at the END of AD_TOOLS (ad-tools.ts) so the cached tool prefix stays byte-identical. */
export const AD_TIMELINE_EDIT_TOOLS: readonly ADTool[] = [
    splitClip, trimClip, rippleDelete, setClipSpeed,
    undoEdit, redoEdit,
    addTrack, renameTrack, deleteTrack, setTrackMute, setTrackLock,
    setInOut, clearInOut,
    copyClips, cutClips, pasteClips, duplicateClips,
];
