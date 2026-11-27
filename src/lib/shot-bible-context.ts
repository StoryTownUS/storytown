/* ═══════════════════════════════════════════════════════════════
   shot-bible-context.ts — v1.16 the Bible → Storyboard bridge.

   For ONE storyboard shot, gather everything the Bible knows about the
   people in it, so the shot card can show it and image generation can
   use it — without the user re-typing anything:

     · which scene the shot is in   — from the exact script lines it covers
                                      (ShotRow.scriptSpans), the same scene
                                      numbering the Bible strip uses (sc1, sc2…)
     · the montage slot (a, b, c…)  — when the scene was split on the strip
     · each character's paragraph   — BibleEntity.profile.text (= image prompt)
     · the look worn there           — Wardrobe + Makeup & Hair desks, with the
                                      ★ picked picture (a MediaKey) and its notes
     · Cast-as reference photos      — BibleEntity.castRef.refs (MediaKeys)

   Pure functions, no store access: callers pass the screenplay lines, the
   shot rows and the Bible entities. Identity is by id everywhere; the only
   positional thing is the montage slot, which IS positional by design
   (a = 1st moment of the montage) — and we say so (`slotBy`).
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity, Project, Scene, ShotRow } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { segmentIntoScenes } from '@/lib/screenplay-model';
import { shotInFrame } from '@/lib/coverage/prompt-bridge';
import { mentions } from '@/lib/character-breakdown';
import { isUnseenVoice, voiceOnlyIds } from '@/lib/character-kind';
import { techLinesOfShot, castOfLines } from '@/lib/technical-script/tech-lines';
import {
    DEPT_LABEL, type DeptBoard, type DeptColumn, type DeptKind,
    keysOfScene, lookAt, slotKey, slotLetter,
} from '@/lib/department-board';

/** The Bible's scene key for a scene index (0-based) — same as the continuity strip. */
export const bibleSceneKey = (sceneIdx: number) => `sc${sceneIdx + 1}`;

/** lineId → 0-based scene index, using the same segmentation the Bible strip uses. */
export function sceneIndexByLine(lines: ScreenplayLine[]): Map<string, number> {
    const out = new Map<string, number>();
    segmentIntoScenes(lines).forEach((sc, i) => sc.lines.forEach((l) => { if (l.id) out.set(l.id, i); }));
    return out;
}

/** The script lines a shot covers: its exact-word links (v1.9), else the older line ids it was made from. */
export function lineIdsOfShot(shot: Pick<ShotRow, 'scriptSpans' | 'sourceLineIds'>): string[] {
    const fromSpans = (shot.scriptSpans ?? []).map((sp) => sp.lineId);
    return fromSpans.length ? fromSpans : (shot.sourceLineIds ?? []);
}

/** The scene a shot belongs to = the scene of the FIRST script line it covers. */
export function sceneIndexOfShot(shot: Pick<ShotRow, 'scriptSpans' | 'sourceLineIds'>, byLine: Map<string, number>): number | undefined {
    for (const lineId of lineIdsOfShot(shot)) {
        const i = byLine.get(lineId);
        if (i !== undefined) return i;
    }
    return undefined;
}

export interface ShotPlace {
    /** 0-based scene index, undefined when the shot isn't linked to the script */
    sceneIdx?: number;
    /** 'sc4' — the Bible's key for that scene */
    sceneKey?: string;
    /** this shot's position among the linked shots of the same scene (0-based) */
    orderInScene?: number;
    /** how many linked shots that scene has */
    shotsInScene?: number;
}

const normHeading = (h: string) => h.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/** Project scene id → script scene index, matched by heading text (then by order when the
    headings are ambiguous). For shots with no script-line link yet: their sceneId still says
    which scene they belong to. */
export function sceneIndexBySceneId(
    scenes: Array<{ id: string; heading?: string; order?: number }>,
    lines: ScreenplayLine[],
): Map<string, number> {
    const heads = segmentIntoScenes(lines).map((s) => normHeading(s.heading || ''));
    const out = new Map<string, number>();
    const used = new Set<number>();
    const sorted = [...scenes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    for (const sc of sorted) {
        const h = normHeading(sc.heading || '');
        const i = heads.findIndex((x, k) => !used.has(k) && !!h && x === h);
        if (i >= 0) { out.set(sc.id, i); used.add(i); }
    }
    sorted.forEach((sc, k) => { if (!out.has(sc.id) && k < heads.length && !used.has(k)) { out.set(sc.id, k); used.add(k); } });
    return out;
}

/** Where every shot sits: scene + its order among that scene's shots (shot-list order).
    Scene = the script lines it covers; else its project scene (`scenes`, matched by heading). */
export function placeShots(
    shots: ShotRow[],
    lines: ScreenplayLine[],
    scenes?: Array<{ id: string; heading?: string; order?: number }>,
): Map<string, ShotPlace> {
    const byLine = sceneIndexByLine(lines);
    const bySceneId = scenes ? sceneIndexBySceneId(scenes, lines) : new Map<string, number>();
    const out = new Map<string, ShotPlace>();
    const perScene = new Map<number, string[]>();
    for (const s of shots) {
        const sceneIdx = sceneIndexOfShot(s, byLine) ?? (s.sceneId ? bySceneId.get(s.sceneId) : undefined);
        out.set(s.id, sceneIdx === undefined ? {} : { sceneIdx, sceneKey: bibleSceneKey(sceneIdx) });
        if (sceneIdx !== undefined) perScene.set(sceneIdx, [...(perScene.get(sceneIdx) ?? []), s.id]);
    }
    for (const ids of perScene.values()) {
        ids.forEach((id, i) => { const p = out.get(id)!; p.orderInScene = i; p.shotsInScene = ids.length; });
    }
    return out;
}

export interface WornLook {
    dept: DeptKind;
    deptLabel: string;
    lookId: string;
    name: string;
    color?: string;
    /** the ★ picture — durable MediaKey */
    pickedMediaKey?: string;
    /** the look's typed notes, joined */
    notes: string;
    /** 'script' | 'ai-idea' when it came from the script read */
    origin?: DeptColumn['origin'];
}

/** One picture the image AI can get for a character in a shot. */
export interface CharacterRefOption {
    mediaKey: string;
    label: string;
    kind: 'look' | 'face' | 'cast';
    lookId?: string;
}

export interface CharacterShotContext {
    entityId: string;
    name: string;
    /** the one-paragraph description (what the image AI gets) */
    profile: string;
    /** Wardrobe and/or Makeup & Hair look worn at this shot */
    looks: WornLook[];
    /** Cast-as reference photos — MediaKeys */
    castRefs: Array<{ mediaKey: string; label?: string }>;
    actor?: string;
    /** v1.19 the Wardrobe look was chosen for THIS shot (not the scene's) */
    lookOverride?: boolean;
    /** v1.19 every picture available for this character (all looks' ★, the card face, Cast photos) */
    refOptions: CharacterRefOption[];
    /** v1.19 the pictures actually sent (MediaKeys) — the shot's own choice, or the defaults */
    refsSent: string[];
    /** v1.19 refsSent is the user's own choice for this shot */
    refsCustom: boolean;
    /** v1.19 all Wardrobe looks (for the "which version" picker) */
    wardrobeLooks: Array<{ id: string; name: string; color?: string; pickedMediaKey?: string }>;
    /** v1.19 the scene's own Wardrobe look id (what "follow the scene" means) */
    sceneLookId?: string;
}

export interface ShotBibleContext {
    sceneKey?: string;
    /** montage slot index when the scene is split on that character's strip (per department) */
    slot?: { index: number; letter: string; by: 'order' | 'first' };
    characters: CharacterShotContext[];
    /** human, honest notes for the UI: why something couldn't be resolved */
    notes: string[];
}

function lookNotes(col: DeptColumn): string {
    return col.items
        .filter((it) => it.kind === 'note' || it.kind === 'quote')
        .map((it) => (it.text ?? '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('; ');
}

/** Which key on this board the shot wears: the scene, or (montage) one of its slots. */
export function wearKeyForShot(board: DeptBoard, place: ShotPlace): { key: string; slot?: ShotBibleContext['slot'] } | null {
    if (!place.sceneKey) return null;
    const keys = keysOfScene(board, place.sceneKey);
    if (keys.length === 1) return { key: keys[0] };
    // Montage: the slots are moments a, b, c… in order. Map this shot by its order in the
    // scene when the counts match; otherwise fall back to slot a and say so.
    const n = keys.length;
    const matches = place.shotsInScene === n && place.orderInScene !== undefined;
    const index = matches ? place.orderInScene! : 0;
    return { key: slotKey(place.sceneKey, index), slot: { index, letter: slotLetter(index), by: matches ? 'order' : 'first' } };
}

export interface ShotCast {
    /** linked by hand (ShotRow.characterIds / locationId / propIds) */
    linked: string[];
    /** found by the script: @Name in the shot text, or the name in the script lines it covers */
    fromScript: string[];
    /** linked + fromScript, minus what the user took off (ShotRow.castExcludeIds) — in Bible order.
     *  t_f7da2c22: with a camera (`byCamera`), the CHARACTERS here are the camera's (+ hand links), never names. */
    all: string[];
    /** t_f7da2c22: true = the camera math decided who is in frame; false = no camera yet, names from the script. */
    byCamera: boolean;
    /** t_f7da2c22: the characters in frame (= the faces sent), Bible order, excludes removed. */
    inFrame: string[];
    /** t_f7da2c22: of `inFrame`, those at the frame's side ("Deke (edge)"). */
    edge: string[];
    /** t_f7da2c22: the scene's people (Bible scene tags + everyone placed in its Blocking) not in frame, Bible order.
     *  [] when the project/scene is not known. */
    offFrame: string[];
}

/** t_f7da2c22: what shotCast needs to ask the camera (optional: absent = names only, as before). */
export type ShotCastProject = {
    coverage?: Project['coverage'];
    scenes?: readonly (Pick<Scene, 'id'> & Partial<Pick<Scene, 'heading' | 'characterIds' | 'techLines'>>)[];
    shotRows?: readonly ShotRow[];
};

/** Who and what is in a shot. The script proposes, the user decides: hand links always count,
    script finds count unless the user removed them from this shot. Groups (crowds) are skipped
    unless @mentioned or linked. Identity by id.
    TRAP (t_f7da2c22, Maya #44): with a placed camera, the CHARACTERS come from the camera (shotInFrame), not from
    the names in the lines — "Coffee, Maya?" names Maya; it does not put her face in Sal's shot. Names are only the
    fallback when there is no camera yet (`byCamera` false, the UI says "from the script"). Every caller that feeds
    the picture (render, card, Sent: line, AD brief) must pass `project`, or the faces fall back to names. */
export function shotCast(
    shot: Pick<ShotRow, 'characterIds' | 'locationId' | 'propIds' | 'castExcludeIds' | 'scriptSpans' | 'sourceLineIds' | 'action' | 'prompt'> & Partial<Pick<ShotRow, 'id' | 'sceneId' | 'techLineId' | 'techLineIds'>>,
    lines: ScreenplayLine[],
    entities: BibleEntity[],
    project?: ShotCastProject,
): ShotCast {
    const byId = new Map(entities.map((e) => [e.id, e]));
    const isChar = (id: string) => byId.get(id)?.type === 'character';
    // Step 4b (owner 2026-11-16, Josh-in-the-photo): a shot on TECH LINES takes its people from the lines' presence —
    // present (+ the speaker unless 'voice'); photo / mentioned / memory / voice are never cast, not even as a hand link.
    // Names in the words are only the fallback for a shot with no tech lines.
    const tls = techLinesOfShot(shot, project?.scenes?.find((s) => s.id === shot.sceneId)?.techLines ?? []).filter((t) => t.kind !== 'divider');
    const onLines = tls.length > 0;
    const lineCast = onLines ? castOfLines(tls) : [];
    const notHere = new Set(tls.flatMap((t) => Object.entries(t.presence).filter(([, st]) => st !== 'present').map(([id]) => id)));
    for (const id of lineCast) notHere.delete(id);
    const linked = [...(shot.characterIds ?? []).filter((id) => !notHere.has(id)), ...(shot.locationId ? [shot.locationId] : []), ...(shot.propIds ?? [])];
    const shotText = `${shot.action ?? ''} ${shot.prompt ?? ''}`;
    const covered = new Set(lineIdsOfShot(shot));
    const scriptText = lines.filter((l) => l.id && covered.has(l.id)).map((l) => l.text).join('\n');
    const fromScript: string[] = [];
    for (const e of entities) {
        if (e.type === 'lora' || !e.name?.trim() || linked.includes(e.id)) continue;
        const at = new RegExp(`@${e.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(shotText);
        const named = e.type === 'character' && !e.isGroup && (onLines ? lineCast.includes(e.id) : mentions(scriptText, e.name));
        if ((at && !(isChar(e.id) && notHere.has(e.id))) || named) fromScript.push(e.id);
    }
    const out = new Set(shot.castExcludeIds ?? []);
    const camera = project && shot.id ? shotInFrame(project, shot.id, lines) : null;
    const want = new Set([...linked, ...fromScript.filter((id) => !out.has(id) && !(camera && isChar(id)))]);
    if (camera) for (const id of camera.ids) if (isChar(id) && !out.has(id) && !notHere.has(id)) want.add(id);
    // KLOTHO-A: THE voice-only rule — a narrator / V.O. is never in frame, whatever the blocking or a hand link says
    const offScreen = voiceOnlyIds(entities, project?.scenes);
    for (const id of offScreen) want.delete(id);
    const all = entities.filter((e) => want.has(e.id)).map((e) => e.id);
    const inFrame = all.filter(isChar);
    const edgeSet = new Set(camera?.edge ?? []);
    const edge = inFrame.filter((id) => edgeSet.has(id));
    // the scene's people: its Bible tags + everyone placed in its Blocking (extras count — owner 10-30)
    const sceneId = camera?.sceneId ?? shot.sceneId;
    const scene = sceneId ? project?.scenes?.find((s) => s.id === sceneId) : undefined;
    const inScene = new Set([...(scene?.characterIds ?? []), ...Object.keys((sceneId && project?.coverage?.[sceneId]?.actorPositions) || {})]);
    const inFrameSet = new Set(inFrame);
    // AD-FIX F4 (KR-15): a voice / off-screen person is "Off frame" only on shots whose lines carry them (his cue),
    // never on every shot of the scene. A shot with no tech lines keeps the scene's list (nothing to go on).
    const onTheseLines = new Set(tls.flatMap((t) => [...Object.keys(t.presence), ...(t.speaker ? [t.speaker] : [])]));
    const offFrame = entities.filter((e) => e.type === 'character' && inScene.has(e.id) && !inFrameSet.has(e.id)
        && (!onLines || !offScreen.has(e.id) || onTheseLines.has(e.id))).map((e) => e.id);
    return { linked, fromScript, all, byCamera: !!camera, inFrame, edge, offFrame };
}

/** t_f7da2c22: the shot row's two dim lines, plain names, Bible order (`cast` already is):
 *  "In frame: Maya, Walt, Deke (edge)" / "Off frame: Sal". No camera yet → "In frame (from the script): …".
 *  A camera that sees nobody → "In frame: nobody" (loud, never empty); props in the cast stand in for an Insert.
 *  `offFrame` null = nobody else in the scene. */
export function shotFrameNames(cast: ShotCast, entities: BibleEntity[]): { inFrame: string; offFrame: string | null } {
    const byId = new Map(entities.map((e) => [e.id, e]));
    const edge = new Set(cast.edge);
    const names = cast.inFrame.map((id) => `${byId.get(id)?.name ?? 'someone'}${edge.has(id) ? ' (edge)' : ''}`);
    const things = cast.all.filter((id) => byId.get(id)?.type === 'object').map((id) => byId.get(id)!.name);
    const lead = cast.byCamera ? 'In frame' : 'In frame (from the script)';
    const shown = names.length ? names : things;
    const inFrame = `${lead}: ${shown.length ? shown.join(', ') : 'nobody'}`;
    const off = cast.offFrame.map((id) => byId.get(id)?.name ?? 'someone');
    return { inFrame, offFrame: off.length ? `Off frame: ${off.join(', ')}` : null };
}

/** v1.19 The script's own words for a shot, right now — the source the "Used for the picture"
    tab compares the description box against. Same line coverage as shotCast()/lineIdsOfShot();
    joined with a space so multi-line coverage reads as one sentence. Empty when unlinked. */
export function shotScriptText(
    shot: Pick<ShotRow, 'scriptSpans' | 'sourceLineIds'>,
    lines: ScreenplayLine[],
): string {
    const covered = new Set(lineIdsOfShot(shot));
    if (!covered.size) return '';
    return lines.filter((l) => l.id && covered.has(l.id)).map((l) => l.text.trim()).filter(Boolean).join(' ');
}

/** Everything the Bible knows about the characters in one shot. */
export function shotBibleContext(
    shot: Pick<ShotRow, 'id' | 'characterIds'> & Partial<Pick<ShotRow, 'castChoice'>>,
    place: ShotPlace,
    entities: BibleEntity[],
    /** from shotCast(): who's in the shot incl. script finds. Default = hand-linked characters only. */
    castIds?: string[],
    /** v1.19 to offer the card's own face picture (bible-img:{projectId}:{entityId}) */
    projectId?: string,
): ShotBibleContext {
    const notes: string[] = [];
    const ctx: ShotBibleContext = { sceneKey: place.sceneKey, characters: [], notes };
    if (!place.sceneKey) notes.push('This shot is not linked to the script yet, so its scene (and the looks worn there) is unknown.');
    const byId = new Map(entities.map((e) => [e.id, e]));
    const ids = castIds ? castIds.filter((id) => byId.get(id)?.type === 'character') : (shot.characterIds ?? []);
    for (const id of ids) {
        const e = byId.get(id);
        if (!e) { notes.push(`A character linked to this shot is no longer in the Bible (id ${id}).`); continue; }
        // F16 (the owner 2026-10-19): unseen voices are AUDIO, not bodies. A narrator
        // linked to a shot must contribute no picture references and no prompt lines —
        // otherwise the image model tries to render a person who "never appears in the
        // image world". The VO still reaches the cut through its screenplay VO lines.
        if (isUnseenVoice(e.name)) {
            notes.push(`${e.name} is voice-only — no image reference attached (its voice comes from the script's VO lines).`);
            continue;
        }
        const looks: WornLook[] = [];
        const choice = shot.castChoice?.[e.id];
        let lookOverride = false;
        let sceneLookId: string | undefined;
        for (const dept of ['wardrobe', 'makeup'] as DeptKind[]) {
            const board = e.departments?.[dept];
            if (!board) continue;
            const wk = wearKeyForShot(board, place);
            if (wk?.slot) {
                ctx.slot ??= wk.slot;
                if (wk.slot.by === 'first') notes.push(`${e.name}: scene ${place.sceneKey!.slice(2)} is split into ${keysOfScene(board, place.sceneKey!).length} montage shots but has ${place.shotsInScene ?? 0} storyboard shots — using shot a's ${DEPT_LABEL[dept].toLowerCase()}.`);
            }
            const sceneCol = wk ? lookAt(board, wk.key) : undefined;
            if (dept === 'wardrobe') sceneLookId = sceneCol?.id;
            // v1.19: a Wardrobe look chosen for THIS shot wins over the scene's (if it still exists)
            const chosen = dept === 'wardrobe' && choice?.lookId ? board.columns.find((c) => c.id === choice.lookId && c.kind === 'look') : undefined;
            if (dept === 'wardrobe' && choice?.lookId && !chosen) notes.push(`${e.name}: the look chosen for this shot was deleted from the desk — using the scene's.`);
            if (chosen && chosen.id !== sceneCol?.id) lookOverride = true;
            const col = chosen ?? sceneCol;
            if (!col) continue;
            const picked = col.items.find((it) => it.id === col.pickedItemId && it.kind === 'image');
            looks.push({
                dept, deptLabel: DEPT_LABEL[dept], lookId: col.id, name: col.name, color: col.color,
                pickedMediaKey: picked?.mediaKey, notes: lookNotes(col), origin: col.origin,
            });
        }
        const castRefs = (e.castRef?.refs ?? []).filter((r) => r.mediaKey).map((r) => ({ mediaKey: r.mediaKey, label: r.label }));
        // every picture on offer: each Wardrobe/Makeup look's ★, the card's face, the Cast photos
        const refOptions: CharacterRefOption[] = [];
        const seen = new Set<string>();
        const offer = (o: CharacterRefOption) => { if (!o.mediaKey || seen.has(o.mediaKey)) return; seen.add(o.mediaKey); refOptions.push(o); };
        for (const l of looks) if (l.pickedMediaKey) offer({ mediaKey: l.pickedMediaKey, label: `${l.name} ★`, kind: 'look', lookId: l.lookId });
        for (const dept of ['wardrobe', 'makeup'] as DeptKind[]) {
            for (const c of e.departments?.[dept]?.columns ?? []) {
                if (c.kind !== 'look') continue;
                const it = c.items.find((x) => x.id === c.pickedItemId && x.kind === 'image');
                if (it?.mediaKey) offer({ mediaKey: it.mediaKey, label: `${c.name} ★`, kind: 'look', lookId: c.id });
            }
        }
        const hasFace = !!(e.imageUrl || e.media?.imageRef);
        // The card's face lives under its CURRENT take (media.imageRef = bible-img:<pid>:<eid>:<take>).
        // The bare `bible-img:<pid>:<eid>` key is never written by the save path, so using it dropped
        // every character's face from every shot ("couldn't load … Face (card)") — Axon 2026-10-15.
        const faceKey = e.media?.imageRef || (projectId ? `bible-img:${projectId}:${e.id}` : '');
        if (faceKey && hasFace) offer({ mediaKey: faceKey, label: 'Face (card)', kind: 'face' });
        castRefs.forEach((r, i) => offer({ mediaKey: r.mediaKey, label: r.label || `Cast ${i + 1}`, kind: 'cast' }));
        // what's sent: the shot's own ticks, else ONE picture (owner #16: fewest files)
        // default = worn look ★ if present, else the card's face, else first Cast photo
        const lookMediaKeys = looks.map((l) => l.pickedMediaKey).filter((k): k is string => !!k);
        const defaults = lookMediaKeys.length
            ? [lookMediaKeys[0]]
            : faceKey && hasFace
              ? [faceKey]
              : castRefs.length
                ? [castRefs[0]!.mediaKey]
                : [];
        const refsCustom = Array.isArray(choice?.refs);
        const refsSent = refsCustom ? choice!.refs!.filter((k) => seen.has(k)) : [...new Set(defaults)];
        const wardrobeLooks = (e.departments?.wardrobe?.columns ?? []).filter((c) => c.kind === 'look').map((c) => ({
            id: c.id, name: c.name, color: c.color,
            pickedMediaKey: c.items.find((x) => x.id === c.pickedItemId && x.kind === 'image')?.mediaKey,
        }));
        ctx.characters.push({
            entityId: e.id,
            name: e.name,
            profile: (e.profile?.text ?? '').trim(),
            looks,
            castRefs,
            actor: e.castRef?.actor?.trim() || undefined,
            lookOverride, refOptions, refsSent, refsCustom, wardrobeLooks, sceneLookId,
        });
    }
    return ctx;
}

/** One prompt line per character: who they are + what they wear here. Empty parts are skipped. */
export function characterPromptLine(c: CharacterShotContext): string {
    const parts = [c.profile ? `${c.name}: ${c.profile}` : c.name];
    for (const l of c.looks) {
        if (l.notes) parts.push(`${l.dept === 'wardrobe' ? 'Wearing' : 'Makeup & hair'}: ${l.notes}.`);
    }
    return parts.join(' ').replace(/\.\./g, '.').trim();
}

/** Reference images for the shot — exactly what each character sends (refsSent), in order. Deduped.
    Before v1.19 projectId was optional and the face came separately; now the face is one of the
    pictures and appears here when ticked. */
export function shotReferenceKeys(ctx: ShotBibleContext): Array<{ mediaKey: string; label: string; entityId: string }> {
    const seen = new Set<string>();
    const out: Array<{ mediaKey: string; label: string; entityId: string }> = [];
    for (const c of ctx.characters) {
        for (const k of c.refsSent) {
            if (seen.has(k)) continue;
            seen.add(k);
            const o = c.refOptions.find((x) => x.mediaKey === k);
            out.push({ mediaKey: k, label: `${c.name} · ${o?.label ?? 'reference'}`, entityId: c.entityId });
        }
    }
    return out;
}

/** v1.19 Set (or clear) a character's per-shot choice. Returns the new castChoice map. */
export function setCastChoice(
    current: ShotRow['castChoice'],
    entityId: string,
    patch: { lookId?: string | null; refs?: string[] | null },
): ShotRow['castChoice'] {
    const next = { ...(current ?? {}) };
    const cur = { ...(next[entityId] ?? {}) };
    if (patch.lookId !== undefined) { if (patch.lookId === null) delete cur.lookId; else cur.lookId = patch.lookId; }
    if (patch.refs !== undefined) { if (patch.refs === null) delete cur.refs; else cur.refs = patch.refs; }
    if (cur.lookId === undefined && cur.refs === undefined) delete next[entityId]; else next[entityId] = cur;
    return Object.keys(next).length ? next : undefined;
}

/** Hover text for a character chip on the shot card. */
export function chipSummary(c: CharacterShotContext, ctx: ShotBibleContext): string {
    const where = ctx.sceneKey ? `Sc ${ctx.sceneKey.slice(2)}${ctx.slot ? ` · shot ${ctx.slot.letter}` : ''}` : 'scene unknown';
    const wear = c.looks.map((l) => `${l.deptLabel}: ${l.name}`).join(' · ') || 'no look chosen here';
    return `${c.name} — ${wear}${c.lookOverride ? ' (this shot only)' : ''} (${where}) · ${c.refsSent.length} picture${c.refsSent.length === 1 ? '' : 's'} sent`;
}
