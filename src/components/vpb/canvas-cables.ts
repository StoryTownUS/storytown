/* CABLES OUT OF THE BIBLE + COVERAGE CARDS (Job 4, 2026-11-09). ONE action, two doors:
     · a Story Bible card (character / location / prop) has ONE out point (`bible-out`). Wired into a shot card or an Edit
       card (target point `bible-in`), or let go on empty canvas (→ New picture), its entry goes along EXACTLY as an
       @mention: withWiredEntries turns it into "@Name" + a MentionLink by id, so mentionReferenceImages / mentionWords /
       videoReferencePlan read the SAME list the @ picks fill (no duplicate when it is both wired and @-mentioned).
     · a Coverage & Blocking card has one out point PER CAMERA (`camera:<shotId>`). It brings the camera's framing words
       (lens, size + who is in frame, angle, move — the camera card's own rows), the people it sees and the location
       (Bible ids → the same reference path).
   Everything is read at RUN time from ids (the edge = source card + point; the card saves the entry / scene id) — a rename
   or a re-blocking is followed, a removed entry / camera is a plain warning on the target, never a silent drop. */

import type { Project, ShotRow } from '@/lib/schema';
import { withWiredEntries, refsWithoutPictureLine, type MentionLink } from '@/lib/bible-mentions';
import { cameraRows, chosenValue, rowChoices, type CameraRowId } from '@/lib/coverage/camera-card';
import { seenBy, lensMm } from '@/lib/coverage/geometry';
import { lensWords } from '@/lib/coverage/dance';
import { sceneLocationId } from '@/lib/coverage/scene-location';
import { namesWords } from '@/lib/studio-bridge/reference-images';
import { isSoundJob, type Segment } from '@/lib/segments';
import { resolveConnectionMeaning, nodeKindFromType, CONNECT_HUB_OUT, REFERENCE_HANDLES, type ConnectNodeKind } from './muybridge-connect';
import { shotReferencePlan } from './ltx/segment-provider-pick';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useProjectStore } from '@/stores/project-store';

/** The Bible card's one out point; the target point on a shot card / Edit card (the ONE rule's own ids, muybridge-connect). */
export const BIBLE_OUT = REFERENCE_HANDLES.bibleOut;
export const CABLE_IN = REFERENCE_HANDLES.in;
const CAMERA_OUT = REFERENCE_HANDLES.cameraPrefix;
export const cameraOut = (shotId: string) => `${CAMERA_OUT}${shotId}`;
export const isCameraOut = (h: string | null | undefined): h is string => !!h && h.startsWith(CAMERA_OUT);
// ponytail: node type literals (= BIBLE_NODE_TYPE / COVERAGE_NODE_TYPE) — importing coverage-card here would drag in the
// whole Coverage page's actions for a string.
const BIBLE_TYPE = 'bibleNode', COVERAGE_TYPE = 'coverageNode', PREVIS_TYPE = 'previsNode';
export const isCableSourceType = (t: string | undefined) => t === BIBLE_TYPE || t === COVERAGE_TYPE || t === PREVIS_TYPE;
/** previs-4-card: the Previs card's one out point (= previs-card PREVIS_OUT). */
export const PREVIS_OUT = REFERENCE_HANDLES.previsOut;

/** What one cable into a card carries — ids only. */
export type CableRef =
    | { kind: 'bible'; entityId: string }
    | { kind: 'camera'; shotId: string; locationId: string | null }
    /** previs-4-card: a Previs card = the shot's Movement — its BIRTH shot's id (the picked take is read at run time). */
    | { kind: 'previs'; shotRowId: string };

interface NodeLike { id: string; type?: string; data?: Record<string, unknown> }
interface EdgeLike { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null }

/** The cables into `targetId`, in wire order, each once. */
export function cablesInto(targetId: string, nodes: readonly NodeLike[], edges: readonly EdgeLike[]): CableRef[] {
    const out: CableRef[] = [];
    const seen = new Set<string>();
    for (const e of edges) {
        if (e.target !== targetId || e.targetHandle !== CABLE_IN) continue;
        const n = nodes.find((x) => x.id === e.source);
        const d = (n?.data ?? {}) as Record<string, unknown>;
        let ref: CableRef | null = null;
        if (n?.type === BIBLE_TYPE && e.sourceHandle === BIBLE_OUT) ref = { kind: 'bible', entityId: String(d.entityId ?? '') };
        else if (n?.type === COVERAGE_TYPE && isCameraOut(e.sourceHandle)) {
            ref = { kind: 'camera', shotId: e.sourceHandle.slice(CAMERA_OUT.length), locationId: typeof d.locationId === 'string' ? d.locationId : null };
        } else if (n?.type === PREVIS_TYPE && e.sourceHandle === PREVIS_OUT && typeof d.shotRowId === 'string' && d.shotRowId) ref = { kind: 'previs', shotRowId: d.shotRowId };
        const key = ref ? JSON.stringify(ref) : '';
        if (ref && !seen.has(key)) { seen.add(key); out.push(ref); }
    }
    return out;
}

/** The Edit tool card (a modifier node whose tool is 'edit' — its node type follows the tool's kind). */
export const isEditCard = (n: NodeLike | undefined) => (n?.data as Record<string, unknown> | undefined)?.toolKey === 'edit';

/** Can this card take a cable from a Bible / Coverage card? null = yes; else the plain refusal. = resolveConnectionMeaning. */
export function cableTargetRefusal(target: NodeLike | undefined, isSoundShot: boolean): string | null {
    const res = resolveConnectionMeaning({ sourceKind: 'bible', targetKind: nodeKindFromType(target?.type, isSoundShot, target?.data) });
    return res.ok ? null : res.message;
}

export type CablePlan =
    | { ok: false; message: string }
    | { ok: true; sourceHandle: string; ref: CableRef; already: boolean };

/**
 * THE Story Bible / camera cable rule — the hand's drag (isValidConnection + onConnect) and the AD's connectNodes door both
 * ask THIS, which asks resolveConnectionMeaning (kinds from the canvas's own nodeKindOf). `sourceHandle` = the point the
 * hand dragged from; the AD gives none — a Bible card has one point, a Coverage card's camera is `camera` (its shot id, its
 * name "Camera 2", or its number "2"); several cameras and none named → a plain question listing them, nothing wired.
 */
export function planCable(req: {
    source: NodeLike | undefined; targetId: string | null; sourceKind: ConnectNodeKind; targetKind: ConnectNodeKind;
    sourceHandle?: string | null; camera?: string; cameras?: readonly { shotId: string; name: string }[]; edges: readonly EdgeLike[];
    /** The Coverage card's scene is gone (lost-loose lostLooseMessage) — said instead of "no camera yet". */
    lost?: string;
}): CablePlan {
    const { source: src, targetId } = req;
    if (!src) return { ok: false, message: 'That card is no longer on the canvas.' };
    const d = (src.data ?? {}) as Record<string, unknown>;
    let handle: string;
    let ref: CableRef;
    if (src.type === BIBLE_TYPE) {
        if (req.sourceHandle != null && req.sourceHandle !== BIBLE_OUT && req.sourceHandle !== CONNECT_HUB_OUT) return { ok: false, message: 'Drag from the Story Bible card\'s own point.' };
        if (!d.entityId) return { ok: false, message: 'Name this Story Bible card first — then wire it.' };
        handle = BIBLE_OUT;
        ref = { kind: 'bible', entityId: String(d.entityId) };
    } else if (src.type === COVERAGE_TYPE) {
        if (req.lost) return { ok: false, message: req.lost };
        if (req.sourceHandle != null) {
            if (!isCameraOut(req.sourceHandle)) return { ok: false, message: 'Drag from a camera\'s own point on the Coverage & Blocking card (Camera 1, Camera 2…).' };
            handle = req.sourceHandle;
        } else {
            const cams = req.cameras ?? [];
            const list = cams.map((c) => c.name).join(', ');
            if (!cams.length) return { ok: false, message: 'This Coverage & Blocking card has no camera yet — place a camera on it first, then wire it.' };
            const want = (req.camera ?? '').trim().toLowerCase();
            const n = /^(?:camera\s*)?(\d+)$/.exec(want);
            const cam = !want ? (cams.length === 1 ? cams[0] : null)
                : cams.find((c) => c.shotId.toLowerCase() === want || c.name.toLowerCase() === want) ?? (n ? cams[Number(n[1]) - 1] : undefined);
            if (!cam) return { ok: false, message: want ? `That card has no camera "${req.camera}" — it has ${list}. Say which one.` : `Which camera? That card has ${list} — say which one (cameraId), nothing was wired.` };
            handle = cameraOut(cam.shotId);
        }
        ref = { kind: 'camera', shotId: handle.slice(CAMERA_OUT.length), locationId: typeof d.locationId === 'string' ? d.locationId : null };
    } else if (src.type === PREVIS_TYPE) {
        if (req.sourceHandle != null && req.sourceHandle !== PREVIS_OUT && req.sourceHandle !== CONNECT_HUB_OUT) return { ok: false, message: 'Drag from the Previs card\'s own point.' };
        if (!d.shotRowId) return { ok: false, message: 'This Previs card has no shot.' };
        handle = PREVIS_OUT;
        ref = { kind: 'previs', shotRowId: String(d.shotRowId) };
    } else return { ok: false, message: 'Only a Story Bible card, a Coverage & Blocking camera or a Previs card makes this cable.' };
    if (src.id === targetId) return { ok: false, message: 'A card can\'t be wired into itself.' };
    const res = resolveConnectionMeaning({ sourceKind: req.sourceKind, targetKind: req.targetKind });
    if (!res.ok) return { ok: false, message: res.message };
    const already = req.edges.some((e) => e.source === src.id && e.sourceHandle === handle && e.target === targetId && e.targetHandle === CABLE_IN);
    return { ok: true, sourceHandle: handle, ref, already };
}

/** The plain sentence once a cable lands: "Sal now goes along with Shot 3 — Sal's picture goes along as reference (Kling), and
 *  in words." Shot → the SAME reference line the shot card shows (shotReferencePlan); Edit card → as an @mention. */
export function cableSentence(ref: CableRef, targetName: string, seg: Pick<Segment, 'modelPick' | 'job' | 'duration'> | null, p: P, already = false, movement?: string): string {
    if (ref.kind === 'previs') return `The previs ${already ? 'already goes' : 'now goes'} with ${targetName} as its Movement${movement ? ` — ${movement}` : ''}.`;
    const w = applyCables('', [], [ref], p);
    const ents = w.entityIds.map((id) => p.bibleEntities.find((e) => e.id === id)).filter((e): e is NonNullable<typeof e> => !!e);
    const names = ents.map((e) => e.name);
    const cam = ref.kind === 'camera' ? cameraTakes(p, ref.shotId, ref.locationId) : null;
    const who = cam ? cam.name : names[0] ?? 'That Story Bible entry';
    const brings = w.adds[0] ? `it brings ${w.adds[0].replace(/^.*? adds: /, '')}` : '';
    const pics = ents.reduce((n, e) => n + (e.media?.imageRef ? 1 : 0) + (e.type === 'character' && e.media?.wardrobeRef ? 1 : 0), 0);
    // ponytail: the shot's saved pick (effectivePick) — the card's line can name a live-chosen engine; same rule, same words otherwise.
    const line = !names.length ? '' : seg ? shotReferencePlan(seg, names, pics).line
        : `${namesWords(names)} ${names.length > 1 ? 'go' : 'goes'} in as an @mention (name + look + wardrobe).`;
    const parts = [brings, line, ...w.warnings].filter(Boolean);
    return `${who} ${already ? 'already goes' : 'now goes'} along with ${targetName}${parts.length ? ` — ${parts.join(' ')}` : '.'}`;
}

const ROWS = cameraRows('advanced');
function rowWord(row: ShotRow, id: CameraRowId): string | null {
    const r = ROWS.find((x) => x.id === id)!;
    const v = chosenValue(row, id, 'advanced');
    return v === null ? null : rowChoices(r, row).find((c) => c.value === v)?.label ?? v;
}

/** The camera's framing words, read from the camera card's own rows: "50mm normal lens, Medium Close-Up single, eye level, static." */
export function cameraFramingWords(row: ShotRow): string {
    const lower = (s: string | null) => (s ?? '').toLowerCase();
    // "Medium Close-Up single", "Full single shot" (a size word that isn't a close-up reads as "… shot")
    const sz = rowWord(row, 'size');
    const size = [sz, lower(rowWord(row, 'inFrame'))].filter(Boolean).join(' ') + (sz && !/up$/i.test(sz) ? ' shot' : '');
    return `${[lensWords(lensMm(row.focalLength)), size, lower(rowWord(row, 'angle')), lower(rowWord(row, 'move'))].filter(Boolean).join(', ')}.`;
}

type P = Pick<Project, 'shotRows' | 'scenes' | 'bibleEntities'> & { coverage?: Project['coverage'] };

/** One camera cable, read NOW: its name, framing words, who it sees (Bible ids) and the location. null = the camera is gone. */
export function cameraTakes(p: P, shotId: string, locationId: string | null): { name: string; words: string; seen: string[]; locationId: string | null } | null {
    const row = p.shotRows.find((r) => r.id === shotId);
    if (!row) return null;
    const cov = p.coverage?.[row.sceneId];
    const line = cov?.lines.find((l) => l.shotId === shotId);
    const setup = line ? cov!.setups.find((s) => s.id === line.setupId) : undefined;
    const seen = cov && setup ? seenBy(cov, setup).filter((id) => p.bibleEntities.some((e) => e.id === id)) : [];
    const scene = p.scenes.find((s) => s.id === row.sceneId);
    const isLoc = (id: string | null | undefined) => !!id && p.bibleEntities.some((e) => e.id === id && e.type === 'location');
    const loc = [locationId, row.locationId, scene ? sceneLocationId(scene, p.shotRows, p.bibleEntities) : null].find(isLoc) ?? null;
    return { name: row.action || 'Camera', words: cameraFramingWords(row), seen, locationId: loc };
}

export const CAMERA_GONE_WARNING = 'A camera wired in here was removed from its Coverage & Blocking — nothing is sent for it.';

/**
 * The words + mentions a prompt carries once its cables are added — THE function every target uses (shot runner, shot
 * card's line under the prompt, Edit card, New picture). Camera words join the words; every Bible id (wired cards,
 * the people a camera sees, its location) becomes the same @mention link the @ list makes. `adds` = the plain lines
 * shown under the prompt ("Camera 1 adds: …"); `entityIds` = everything the cables bring, in order.
 */
export function applyCables(text: string, links: readonly MentionLink[] | undefined, refs: readonly CableRef[], p: P): {
    text: string; links: MentionLink[]; warnings: string[]; adds: string[]; entityIds: string[];
    /** A WIRED Bible card whose entry has no picture (owner 2026-11-13): the run refuses with this line before any call. */
    refused: string | null;
} {
    const ids: string[] = [], words: string[] = [], adds: string[] = [], warnings: string[] = [];
    const nameOf = (id: string) => p.bibleEntities.find((e) => e.id === id)?.name;
    for (const r of refs) {
        if (r.kind === 'bible') { ids.push(r.entityId); continue; }
        if (r.kind === 'previs') continue;   // the Movement rides as a video (previs-card movementRow), never as words
        const t = cameraTakes(p, r.shotId, r.locationId);
        if (!t) { if (!warnings.includes(CAMERA_GONE_WARNING)) warnings.push(CAMERA_GONE_WARNING); continue; }
        words.push(t.words);
        ids.push(...t.seen, ...(t.locationId ? [t.locationId] : []));
        const who = t.seen.map(nameOf).filter((n): n is string => !!n);
        const at = t.locationId ? nameOf(t.locationId) : undefined;
        adds.push(`${t.name} adds: ${t.words}${who.length ? ` ${namesWords(who)} in frame.` : ''}${at ? ` At ${at}.` : ''}`);
    }
    const base = [text.trim(), ...words].filter(Boolean).join(' ');
    const w = withWiredEntries(base, links, ids, p.bibleEntities);
    const refused = refsWithoutPictureLine(wiredBibleIds(refs), p.bibleEntities);
    return { text: w.text, links: w.links, warnings: [...warnings, ...w.warnings], adds, entityIds: [...new Set(ids)], refused };
}

/** The Story Bible entries wired in (by id) — what the no-picture hold reads (Edit card, shot card, image editor). */
export function wiredBibleIds(refs: readonly CableRef[] | undefined): string[] {
    return (refs ?? []).filter((r): r is Extract<CableRef, { kind: 'bible' }> => r.kind === 'bible').map((r) => r.entityId);
}

/** A shot as the RUN sees it: its saved words + mentions with its cables added (applyCables, read now from the canvas's
 *  wiring store). The runner, the AD's spend gate and the engine list's door/price all call THIS, so the reference door
 *  and price stated before spending are the ones the run uses. A sound shot takes no cables. Never saved. */
export function segmentWithCables<T extends { id: string; prompt?: string; mentions?: MentionLink[]; job?: string }>(seg: T): { seg: T; warnings: string[]; adds: string[]; refused: string | null } {
    const cables = useSegmentWired.getState().byId[seg.id]?.cables ?? [];
    const p = useProjectStore.getState().project;
    if (!cables.length || !p || (seg.job && isSoundJob(seg.job as Parameters<typeof isSoundJob>[0]))) return { seg, warnings: [], adds: [], refused: null };
    const w = applyCables(seg.prompt ?? '', seg.mentions, cables, p);
    return { seg: { ...seg, prompt: w.text, mentions: w.links }, warnings: w.warnings, adds: w.adds, refused: w.refused };
}

/* S25 (owner 2026-11-16): in Ingredients mode the ingredient cards ALREADY on the canvas show what the shot's plan uses —
   BLUE from a Story Bible card (its own `bible-out`, the same cable a hand draws), GREEN from a sound card holding the
   line read (`audio-out` → the shot's `audio-in`). The plan is the truth; these cables only SHOW it: never saved
   (`PLAN_EDGE` ids are filtered out of the save), rebuilt from the plan every time. Pure. */
export const PLAN_EDGE = 'edge-plan-';
export function planCableEdges(segmentId: string, plan: { startFrom?: string; uses: ReadonlyArray<{ kind: string; id?: string; key?: string }> },
    nodes: readonly NodeLike[]): Array<Required<Pick<EdgeLike, 'source' | 'target' | 'sourceHandle' | 'targetHandle'>> & { id: string }> {
    if (plan.startFrom !== 'ingredients') return [];
    const target = `segment-${segmentId}`;
    const out: Array<Required<Pick<EdgeLike, 'source' | 'target' | 'sourceHandle' | 'targetHandle'>> & { id: string }> = [];
    const add = (source: string, sourceHandle: string, targetHandle: string) => {
        const id = `${PLAN_EDGE}${segmentId}-${source}`;
        if (!out.some((e) => e.id === id)) out.push({ id, source, target, sourceHandle, targetHandle });
    };
    for (const u of plan.uses) {
        if ((u.kind === 'person' || u.kind === 'location' || u.kind === 'prop') && u.id) {
            const card = nodes.find((n) => n.type === BIBLE_TYPE && (n.data as Record<string, unknown> | undefined)?.entityId === u.id);
            if (card) add(card.id, BIBLE_OUT, CABLE_IN);
        } else if (u.kind === 'line-read' && u.key) {
            const card = nodes.find((n) => n.type === 'soundNode' && (n.data as Record<string, unknown> | undefined)?.mediaKey === u.key);
            if (card) add(card.id, 'audio-out', 'audio-in');
        }
    }
    return out;
}
