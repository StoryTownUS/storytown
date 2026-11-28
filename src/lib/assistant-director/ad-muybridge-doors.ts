/* ─── muybridge-page (owner GO 2026-11-25 autopilot): AD doors for the canvas's kept actions that had none ───
   (audit docs/ad/muybridge-doors.md; the 2026-11-10 NEXT rows of docs/ad/muybridge-canvas-doors.md). ONE ACTION,
   TWO DOORS — each tool calls the SAME function the menu calls, through getCanvasCardDoors() (muybridge-handle):
     addDraftShot      = canvas right-click → Make → Shot (a draft shot card, not on the timeline) → MuybridgeNodeGraph addDraftShotAt
     addCardToTimeline = a card's right-click "Add to timeline"                                   → MuybridgeNodeGraph addNodeToTimeline
                         → the timeline sink → overwrite-at-playhead (Premiere's Overwrite at the playhead on V1 / A1, ONE Ctrl+Z)
     setPlayhead       = the timeline ruler's right-click "Move playhead here" (TrackRulerMenu onPlayhead → the panel's
                         setCurrentTime → actions.setCurrentTime) → getTimelineEditDoor().setPlayhead (muybridge-playhead 2026-11-26)
   muybridge-playhead (live 2026-11-26): the AD promised "at 10 seconds" while the playhead sat at 0 — so the placement
   ask card and result name the REAL playhead time and what it covers, and the AD can move the playhead first.
   Cards by the director's words through THE lookup (TARGET_PARAMS card / nearCardId = 'canvas-card'); `says` = the
   card's name in the director's words — a card whose name does not fit is refused with the cards that do.
   Read-backs: ad-read-backs-muybridge-doors (MUYBRIDGE_DOOR_READ_BACKS, in CONFIRMS) — the segment store / the timeline, by id. */
import type { ADTool, ADToolResult } from './ad-types';
import { getCanvasCardDoors, getTimelineEditDoor, getMuybridgeReader } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import { clipWords } from './ad-timeline-edit-tools';
import type { TimelineEditView } from '@/components/vpb/ltx/timeline-edit-door';

const fail = (message: string, errorKind?: ADToolResult['errorKind']): ADToolResult => ({ ok: false, message, ...(errorKind ? { errorKind } : {}) });
const CLOSED = 'Muybridge\'s canvas isn\'t open, so there is nowhere to put it. Open it first (openSection muybridge). Nothing was changed.';

const SPOT_PARAMS = [
    { id: 'nearCardId', type: 'string', description: 'Put it just right of this canvas card (an id or name from readCanvas).' },
    { id: 'x', type: 'number', description: 'Canvas x (with y). Leave both out to land in the middle of the view.' },
    { id: 'y', type: 'number', description: 'Canvas y (with x).' },
] as const;

/** Seconds as m:ss.f ("0:10.0"). */
export const mmss = (t: number) => { const d = Math.round(t * 10); return `${Math.floor(d / 600)}:${((d % 600) / 10).toFixed(1).padStart(4, '0')}`; };
const EPS = 0.01;
type EditClip = TimelineEditView['clips'][number];

/** A clip's plain name: the shot it (or a clip linked to it) belongs to — "Shot 1C" — else its file name, else its
 *  track + time. Never an id. Reads THE lookup's world (the Muybridge reader + the segment store). */
async function clipNamer(): Promise<(c: EditClip) => string> {
    const [{ liveWorld }, { shotName, withoutIds }] = await Promise.all([import('./ad-lookup'), import('./ad-plain-names')]);
    const w = await liveWorld(new Set(['clip']));
    return (c) => {
        for (const id of [c.id, ...c.linkedClipIds]) {
            const g = w.timeline?.segments.find((s) => s.clipId === id);
            if (g) return shotName(g.id, w.segments);
        }
        const snap = w.timeline?.clips.find((x) => x.id === c.id);
        const n = withoutIds(snap?.name || snap?.assetName || '');
        return n ? `"${n}"` : clipWords(c);
    };
}
const names = (cs: EditClip[], name: (c: EditClip) => string) => [...new Set(cs.map(name))].join(', ');
const endOf = (v: TimelineEditView) => Math.max(0, ...v.clips.map((c) => c.end));

/** Same reading as ad-canvas-card-tools spotFrom (x and y together, or neither). */
function spotFrom(args: Record<string, unknown>): { ok: true; at: { x?: number; y?: number; nearNodeId?: string } } | { ok: false; message: string } {
    const near = String(args.nearCardId ?? '').trim();
    const hasX = args.x != null, hasY = args.y != null;
    if (hasX !== hasY) return { ok: false, message: 'Give both x and y for a spot on the canvas (or neither).' };
    if (hasX && (!Number.isFinite(Number(args.x)) || !Number.isFinite(Number(args.y)))) return { ok: false, message: 'x and y must be numbers.' };
    return { ok: true, at: { ...(near ? { nearNodeId: near } : {}), ...(hasX ? { x: Number(args.x), y: Number(args.y) } : {}) } };
}

export const addDraftShot: ADTool = {
    key: 'addDraftShot',
    area: 'muybridge',
    label: 'Add a draft shot card to the canvas',
    description: 'Put a new EMPTY shot card on the Muybridge canvas — the SAME as the canvas right-click ' +
        'Make → Shot. With a timeline open, Muybridge also puts it at the END of that timeline at once (every new shot card does). ' +
        'Wire a picture into it, or use addShot to make a shot at a chosen time. ' +
        'Free. Returns the card id.',
    classification: 'reversible',
    params: [...SPOT_PARAMS],
    run: (args) => {
        const spot = spotFrom(args);
        if (!spot.ok) return fail(spot.message, 'bad-params');
        const doors = getCanvasCardDoors();
        if (!doors?.addDraftShot) return fail(CLOSED);
        const r = doors.addDraftShot(spot.at);
        if (!r.ok) return fail(`No shot card added: ${r.error}`);
        const segId = r.cardId.replace(/^segment-/, '');
        if (!useSegments.getState().segments.some((s) => s.id === segId)) return fail('I asked the canvas for a shot card but no new shot is there.');
        return { ok: true, message: `Added a new shot card (card ${r.cardId}); with a timeline open it also goes at the timeline's end.`, say: 'Added a new shot card — with a timeline open it also goes at the timeline\'s end.', data: { cardId: r.cardId, segmentId: segId } };
    },
};

export const addCardToTimeline: ADTool = {
    key: 'addCardToTimeline',
    area: 'muybridge',
    label: 'Put a canvas card\'s clip or sound on the timeline',
    description: 'A canvas card\'s right-click "Add to timeline" — the SAME door: the card\'s clip (or sound) goes on the timeline ' +
        'at the PLAYHEAD on V1 (sound: A1), as Premiere\'s Overwrite — it COVERS what sits there (the app asks first). ' +
        'For a shot use sendShotsToTimeline; for an Assets item placeMediaOnTimeline. One Ctrl+Z takes it off. ' +
        'To place it somewhere else, call setPlayhead first — never tell the director a time the playhead is not at.',
    classification: 'reversible',
    params: [
        { id: 'card', type: 'string', required: true, description: 'The card: its id or name from readCanvas.' },
        { id: 'says', type: 'string', description: 'Optional: the card\'s name in the director\'s words (a check — a card whose name does not fit is refused).' },
    ],
    // leftovers-ad 3 (live 2026-11-26: the ask card offered an Upscale card, then "This card has no clip or sound"): the card
    // menu's own test (hasClipOrSound = its hasMedia) runs BEFORE the ask; a tool card is pointed at its own Send button.
    precheck: async (args) => {
        const cardId = String(args.card ?? '').trim();
        const doors = getCanvasCardDoors();
        const node = cardId ? doors?.read(cardId) : null;
        if (!node || !doors?.hasClipOrSound || doors.hasClipOrSound(cardId)) return null; // run() says what is wrong, loudly
        const { toolCardKindOf } = await import('./ad-tool-card-picks');
        const instead = toolCardKindOf(node)
            ? 'A tool card\'s result goes back onto its own shot as a new version with the card\'s "Send to timeline" (sendToolCardToTimeline — it asks first).'
            : 'Make its clip first, or put a Bin item on the timeline with placeMediaOnTimeline.';
        return `${await cardName(cardId)} has no clip or sound "Add to timeline" can place — nothing was asked and nothing was changed. ${instead}`;
    },
    // Honesty #7: Overwrite covers the director's clips under the playhead → always ask (the red button).
    // muybridge-playhead (2026-11-26): the card says WHERE — the real playhead time, read live, and what it covers there.
    // ponytail: asks even when the spot is empty; a dry-run of overwriteAtPlayhead would make it ask only when something is covered.
    destroys: async (args) => {
        const cardId = String(args.card ?? '').trim();
        const card = await cardName(cardId);
        const d = (getCanvasCardDoors()?.read(cardId)?.data ?? {}) as Record<string, unknown>;
        // the card's length = what addNodeToTimeline hands the sink (durationSeconds ?? motionState.duration)
        const len = Number(d.durationSeconds ?? (d.motionState as Record<string, unknown> | undefined)?.duration);
        const forLen = len > 0 ? `${Math.round(len * 10) / 10} s` : 'the card\'s length';
        const view = getTimelineEditDoor()?.read();
        const t = view?.playhead;
        if (!view || typeof t !== 'number' || !Number.isFinite(t)) {
            return `Put ${card} on the timeline at the playhead (its time could not be read)? Like the card's "Add to timeline", it covers whatever sits there on V1 / A1 for ${forLen}. One Ctrl+Z takes it back.`;
        }
        const reach = len > 0 ? t + len : t + EPS; // unknown length → what sits under the playhead
        const under = view.clips.filter((c) => (c.trackName === 'V1' || c.trackName === 'A1') && c.start < reach - EPS / 2 && c.end > t + EPS);
        // leftovers-ad 5 (live: "Nothing is covered" over Shot 1E's empty slot at 10–15 s): a shot with no clip yet under the
        // reach is named too — "Shot 1E (no clip yet)" (the Muybridge reader's shots, by id).
        const slots = (getMuybridgeReader()?.()?.segments ?? []).filter((g) => (!g.clipId || !view.clips.some((c) => c.id === g.clipId)) && g.start < reach - EPS / 2 && g.end > t + EPS);
        let covers: string;
        if (under.length || slots.length) {
            const tracks = [...new Set(under.map((c) => c.trackName))].sort((a, b) => (a === 'V1' ? -1 : b === 'V1' ? 1 : 0)).join(' / ');
            const { shotName } = await import('./ad-plain-names');
            const empty = slots.map((g) => `${shotName(g.id, useSegments.getState().segments)} (no clip yet)`);
            covers = `It covers ${[...(under.length ? [`${names(under, await clipNamer())} on ${tracks}`] : []), ...empty].join(' and ')} for ${forLen}.`;
        } else covers = t >= endOf(view) - EPS ? 'Nothing is covered (end of the timeline).'
            : `Nothing sits at ${mmss(t)} on V1 / A1${len > 0 ? '' : ' — for the card\'s length it covers whatever comes after'}.`;
        return `Put ${card} on the timeline at ${mmss(t)}? ${covers} One Ctrl+Z takes it back.`;
    },
    run: async (args) => {
        const cardId = String(args.card ?? '').trim();
        if (!cardId) return fail('Which card? Give its id or name (readCanvas lists them). Nothing was changed.', 'bad-params');
        const doors = getCanvasCardDoors();
        if (!doors?.addToTimeline) return fail(CLOSED);
        const node = doors.read(cardId);
        if (!node) return fail(`There is no card "${cardId}" on the canvas. Re-read with readCanvas. Nothing was changed.`, 'wrong-target');
        const says = String(args.says ?? '').trim();
        if (says) {
            const { liveWorld, resolveTarget } = await import('./ad-lookup');
            const hit = resolveTarget('canvas-card', says, await liveWorld(new Set(['canvas-card'])));
            if (hit.status !== 'one' || hit.target.id !== cardId) {
                const fits = hit.status === 'one' ? hit.target.plainName : hit.status === 'several' ? hit.choices.map((c) => c.plainName).join(', ') : 'no card';
                return fail(`Card ${cardId} is not "${says}" — "${says}" fits ${fits}. Nothing was changed.`, 'wrong-target');
            }
        }
        const edit = getTimelineEditDoor();
        const before = new Set((edit?.read()?.clips ?? []).map((c) => c.id));
        let line: string;
        try { line = await doors.addToTimeline(cardId); } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
        const added = (getTimelineEditDoor()?.read()?.clips ?? []).filter((c) => !before.has(c.id));
        const clipIds = added.map((c) => c.id);
        const starts = added.map((c) => c.start).filter(Number.isFinite);
        const start = starts.length ? Math.min(...starts) : null;
        const where = start == null ? 'Its new clip could not be read back on the timeline.' : `It starts at ${mmss(start)}.`;
        return { ok: true, message: `${line} ${where} One Ctrl+Z takes it off.`, data: { cardId, clipIds, line, start } };
    },
};

/** A card's plain name (readCanvas's on-screen name through THE lookup), else its label; never its id. */
export async function cardName(cardId: string): Promise<string> {
    const { liveWorld, candidatesOf } = await import('./ad-lookup');
    const w = await liveWorld(new Set(['canvas-card']));
    const d = (getCanvasCardDoors()?.read(cardId)?.data ?? {}) as Record<string, unknown>;
    const { withoutIds } = await import('./ad-plain-names');
    const name = candidatesOf('canvas-card', w)?.find((c) => c.id === cardId)?.plainName
        || withoutIds(String(d.label || d.shotLabel || d.derivedLabel || ''));
    return name && !(cardId && name.includes(cardId)) ? name : 'this card\'s clip';
}

const TL_CLOSED = 'Muybridge is not open, so there is no playhead to move. Open it first (openSection muybridge). The playhead did not move.';
const FRAME = 1 / 24; // ponytail: ±1 frame at 24 fps (the most lenient common rate); read the timeline's fps if a stricter check matters

export const setPlayhead: ADTool = {
    key: 'setPlayhead',
    area: 'muybridge',
    label: 'Move the timeline playhead',
    description: 'Move the Muybridge timeline\'s playhead — the SAME as the ruler\'s right-click "Move playhead here". ' +
        'atSec = seconds on the timeline, OR after = a shot or clip in the director\'s words ("Shot 1C") → its end. ' +
        'Past the end stops at the end. Free, nothing on the timeline changes. Use it before addCardToTimeline / pasteClips to place at a time.',
    classification: 'reversible',
    params: [
        { id: 'atSec', type: 'number', description: 'Seconds on the timeline (0 or more).' },
        { id: 'after', type: 'string', description: 'Or: a shot / clip ("Shot 1C", "the music clip") — the playhead goes to its end.' },
    ],
    run: async (args) => {
        const door = getTimelineEditDoor();
        if (!door) return fail(TL_CLOSED);
        const hasAt = args.atSec != null && String(args.atSec).trim() !== '';
        const after = String(args.after ?? '').trim();
        if (hasAt === !!after) return fail('Give atSec (seconds) or after (a shot or clip) — one of them. The playhead did not move.', 'bad-params');
        const view = door.read();
        const length = endOf(view);
        let t: number, clamped = '';
        if (after) {
            const { liveWorld, resolveTarget, severalQuestion } = await import('./ad-lookup');
            const hit = resolveTarget('clip', after, await liveWorld(new Set(['clip'])));
            if (hit.status === 'several') return fail(severalQuestion(after, hit.choices).replace('Nothing was changed.', 'The playhead did not move.'), 'ask-director');
            if (hit.status === 'none') return fail(`${hit.reason} The playhead did not move.`, 'wrong-target');
            const group = new Set(hit.target.group ?? [hit.target.id]);
            const ends = view.clips.filter((c) => group.has(c.id)).map((c) => c.end);
            if (!ends.length) return fail(`${hit.target.plainName} is not on the open timeline. The playhead did not move.`, 'wrong-target');
            t = Math.max(...ends);
        } else {
            const n = typeof args.atSec === 'number' ? args.atSec : Number(String(args.atSec).trim());
            if (!Number.isFinite(n) || n < 0) return fail(`"${String(args.atSec)}" is not a time on the timeline — give seconds, 0 or more. The playhead did not move.`, 'bad-params');
            t = Math.min(n, length);
            if (n > length) clamped = ` (the timeline is only ${mmss(length)} long, so it stops at its end)`;
        }
        door.setPlayhead(t);
        const now = door.read().playhead;
        if (!(Math.abs(now - t) <= FRAME)) return fail(`I asked the timeline to move the playhead to ${mmss(t)}, but it is still at ${mmss(now)}. Nothing else changed — tell the director plainly.`);
        const name = await clipNamer();
        const v1 = view.clips.filter((c) => c.trackName === 'V1');
        const on = v1.filter((c) => c.start <= t + EPS && t < c.end - EPS);
        const ending = v1.filter((c) => Math.abs(c.end - t) <= EPS);
        const atEnd = t >= length - EPS;
        const starting = on.filter((c) => Math.abs(c.start - t) <= EPS);
        const here = ending.length && starting.length ? `the end of ${names(ending, name)} and the start of ${names(starting, name)}`
            : on.length ? `on ${names(on, name)}` : ending.length ? `the end of ${names(ending, name)}` : atEnd ? 'the end of the timeline' : 'an empty spot on V1';
        const tail = atEnd && !on.length && ending.length ? ' (the end of the timeline)' : '';
        return { ok: true, message: `Moved the playhead to ${mmss(t)} — ${here}${tail}${clamped}.`, data: { time: t } };
    },
};

/** rehearsal 5 G7 (live 2026-11-28: a version sent onto Shot A's switched-off clip showed nothing, said nowhere): the clip
 *  menu's Enable / Disable (ClipContextMenu → timeline-edit-door setClipsEnabled — ONE Ctrl+Z step) for one clip, read back. */
export const setClipOn: ADTool = {
    key: 'setClipOn',
    area: 'muybridge',
    label: 'Turn a timeline clip on or off',
    description: 'Turn a timeline clip ON or OFF — the SAME as the clip menu\'s Enable / Disable. A clip that is off stays where ' +
        'it is but plays, sounds and exports nothing (readTimeline says each clip\'s on / off). Free, one Ctrl+Z takes it back.',
    classification: 'reversible',
    params: [
        { id: 'clipId', type: 'string', required: true, description: 'The clip (an id from readTimeline, or a shot / clip in the director\'s words).' },
        { id: 'on', type: 'boolean', required: true, description: 'true = turn it on (plays again), false = turn it off.' },
    ],
    run: async (args) => {
        const door = getTimelineEditDoor();
        if (!door) return fail('Muybridge is not open, so there is no timeline clip to turn on or off. Open it first (openSection muybridge). Nothing changed.');
        const id = String(args.clipId ?? '').trim();
        const on = !(args.on === false || String(args.on).toLowerCase() === 'false');
        const c = door.read().clips.find((x) => x.id === id);
        if (!c) return fail(`There is no clip "${id}" on the open timeline — readTimeline lists the clips. Nothing changed.`, 'wrong-target');
        if (c.locked) return fail(`That clip is on ${c.trackName ?? 'a track'}, which is locked — unlock the track first. Nothing changed.`, 'bad-params');
        const name = (await clipNamer())(c);
        if (c.on === on) return { ok: true, message: `${name} is already ${on ? 'on' : 'off'} — nothing changed.`, data: { clipId: id, on } };
        door.setClipsEnabled([id], on);
        if (door.read().clips.find((x) => x.id === id)?.on !== on) return fail(`I asked the timeline to turn ${name} ${on ? 'on' : 'off'}, but it did not change. Nothing else changed — tell the director plainly.`);
        return { ok: true, message: on ? `Turned ${name} ON — it plays again.` : `Turned ${name} OFF — it stays put but plays nothing.`, data: { clipId: id, on } };
    },
};

/** In registry order (appended LAST in AD_TOOLS so the cached tool prefix stays byte-identical). */
export const AD_MUYBRIDGE_DOOR_TOOLS: ADTool[] = [addDraftShot, addCardToTimeline, setPlayhead];
