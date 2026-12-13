/* ─── ONE LOOKUP (owner plan 2026-11-25, boards/operations.md "Graph = one lookup inside tool calls") ───
   The AD's words ("1A", "Shot B", a segment id, "Shot 1A take 2", "end of V1", "after Shot 1B") → EXACTLY one target
   before a tool changes anything. Three answers, never a guess:
     one     → the target (its id for the tool, its plain name for the director),
     none    → the plain reason (nothing changed),
     several → the choices by plain name — the AD asks the director which.
   Never a first match: two Muybridge shots linked to one Storyboard shot is `several`, not the first one found.
   Reuses: storyboardRowOf (ad-muybridge-tools), shotName / storyboardShotName / storyboardCodeOf (ad-plain-names),
   the Muybridge reader's snapshot (tracks, clips, takeFacts). Plain names only in what the director hears.
   ad-lookup-2 kinds, each on the app's OWN finder: Bible cards = entity-name-key `findBibleCard` (its `choices`);
   scenes = ad-coverage-tools `scenesNamed` (sceneIdOf's matcher); timelines = ad-timeline-edit-tools `nameKey`
   (findTimeline's); canvas cards = ad-canvas-read `canvasCardRows` + `rowMatches` (readCanvas's rows); clips / tracks =
   the Muybridge reader's snapshot + `clipWords`; Bin items = the project's binAssets by id / label. */
import type { BibleEntity, BinAsset, Scene, ShotRow } from '@/lib/schema';
import type { TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { findBibleCard } from '@/lib/entity-name-key';
import { shotName, storyboardShotName, withoutIds, type NumberedShot } from './ad-plain-names';
import { storyboardRowOf } from './ad-muybridge-tools';
import { scenesNamed } from './ad-coverage-tools';
import { nameKey as timelineNameKey, clipWords } from './ad-timeline-edit-tools';
import { rowMatches, type CanvasCardRow } from './ad-canvas-read';
import { pickRow, rowName } from './ad-story-rows';

export type LookupKind = 'storyboard-shot' | 'muybridge-shot' | 'take' | 'track-position'
    // ad-lookup-2
    | 'bible-card' | 'bible-person' | 'bible-place' | 'bin-item' | 'clip' | 'track' | 'timeline' | 'canvas-card' | 'scene' | 'play-shot'
    // write-page (2026-11-26): Story → Beats / Story → Treatment rows, by number or words (ad-write-doors pickRow)
    | 'story-beat' | 'treatment-section';
export interface LookupChoice { id: string; plainName: string }
/** `id` = what the tool gets (row id / segment id / segment id for a take / track id for a position). */
export interface LookupTarget extends LookupChoice { segmentId?: string; take?: number; trackId?: string; start?: number;
    /** ad-lookup-3 (G-37): a shot named as a clip → its clip + linked pieces (the set the editor's drag moves), by id. */
    group?: string[] }
export type Lookup =
    | { status: 'one'; target: LookupTarget }
    | { status: 'none'; reason: string }
    | { status: 'several'; choices: LookupChoice[] };

type Seg = NumberedShot & { duration?: number; trackId?: string; timelineId?: string };
type SceneScript = { sceneId: string; number: number; heading: string };
export interface LookupWorld {
    project: { scenes: readonly Scene[]; shotRows: readonly ShotRow[]; bibleEntities?: readonly BibleEntity[]; binAssets?: readonly BinAsset[] } | null | undefined;
    segments: readonly Seg[];
    /** The Muybridge reader's snapshot — null when Muybridge is closed (takes / track positions / clips / tracks need it). */
    timeline?: Pick<TimelineSnapshot, 'tracks' | 'clips' | 'segments'> & Partial<Pick<TimelineSnapshot, 'takeFacts' | 'timeline' | 'otherTimelines'>> | null;
    /** readCanvas's rows — null when the canvas is closed; undefined = not read (a sync caller). */
    canvas?: readonly CanvasCardRow[] | null;
    /** The screenplay's scenes (coverage-actions currentSceneScripts) + the loose Coverage-card scenes (by id only). */
    scenes?: readonly SceneScript[];
    looseScene?: (id: string) => boolean;
    /** The edit door's clips with their links (getTimelineEditDoor().read().clips) — the shot-as-clip group (G-37). */
    editClips?: () => ReadonlyArray<{ id: string; linkedClipIds?: readonly string[] }> | null | undefined;
    /** The open story's beats / treatment sections (story store) — read by liveWorld only when a tool's row needs them. */
    story?: { beats: readonly { id: string; text: string }[]; treatment: readonly { id: string; text: string }[] } | null;
}

/** The app now: the project store, the segment store, the Muybridge reader, readCanvas's rows, the screenplay's scenes.
 *  `needs` = the kinds a tool's row uses (ad-target-check kindsOf) — the canvas and the scenes are read only when needed. */
export async function liveWorld(needs?: ReadonlySet<LookupKind>): Promise<LookupWorld> {
    const [{ useProjectStore }, { useSegments }, { getMuybridgeReader, getCanvasCardDoors, getTimelineEditDoor }] = await Promise.all([
        import('@/stores/project-store'), import('@/stores/segment-store'), import('@/components/vpb/ltx/muybridge-handle'),
    ]);
    const read = getMuybridgeReader();
    const project = useProjectStore.getState().project;
    const world: LookupWorld = { project, segments: useSegments.getState().segments, timeline: read ? read() : null, editClips: () => getTimelineEditDoor()?.read()?.clips };
    if (!needs || needs.has('canvas-card')) {
        const list = getCanvasCardDoors()?.list?.();
        const { canvasCardRows, liveContext } = await import('./ad-canvas-read');
        world.canvas = list ? canvasCardRows(list.nodes, list.edges, await liveContext()) : null;
    }
    if ((!needs || needs.has('scene')) && project) {
        const cov = await import('@/components/coverage/coverage-actions');
        world.scenes = cov.currentSceneScripts();
        world.looseScene = (id) => !!cov.looseSceneScript(id);
    }
    if (!needs || needs.has('story-beat') || needs.has('treatment-section')) {
        const doc = (await import('./ad-story-tools')).storyDoc(); // lazy: the story store subscribes to the project store on load
        world.story = doc ? { beats: doc.beats, treatment: doc.treatment } : null;
    }
    return world;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const one = (target: LookupTarget): Lookup => ({ status: 'one', target });

/** 0 → none (reason), 1 → one, more → several. ad-lookup-2 (step 4): choices that share a plain name get `apart(id)` added
 *  — what tells them apart ("Shot 1A on Timeline — Finished"), never a list position. Deduped by id. */
function pickOf(foundIn: readonly LookupTarget[], none: string, apart?: (id: string) => string): Lookup {
    const found = [...new Map(foundIn.map((t) => [t.id, t])).values()];
    if (found.length === 1) return one(found[0]);
    if (!found.length) return { status: 'none', reason: none };
    const twice = (n: string) => found.filter((t) => t.plainName === n).length > 1;
    return { status: 'several', choices: found.map(({ id, plainName }) => ({ id, plainName: apart && twice(plainName) ? `${plainName}${apart(id)}` : plainName })) };
}

/** Step 4 (ad-lookup-1's known limit): shot choices on DIFFERENT timelines each say their timeline ("Shot 1A on Timeline —
 *  Finished"); twins on one timeline that share a name say their track + time. Never a list position. */
function shotsPick(found: readonly LookupTarget[], none: string, w: LookupWorld): Lookup {
    const l = pickOf(found, none, (id) => {
        const s = w.segments.find((x) => x.id === id);
        return s ? ` on ${w.timeline?.tracks.find((t) => t.id === s.trackId)?.name ?? s.trackId ?? 'its track'} at ${r3(s.start)} s` : '';
    });
    if (l.status !== 'several') return l;
    const tlOf = (id: string) => w.segments.find((x) => x.id === id)?.timelineId;
    const tls = [w.timeline?.timeline, ...(w.timeline?.otherTimelines ?? [])].filter(Boolean) as Array<{ id: string; name: string }>;
    if (new Set(l.choices.map((c) => tlOf(c.id))).size < 2) return l;
    const base = (c: LookupChoice) => (w.segments.some((x) => x.id === c.id) ? shotName(c.id, w.segments).replace(/-\d+$/, '') : c.plainName);
    return { status: 'several', choices: l.choices.map((c) => {
        const tl = tls.find((t) => t.id === tlOf(c.id));
        return tl ? { id: c.id, plainName: `${base(c)} on ${tl.name}` } : c;
    }) };
}

function muybridgeShot(raw: string, w: LookupWorld): Lookup {
    const segs = w.segments;
    const asTarget = (s: Seg): LookupTarget => ({ id: s.id, segmentId: s.id, plainName: shotName(s.id, segs) });
    const byId = segs.find((s) => s.id === raw);
    if (byId) return one(asTarget(byId));
    const row = storyboardRowOf(raw, w.project);
    if (row) {
        const name = storyboardShotName(row.id, w.project) ?? 'That Storyboard shot';
        const code = name.replace(/^Storyboard Shot /, '');
        return shotsPick(segs.filter((s) => s.shotRowId === row.id).map(asTarget),
            `${name} isn't on the Muybridge board yet — send it first (sendShotsToTimeline "${code}"), then ask again. Nothing was made or spent.`, w);
    }
    const want = `SHOT ${raw.replace(/^\s*shot\s+/i, '').trim().toUpperCase()}`;
    return shotsPick(segs.filter((s) => shotName(s.id, segs).toUpperCase() === want).map(asTarget),
        `There is no shot "${raw}" on the Muybridge board right now (it may have been deleted or undone). Re-read with readTimeline to find the right one. Nothing was changed.`, w);
}

function take(raw: string, w: LookupWorld): Lookup {
    const m = /^(.*?)[\s,]*take\s*#?(\d+)\s*$/i.exec(raw);
    if (!m) return { status: 'none', reason: `Say the take as "Shot 1A take 2" — got "${raw}". Nothing was changed.` };
    const shot = muybridgeShot(m[1].trim(), w);
    if (shot.status !== 'one') return shot;
    const n = Number(m[2]);
    const count = w.timeline?.takeFacts?.[shot.target.id]?.models.length;
    if (count == null) return { status: 'none', reason: `${shot.target.plainName}'s takes can't be read — Muybridge is closed or the shot has no takes yet. Nothing was changed.` };
    if (n < 1 || n > count) return { status: 'none', reason: `${shot.target.plainName} has ${count} take${count === 1 ? '' : 's'} — there is no take ${n}. Nothing was changed.` };
    return one({ ...shot.target, take: n, plainName: `${shot.target.plainName}, take ${n}` });
}

/** G-11: "end of V1" = right after the LAST thing on V1 (clip or shot box) — never the cut's end over every track. */
function trackPosition(raw: string, w: LookupWorld): Lookup {
    const tl = w.timeline;
    if (!tl) return { status: 'none', reason: 'Muybridge is not open, so there is no timeline place to find. Open it first (openSection muybridge). Nothing was changed.' };
    const trackName = (id?: string | null) => tl.tracks.find((t) => t.id === id)?.name;
    const after = /^\s*(?:right\s+|just\s+)?after\s+(.+)$/i.exec(raw);
    if (after) {
        const shot = muybridgeShot(after[1].trim(), w);
        if (shot.status !== 'one') return shot;
        const seg = tl.segments.find((s) => s.id === shot.target.id);
        if (!seg) return { status: 'none', reason: `${shot.target.plainName} isn't on the open timeline. Nothing was changed.` };
        const on = trackName(seg.trackId);
        return one({ id: seg.trackId ?? '', trackId: seg.trackId ?? undefined, start: r3(seg.end), plainName: `right after ${shot.target.plainName}${on ? ` on ${on}` : ''} (${r3(seg.end)} s)` });
    }
    const end = /^\s*(?:the\s+)?end\s+of\s+(?:the\s+)?(?:track\s+)?(.+?)\s*(?:track)?\s*$/i.exec(raw);
    if (!end) return { status: 'none', reason: `Say the place as "end of V1" or "after Shot 1B" — got "${raw}". Nothing was changed.` };
    const want = end[1].trim().toLowerCase();
    const tracks = tl.tracks.filter((t) => t.id.toLowerCase() === want || (t.name ?? '').toLowerCase() === want);
    if (tracks.length !== 1) {
        return tracks.length ? { status: 'several', choices: tracks.map((t) => ({ id: t.id, plainName: t.name })) }
            : { status: 'none', reason: `There is no track "${end[1].trim()}" — the tracks are ${tl.tracks.map((t) => t.name).join(', ') || 'none'}. Nothing was changed.` };
    }
    const t = tracks[0];
    const start = r3(Math.max(0, ...tl.clips.filter((c) => c.trackId === t.id).map((c) => c.end), ...tl.segments.filter((s) => s.trackId === t.id).map((s) => s.end)));
    return one({ id: t.id, trackId: t.id, start, plainName: `the end of ${t.name} (${start} s)` });
}

/* ─── ad-lookup-2: the project's other things ─── */
const NOTHING = 'Nothing was changed.';
const bibleKind = (t: string) => (t === 'object' ? 'prop' : t === 'location' ? 'place' : t);
const BIBLE_KINDS: Record<string, readonly string[] | undefined> = { 'bible-card': undefined, 'bible-person': ['character'], 'bible-place': ['location'] };

/** entity-name-key findBibleCard — THE card finder (One name rule). Two cards that fit → several, named with their kind. */
function bibleCard(raw: string, w: LookupWorld, kinds?: readonly string[]): Lookup {
    const all = w.project?.bibleEntities ?? [];
    const r = findBibleCard(all, raw, kinds ? { kinds } : {});
    const asT = (e: BibleEntity): LookupTarget => ({ id: e.id, plainName: `${e.name} (${bibleKind(e.type)})` });
    if ('entry' in r) return one(asT(r.entry));
    if (r.choices?.length) return pickOf(r.choices.map(asT), r.refusal, (id) => {
        const d = (all.find((e) => e.id === id)?.description ?? '').trim();
        return d ? ` — "${d.length > 40 ? `${d.slice(0, 40).trimEnd()}…` : d}"` : '';
    });
    return { status: 'none', reason: r.refusal }; // names the cards, never ids (AD-FIX G1)
}

/** A Bin item by its id or its label (the name the Bin card shows). Two items with one label → several. */
function binItem(raw: string, w: LookupWorld): Lookup {
    const assets = w.project?.binAssets ?? [];
    const label = (a: BinAsset) => withoutIds(a.label ?? '') || a.type;
    const asT = (a: BinAsset): LookupTarget => ({ id: a.id, plainName: `"${label(a)}" (${a.type})` });
    const byId = assets.find((a) => a.id === raw);
    if (byId) return one(asT(byId));
    const k = raw.toLowerCase().replace(/^the\s+/, '').replace(/\s+/g, ' ').trim();
    return pickOf(assets.filter((a) => (a.label ?? '').toLowerCase().replace(/\s+/g, ' ').trim() === k).map(asT),
        `There is no Bin item "${raw}" in this project right now (it may have been deleted or undone). Re-read with listBin (the [id …] on each row) to find the right one.`,
        (id) => { const a = assets.find((x) => x.id === id); return a?.createdAt ? `, added ${new Date(a.createdAt).toLocaleString()}` : ''; });
}

const CLOSED = 'Muybridge is not open, so its timeline can\'t be read. Open it first (openSection muybridge). ' + NOTHING;
type Clip = NonNullable<LookupWorld['timeline']>['clips'][number];
const clipName = (c: Clip) => `${clipWords(c)}${c.name || c.assetName ? ` "${withoutIds(c.name || c.assetName || '')}"` : ''}`;
/** A clip: its id, "<track> at 12 s" (the clip under that time), or words ("the music clip" — kind / name / track). */
function clip(raw: string, w: LookupWorld): Lookup {
    const tl = w.timeline;
    if (!tl) return { status: 'none', reason: CLOSED };
    const asT = (c: Clip): LookupTarget => ({ id: c.id, plainName: clipName(c), trackId: c.trackId ?? undefined, start: c.start });
    const byId = tl.clips.find((c) => c.id === raw);
    if (byId) return one(asT(byId));
    const asShot = shotClips(raw, w);
    if (asShot) return asShot;
    const none = `There is no clip "${raw}" on the open timeline. Re-read with readTimeline (clips[].id) to find the right one. ${NOTHING}`;
    const at = /^(?:the\s+)?(?:clip\s+)?(?:on\s+)?(?:track\s+)?(\S+)\s+at\s+(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)?$/i.exec(raw);
    if (at) {
        const t = Number(at[2]), on = at[1].toLowerCase();
        return pickOf(tl.clips.filter((c) => (c.trackId?.toLowerCase() === on || c.trackName?.toLowerCase() === on) && c.start <= t && t < c.end).map(asT), none);
    }
    const words = raw.toLowerCase().split(/[^a-z0-9.]+/).filter((x) => x && !['the', 'a', 'an', 'clip', 'clips', 'on', 'of', 'piece'].includes(x));
    if (!words.length) return { status: 'none', reason: none };
    const hay = (c: Clip) => `${c.kind} ${c.kind === 'audio' ? 'sound' : ''} ${c.name} ${c.assetName ?? ''} ${c.trackName ?? ''} ${c.trackId ?? ''}`.toLowerCase();
    return pickOf(tl.clips.filter((c) => words.every((x) => hay(c).includes(x))).map(asT), none);
}

/* Copied from the editor's own linked-clip walk, `selectSelectedLinkedGroup` (src/vendor/ltx-editor/frontend/views/editor/
   editor-selectors.ts — the vendored LTX editor; timeline-edit-door `move` walks the same links when a clip is dragged),
   over the edit door's view: the lookup has no EditorState. */
function linkedGroup(clips: ReadonlyArray<{ id: string; linkedClipIds?: readonly string[] }>, clipId: string): string[] {
    const first = clips.find((clip) => clip.id === clipId);
    if (!first) return [clipId];
    const group = new Set([first.id]);
    const queue = [first.id];
    while (queue.length > 0) {
        const id = queue.pop()!;
        const clip = clips.find((candidate) => candidate.id === id);
        if (!clip?.linkedClipIds) continue;
        for (const linkedId of clip.linkedClipIds) {
            if (!group.has(linkedId) && clips.some((candidate) => candidate.id === linkedId)) { group.add(linkedId); queue.push(linkedId); }
        }
    }
    return clips.filter((clip) => group.has(clip.id)).map((c) => c.id);
}

/** ad-lookup-3 (G-37): a Muybridge shot's name / Storyboard code ("Shot 1A", "1A") as a CLIP → that shot's clip on the open
 *  timeline + its linked pieces (V1 + its A1 sound) — the set the editor moves when the director drags that shot. The tool
 *  gets the shot's own clip (it takes the linked pieces along); a list param gets the whole group. null = not a shot name. */
function shotClips(raw: string, w: LookupWorld): Lookup | null {
    const tl = w.timeline!;
    const s = muybridgeShot(raw, w);
    if (s.status === 'none') return null;
    const choices = s.status === 'one' ? [s.target] : s.choices;
    const onTl = choices.flatMap((ch) => {
        const c = tl.clips.find((x) => x.id === tl.segments.find((g) => g.id === ch.id)?.clipId);
        return c ? [{ ch, c }] : [];
    });
    if (!onTl.length) return { status: 'none', reason: `${choices.map((c) => c.plainName).join(', ')} ${choices.length > 1 ? 'have' : 'has'} no clip on the open timeline (not made yet, or on another timeline). ${NOTHING}` };
    if (onTl.length > 1) return { status: 'several', choices: onTl.map(({ ch, c }) => ({ id: c.id, plainName: ch.plainName })) };
    const { ch, c } = onTl[0];
    const edit = w.editClips?.();
    const ids = edit ? linkedGroup(edit, c.id) : [c.id];
    const parts = ids.map((id) => tl.clips.find((x) => x.id === id)).filter(Boolean) as Clip[];
    return one({ id: c.id, segmentId: ch.id, group: ids, trackId: c.trackId ?? undefined, start: c.start,
        plainName: `${ch.plainName}'s clip${parts.length > 1 ? 's' : ''} (${parts.map((p) => `${p.trackName ?? p.trackId} ${r3(p.start)}–${r3(p.end)} s`).join(' + ')})` });
}

/** A track by its id or its name ("V1", "A1", "Music"). */
function track(raw: string, w: LookupWorld): Lookup {
    const tl = w.timeline;
    if (!tl) return { status: 'none', reason: CLOSED };
    const k = raw.toLowerCase().replace(/^(?:the\s+)?(?:track\s+)?/, '').replace(/\s+track$/, '').trim();
    const asT = (t: NonNullable<LookupWorld['timeline']>['tracks'][number]): LookupTarget => ({ id: t.id, trackId: t.id, plainName: `track ${t.name}` });
    const byId = tl.tracks.find((t) => t.id === raw);
    if (byId) return one(asT(byId));
    return pickOf(tl.tracks.filter((t) => t.id.toLowerCase() === k || (t.name ?? '').toLowerCase() === k).map(asT),
        `There is no track "${raw}" — the tracks are ${tl.tracks.map((t) => t.name).join(', ') || 'none'}. ${NOTHING}`,
        (id) => { const n = tl.clips.filter((c) => c.trackId === id).length; return ` (${tl.tracks.find((t) => t.id === id)?.kind === 'audio' ? 'sound' : 'video'}, ${n} clip${n === 1 ? '' : 's'})`; });
}

/** A timeline by its tab name ("Timeline — Finished", dashes and case alike — findTimeline's nameKey) or its id. */
function timeline(raw: string, w: LookupWorld): Lookup {
    const tl = w.timeline;
    if (!tl) return { status: 'none', reason: CLOSED };
    const all = [tl.timeline, ...(tl.otherTimelines ?? [])].filter(Boolean) as Array<{ id: string; name: string }>;
    const asT = (t: { id: string; name: string }): LookupTarget => ({ id: t.id, plainName: `"${t.name}"` });
    const byId = all.find((t) => t.id === raw);
    if (byId) return one(asT(byId));
    return pickOf(all.filter((t) => timelineNameKey(t.name) === timelineNameKey(raw)).map(asT),
        `There is no timeline "${raw}". The timelines are: ${all.map((t) => `"${t.name}"`).join(', ') || 'none'}. ${NOTHING}`,
        (id) => (id === tl.timeline?.id ? ' (the open one)' : ' (another tab)'));
}

/** A canvas card: its id, its on-screen name ("Shot 1A's Upscale v2"), else readCanvas's own find words (rowMatches). */
function canvasCard(raw: string, w: LookupWorld): Lookup {
    const rows = w.canvas;
    if (!rows) return { status: 'none', reason: `The Muybridge canvas isn't open, so its cards can't be read. Open it first (openSection muybridge). ${NOTHING}` };
    const plain = (r: CanvasCardRow) => withoutIds(r.name.replace(/\s*\(card [^)]*\)/, ''));
    const asT = (r: CanvasCardRow): LookupTarget => ({ id: r.id, plainName: `${plain(r)} (${r.kind.replace(/^tool:/, '')} card)` });
    const byId = rows.find((r) => r.id === raw);
    if (byId) return one(asT(byId));
    const k = raw.toLowerCase().replace(/^the\s+/, '').replace(/\s+card$/, '').trim();
    const named = rows.filter((r) => plain(r).toLowerCase() === k);
    return pickOf(named.length ? named.map(asT) : rows.filter((r) => rowMatches(r, raw)).map(asT),
        `There is no card "${raw}" on the canvas. Re-read with readCanvas (the [id] on each row) to find the right one. ${NOTHING}`,
        (id) => { const r = rows.find((x) => x.id === id); return r?.state ? `, ${r.state}` : ''; });
}

/** A screenplay scene: its id, number, heading or a piece of it (ad-coverage-tools scenesNamed); a loose Coverage-card scene by id. */
function scene(raw: string, w: LookupWorld): Lookup {
    const scripts = w.scenes ?? [];
    if (!scripts.some((s) => s.sceneId === raw)) {
        if (w.looseScene?.(raw)) return one({ id: raw, plainName: 'the Coverage card\'s scene' });
        const sc = w.project?.scenes.find((s) => s.id === raw); // a project scene by its id (readProject scenes[].id)
        if (sc) return one({ id: sc.id, plainName: `the scene ${sc.heading}` });
    }
    return pickOf(scenesNamed(scripts, raw).map((s) => ({ id: s.sceneId, plainName: `Scene ${s.number} (${s.heading})` })),
        `There is no scene "${raw}" in the screenplay (it has ${scripts.length}: ${scripts.map((s) => `${s.number} = ${s.heading}`).join('; ') || 'none'}). ${NOTHING}`);
}

/** A Story → Beats / Story → Treatment row: its id, its number ("beat 3", "2") or words in it — the Write doors' own finder. */
const storyOf = (w: LookupWorld) => w.story ?? null;
function storyRow(kind: 'story-beat' | 'treatment-section', raw: string, w: LookupWorld): Lookup {
    const what = kind === 'story-beat' ? 'beat' : 'section';
    const st = storyOf(w);
    const p = pickRow((kind === 'story-beat' ? st?.beats : st?.treatment) ?? [], raw, what);
    if ('row' in p) return one({ id: p.row.id, plainName: rowName(what, p.n, p.row.text) });
    if (p.fits) return { status: 'several', choices: p.fits.map((f) => ({ id: f.row.id, plainName: rowName(what, f.n, f.row.text) })) };
    return { status: 'none', reason: `${p.error} ${NOTHING}` };
}

/** THE lookup. `words` = what the AD passed (an id, a code, a name, "Shot 1A take 2", "end of V1"). */
export function resolveTarget(kind: LookupKind, words: string, w: LookupWorld): Lookup {
    const raw = String(words ?? '').trim();
    if (!raw) return { status: 'none', reason: 'No target was named. Nothing was changed.' };
    // play-shot = a play-order shot (setTimelineOrder): a Storyboard shot, or the play order's own card id for a shot with no row.
    if (kind === 'play-shot' && /^shot-\d+$/.test(raw)) return one({ id: raw, plainName: `the play order's ${raw}` });
    if (kind === 'storyboard-shot' || kind === 'play-shot') {
        const row = storyboardRowOf(raw, w.project);
        return row ? one({ id: row.id, plainName: storyboardShotName(row.id, w.project) ?? 'the Storyboard shot' })
            : { status: 'none', reason: `There is no storyboard shot "${raw}" in this project right now (it may have been deleted or undone). Re-read with readProject (its storyboard shots) to find the right one.` };
    }
    if (kind === 'muybridge-shot') return muybridgeShot(raw, w);
    if (kind === 'take') return take(raw, w);
    if (kind in BIBLE_KINDS) return bibleCard(raw, w, BIBLE_KINDS[kind]);
    if (kind === 'bin-item') return binItem(raw, w);
    if (kind === 'clip') return clip(raw, w);
    if (kind === 'track') return track(raw, w);
    if (kind === 'timeline') return timeline(raw, w);
    if (kind === 'canvas-card') return canvasCard(raw, w);
    if (kind === 'scene') return scene(raw, w);
    if (kind === 'story-beat' || kind === 'treatment-section') return storyRow(kind, raw, w);
    return trackPosition(raw, w);
}

/** The AD's question for `several` — plain names, never ids. "Ask the director:" makes it a waiting choice (ad-errors). */
export function severalQuestion(said: string, choices: readonly LookupChoice[]): string {
    return `Ask the director: "${said}" fits ${choices.length} — ${choices.map((c) => c.plainName).join(', ')}. Which one? Nothing was changed.`;
}

/** ad-approval-loop-2: the director's typed answer under a choice card → the ONE choice it names (THE name rule `says`),
 *  else null (none or two named = not an answer). */
export function namedChoice(text: string, choices: ReadonlyArray<{ label: string; value: string }>): string | null {
    const all = choices.map((c) => ({ id: c.value, plainName: c.label }));
    // ad-card-target-3 (live 2026-12-10: "Performance-reimagine — the Reimagine card you just added." also "named"
    // storyboard 1F "You're not my babysitter!" through its own word "you" → two hits → not an answer → the brain re-asked):
    // ONE button's whole name said as a phrase IS the answer; the loose own-word rule only when no whole name is said.
    const whole = all.filter((c) => has(text, core(c.plainName).join(' ')));
    if (whole.length === 1) return whole[0].id;
    const hit = all.filter((c) => says(text, c, all));
    return hit.length === 1 ? hit[0].id : null;
}

/* ─── ad-lookup-3 (G-38): a target the BRAIN picked when the director didn't say which ───
   "Move the shot one second later" with six shots: the brain chose Shot 1A itself. Grounded = the director's latest message
   names it, it is on the director's screen, or it was named / shown in the last 2 turns; else, when the words are vague
   and the project has more than one of that kind, the app stops the guess and the AD asks "Which shot?". */
export type Grounded = 'named' | 'on-screen' | 'recent' | 'made-here' | 'only-one' | 'asked';
/** What the director said and sees: the latest message, the 2 turns before it (`recent` = the director's own words,
 *  `recentAD` = the AD's visible words + step lines — ad-lookup-4 G-39), and the ids on screen (the focused / selected shot, card, clip, scene, Bible card — ad-target-check `directorTalk`). */
export interface DirectorTalk { latest: string; recent: string; recentAD: string; onScreen: readonly string[];
    /** Ids the AD's own tools made in this conversation (step `madeCards`) + the ones the director picked on a choice card
     *  (`picked`) — "the card I just made" (failure b, 2026-12-08; ad-card-target-3). */
    madeHere?: readonly string[] }

const GENERIC = new Set(['the', 'a', 'an', 'of', 'on', 'at', 'in', 'to', 'and', 'its', 'with', 'shot', 'shots', 'clip', 'clips', 'card', 'scene', 'track',
    'take', 'storyboard', 'timeline', 'sound', 'audio', 'video', 'picture', 'character', 'place', 'prop', 'person', 'tool', 'item', 'piece', 'linked']);
const tokens = (t: string) => t.toLowerCase().replace(/[’']s\b/g, '').split(/[^a-z0-9]+/).filter(Boolean);
/** A name's own words: no kind words, no bare numbers ("Shot 3" is matched as the whole phrase instead). */
const ownWords = (name: string, brackets = false) => tokens(brackets ? name : name.replace(/\([^)]*\)/g, '')).filter((x) => !GENERIC.has(x) && !/^\d+$/.test(x));
const has = (text: string, phrase: string) => !!phrase && ` ${tokens(text).join(' ')} `.includes(` ${phrase} `);
const core = (name: string) => tokens(name.replace(/\([^)]*\)/g, ''));
/** "Shot 1" said for "Shot 1A": the name's words with its LAST word cut short (a two-word name or longer) → the cut words. */
function shortHits(text: string, name: string[]): string[] {
    const m = tokens(text), n = name.length;
    if (n < 2) return [];
    return m.filter((p, i) => i >= n - 1 && name.slice(0, -1).every((x, j) => m[i - n + 1 + j] === x) && p.length < name[n - 1].length && name[n - 1].startsWith(p));
}
const fits = (name: string[], head: string[], p: string) => name.length === head.length + 1 && head.every((x, j) => name[j] === x) && name[head.length].startsWith(p);
/** The words say THIS one: its name as a phrase ("Shot 1A", "Scene 2"), its name cut short when no other one fits that
 *  ("Shot 1" when there is no Shot 1B), or one of its own words no other candidate has. */
function says(text: string, c: LookupChoice, all: readonly LookupChoice[]): boolean {
    const name = core(c.plainName);
    const rest = all.filter((o) => o.id !== c.id);
    // leftovers-fix B (live 2026-11-26: three "Shot 1A's Upscale (Topaz …, v1/v2)" cards, "Topaz Creative (v1)" → asked):
    // when the bare names tie, the bracket words (engine, "v1"/"v2") are what tell them apart — a word in brackets no other
    // candidate has names it; the tied bare name alone names none of them.
    if (rest.some((o) => core(o.plainName).join(' ') === name.join(' '))) {
        const othersAll = new Set(rest.flatMap((o) => ownWords(o.plainName, true)));
        return ownWords(c.plainName, true).some((x) => !othersAll.has(x) && has(text, x));
    }
    if (has(text, name.join(' '))) return true;
    if (shortHits(text, name).some((p) => !rest.some((o) => fits(core(o.plainName), name.slice(0, -1), p)))) return true;
    const others = new Set(rest.flatMap((o) => ownWords(o.plainName)));
    return ownWords(c.plainName).some((x) => !others.has(x) && has(text, x));
}
const NOUN: Partial<Record<LookupKind, string>> = { 'storyboard-shot': 'shot', 'play-shot': 'shot', 'muybridge-shot': 'shot', clip: 'clip', track: 'track',
    timeline: 'timeline', 'canvas-card': 'card', scene: 'scene', 'bin-item': 'Bin item', 'bible-card': 'Bible card', 'bible-person': 'character', 'bible-place': 'place', 'story-beat': 'beat', 'treatment-section': 'treatment section' };

/** Everything of a kind the director could mean, by plain name (null = this kind isn't checked: takes and timeline places
 *  hang off a shot / track the words name). */
export function candidatesOf(kind: LookupKind, w: LookupWorld): LookupChoice[] | null {
    const tl = w.timeline;
    switch (kind) {
        case 'muybridge-shot': return w.segments.map((s) => ({ id: s.id, plainName: shotName(s.id, w.segments) }));
        case 'storyboard-shot': case 'play-shot': return (w.project?.shotRows ?? []).map((r) => ({ id: r.id, plainName: storyboardShotName(r.id, w.project) ?? 'a Storyboard shot' }));
        case 'bible-card': case 'bible-person': case 'bible-place': {
            const k = BIBLE_KINDS[kind];
            return (w.project?.bibleEntities ?? []).filter((e) => !k || k.includes(e.type)).map((e) => ({ id: e.id, plainName: `${e.name} (${bibleKind(e.type)})` }));
        }
        case 'bin-item': return (w.project?.binAssets ?? []).map((a) => ({ id: a.id, plainName: `"${withoutIds(a.label ?? '') || a.type}" (${a.type})` }));
        case 'clip': return (tl?.clips ?? []).map((c) => ({ id: c.id, plainName: clipName(c) }));
        case 'track': return (tl?.tracks ?? []).map((t) => ({ id: t.id, plainName: `track ${t.name}` }));
        case 'timeline': return ([tl?.timeline, ...(tl?.otherTimelines ?? [])].filter(Boolean) as Array<{ id: string; name: string }>).map((t) => ({ id: t.id, plainName: `"${t.name}"` }));
        case 'canvas-card': return (w.canvas ?? []).map((r) => ({ id: r.id, plainName: withoutIds(r.name.replace(/\s*\(card [^)]*\)/, '')) }));
        case 'scene': return (w.scenes ?? []).map((s) => ({ id: s.sceneId, plainName: `Scene ${s.number} (${s.heading})` }));
        case 'story-beat': return (storyOf(w)?.beats ?? []).map((b, i) => ({ id: b.id, plainName: rowName('beat', i + 1, b.text) }));
        case 'treatment-section': return (storyOf(w)?.treatment ?? []).map((t, i) => ({ id: t.id, plainName: rowName('section', i + 1, t.text) }));
        default: return null;
    }
}

/** THE grounding check for ONE resolved target. `stop` = the AD's question (plain names, ≤8 + "…and N more"). */
export function groundTarget(kindIn: LookupKind, targetIn: LookupTarget, w: LookupWorld, talk: DirectorTalk, label?: string): { grounded: Grounded; stop?: string; question?: string; choices?: LookupChoice[] } | null {
    // A shot named as a clip (G-37) is judged as the SHOT: "the shot" is one of the shots, not one of the clips.
    const asShot = kindIn === 'clip' && !!targetIn.segmentId;
    const kind: LookupKind = asShot ? 'muybridge-shot' : kindIn;
    const all = candidatesOf(kind, w);
    if (!all) return null;
    const target = all.find((c) => c.id === (asShot ? targetIn.segmentId : targetIn.id)) ?? targetIn;
    // ad-card-target-3 (live 2026-12-10: the director's ask named "Edit Video" — a card ALREADY on Shot 1A — and the AD's own
    // Reimagine card tied by name with Shot 1C's, so part 2's "only another named TOOL card beats it" asked "Which card?"
    // after every add, click and typed answer): a card THIS conversation's tools made, or the director picked on a choice
    // card, is the AD's own, known by id — grounded for EVERY tool, whatever else the words name. No exception.
    if (talk.madeHere?.includes(target.id)) return { grounded: 'made-here' };
    if (says(talk.latest, target, all)) return { grounded: 'named' };
    // ad-lookup-4 (G-39): the latest names ANOTHER one (the brain moving Shot 1B "to make room" for 1A) → never 'recent'.
    const inLatest = all.filter((c) => says(talk.latest, c, all));
    // 'recent' = the last 2 turns name exactly ONE of this kind: the director's words first, else the AD's. 2+ named → asked.
    const namedIn = (text: string) => all.filter((c) => says(text, c, all));
    const byDirector = namedIn(talk.recent), byAD = namedIn(talk.recentAD);
    const pick = byDirector.length === 1 ? byDirector[0] : byDirector.length ? null : byAD.length === 1 ? byAD[0] : null;
    // On screen: the target, its shot / clips, the Storyboard shot a timeline shot is linked to (and back).
    const seg = w.segments.find((s) => s.id === (targetIn.segmentId ?? targetIn.id));
    const mine = new Set([targetIn.id, target.id, ...(targetIn.group ?? []), ...(seg ? [seg.id, seg.shotRowId, w.timeline?.segments.find((g) => g.id === seg.id)?.clipId] : []),
        ...(kind === 'storyboard-shot' || kind === 'play-shot' ? w.segments.filter((s) => s.shotRowId === target.id).map((s) => s.id) : [])].filter(Boolean));
    if (talk.onScreen.some((id) => mine.has(id))) return { grounded: 'on-screen' };
    if (!inLatest.length && pick?.id === target.id) return { grounded: 'recent' };
    if (all.length <= 1) return { grounded: 'only-one' };
    // Vague = the latest message doesn't name THIS target: "the shot" / "the clip" / "it" / "that one" / no target word at all
    // — and also a message naming ANOTHER one (the brain's pick differs from the director's words): asked, never run.
    const noun = NOUN[kind] ?? 'one';
    // ad-ask-not-retry FIX 1 (18 of 18 live "Which shot?" stops: the brain HAD named wand / 1A, read "the director didn't
    // say which" as a puzzle and sent the same call 3×): when the director's words named ANOTHER one, or no <noun> at all,
    // the stop says the pick was the brain's and gives the ONE question. "Which shot? The shots are …" stays for the truly
    // vague ask ("move the shot one second later" — the noun said, no name).
    // ad-approval-loop (live 2026-12-09): "named no <noun> — your own pick" rides as `question` too — the executor raises it
    // as the Go-ahead card (buttons; a typed yes releases it), never prose the brain repeats after every "yes".
    const q1 = (q: string) => `${label ? `Do you want “${label}” for ${target.plainName}${q}` : `Shall I work on ${target.plainName}${q}`}?`;
    const ask = (q: string) => `Ask: "${q1(q)}" and wait.`;
    // The director named ANOTHER one → stays a stop: the brain switches to the named one (no card for its wrong pick).
    // ad-approval-loop-2: every question that needs the director is the choice card — one button per candidate (by id),
    // a typed answer naming one releases it — never a text line the brain parrots.
    const which = `Which ${noun}${label ? ` for “${label}”` : ''}?`;
    if (inLatest.length) return { grounded: 'asked', question: which, choices: [...inLatest, target], stop: `Ask the director first: the director asked for ${inLatest.map((c) => c.plainName).join(', ')} — not ${target.plainName}. ${ask(' too')} Nothing was changed.` };
    const lastWord = noun.split(' ').pop()!.toLowerCase();
    if (!new RegExp(`\\b${lastWord}s?\\b`, 'i').test(talk.latest)) {
        return { grounded: 'asked', question: q1(''), stop: `Ask the director first: the director's message named no ${noun} — ${target.plainName} was your own pick. ${ask('')} Nothing was changed.` };
    }
    const first = [...inLatest, ...byDirector, ...byAD]; // the ones just named lead the choices
    const order = [...new Set([...first.map((c) => all.find((o) => o.id === c.id)!), ...all])];
    const shown = order.slice(0, 8).map((c) => c.plainName).join(', ') + (all.length > 8 ? `, …and ${all.length - 8} more` : '');
    return { grounded: 'asked', question: which, choices: order.slice(0, 8), stop: `Ask the director: Which ${noun}? The director didn't say which ${noun} and none is open on screen, so the app won't guess. The ${noun}s are: ${shown}. Nothing was changed.` };
}

/** What the tool-step record keeps: status + plain name + how many choices (+ ad-lookup-3 how the target was grounded). No ids. */
export interface LookupRecord { param: string; status: Lookup['status']; target?: string; choices?: number; grounded?: Grounded }
export function lookupRecord(param: string, l: Lookup): LookupRecord {
    return l.status === 'one' ? { param, status: 'one', target: l.target.plainName }
        : l.status === 'several' ? { param, status: 'several', choices: l.choices.length } : { param, status: 'none' };
}
