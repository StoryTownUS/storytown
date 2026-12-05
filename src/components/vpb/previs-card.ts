/* ═══════════════════════════════════════════════════════════════
   previs-4-card (owner GO + autopilot 2026-11-30) — THE PREVIS CARD on the Muybridge canvas and the shot's MOVEMENT input.
   "We're a node system… the same blocking can be reused for another shot or another aspect, because it's a node on its own."

   The card (`previsNode`, PrevisCardNode.tsx) saves ONLY `{ shotRowId }` = its BIRTH shot (identity by id). Its name is the
   picked take's, "Previs 1A · take 3", forever — wired into another shot it keeps that name. Its one out point
   (`previs-out`) lands on a shot card's cable point (`bible-in`, canvas-cables CABLE_IN); `cablesInto` reads it at RUN time
   as `{ kind: 'previs', shotRowId }` — no copy is stored on the shot.

   ONE rule (`movementRow`), every door — the shot card's "Movement:" line, the runner's send, the AD's shot words:
     · the model reads a movement video  = its Studio Bridge manifest says so (`video-conditioning` = "3D blocking gray-box →
       styled video", or `motion-control`) — never a hand list (`movementReader`);
     · and the shot's send door carries it  = the same manifest also has the shot's reference door (`video-to-video`:
       `sourceVideo` → the maker's video slot). A model that reads one through another door is greyed with that reason;
     · length: the take vs the maker's own reference-video lengths (lib/shot-mode REFERENCE_LIMITS, from the makers' docs)
       — "4.0 s · fits" / "31.0 s · Seedance 2.5 takes 1.8–30.2 s here" (dimmed, never trimmed);
     · frame shape: the take's pixels vs what a print at the shot's shape makes (previsPixels) — another shape = "Print for
       9:16" (a new take through the SAME print function), never stretched. A take already printed at the shot's shape is
       used for that shot (`takeForShape`), so one Previs card feeds a 16:9 and a 9:16 shot.
   Greyed = still there, cable kept, NOT sent; the reason is the row's hover.
   ═══════════════════════════════════════════════════════════════ */

import type { Project } from '@/lib/schema';
import type { Capability } from '@/lib/studio-bridge/types';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { findMenuModel } from '@/lib/menu-models';
import { plainModelName } from '@/lib/capability-map';
import { REFERENCE_LIMITS } from '@/lib/shot-mode';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { effectivePick } from './ltx/segment-provider-pick';
import { pickedPrevisTake, previsPixels, previsTakeName, type PrevisTake, type PrevisTakesRow } from '@/lib/set3d/previs-print';

/** The node type — SAVED in projects, never rename. */
export const PREVIS_NODE_TYPE = 'previsNode';
/** The card's one out point (= REFERENCE_HANDLES.previsOut). */
export const PREVIS_OUT = 'previs-out';

/** What the card saves: its BIRTH shot (storyboard shot row id). */
export interface PrevisCardData { shotRowId: string | null }

/** The manifest flags that mean "reads a movement video". */
const READS_MOVEMENT: readonly Capability[] = ['video-conditioning', 'motion-control'];

/** Does the shot's model read a movement video, and can the shot's send carry it? Read from the bridge manifest only. */
export function movementReader(pick: string | undefined): { name: string; reads: boolean; sends: boolean; manifestId: string | null } {
    const m = findMenuModel(pick);
    if (!m) return { name: 'This model', reads: false, sends: false, manifestId: null };
    const p = PROVIDERS.find((x) => x.id === m.manifestId);
    const caps = p?.models.find((x) => x.id === m.modelId)?.capabilities ?? p?.capabilities ?? [];
    const reads = caps.some((c) => READS_MOVEMENT.includes(c));
    // ponytail: the shot's ONE video door is `video-to-video` + sourceVideo (shotRefSend). A model that reads a movement
    // video only through another door (Seedance 2.0's providerOptions.conditioningVideo, Kling's motion-control) is greyed
    // with its own reason until that door is wired for shots.
    return { name: plainModelName(m), reads, sends: reads && !!p?.capabilities.includes('video-to-video'), manifestId: m.manifestId };
}

const ratioOf = (w: number, h: number) => w / h;
/** The take printed at this shot's shape: the picked one if it fits, else the newest that does, else the picked one. */
export function takeForShape(row: PrevisTakesRow | null | undefined, aspect: string): PrevisTake | undefined {
    const picked = pickedPrevisTake(row);
    const want = previsPixels(aspect);
    const fits = (t: PrevisTake) => t.width === want.width && t.height === want.height;
    if (!picked || fits(picked)) return picked;
    return [...(row?.previsTakes ?? [])].filter(fits).sort((a, b) => b.n - a.n)[0] ?? picked;
}

/** One Movement row, as every door shows / sends it. */
export interface MovementRow {
    /** "Previs 1A · take 3" — the BIRTH name. */
    name: string;
    take: PrevisTake;
    /** Lit = it is sent with this shot. */
    lit: boolean;
    /** Why it is greyed (the row's hover), null when lit. */
    why: string | null;
    /** "4.0 s · fits" / "6.0 s · Seedance 2.5 takes 1.8–30.2 s here" / "4.0 s". */
    length: string;
    /** Another frame shape → the shape to print for ("9:16"), else null. */
    printFor: string | null;
    /** Which file rides: the Previs (room + mannequins). */
    part: 'previs' | 'guide';
    /** The MediaKey that rides (when lit). */
    key: string;
    /** The model's plain name ("Seedance 2.5"). */
    model: string;
}

/** THE rule. `row` = the birth shot's take fields; `pick` = the shot's model pick; `aspect` = the shot's frame shape. */
export function movementRow(row: PrevisTakesRow | null | undefined, pick: string | undefined, aspect: string): MovementRow | null {
    const take = takeForShape(row, aspect);
    if (!take) return null;
    const r = movementReader(pick);
    const secs = `${take.lengthS.toFixed(1)} s`;
    const lim = r.manifestId ? REFERENCE_LIMITS[r.manifestId]?.videoTotal : undefined;
    const tooLong = !!lim && (take.lengthS < lim[0] || take.lengthS > lim[1]);
    const length = !lim ? secs : tooLong ? `${secs} · ${r.name} takes ${lim[0]}–${lim[1]} s here` : `${secs} · fits`;
    const want = previsPixels(aspect);
    const otherShape = Math.abs(ratioOf(take.width, take.height) - ratioOf(want.width, want.height)) > 0.01;
    const printFor = otherShape ? aspect : null;
    // ponytail: every model lit today reads the room picture (Seedance's "@Video1" camera + blocking). The Motion guide
    // (depth) is for depth / pose models (LTX IC-LoRA) — none of them takes a shot's video yet; they'd get 'guide' here.
    const part = 'previs' as const;
    const why = !r.reads ? `${r.name} doesn't take a movement video`
        : !r.sends ? `${r.name} reads a movement video, but not from a shot card yet`
        : tooLong ? `${r.name} takes a ${lim![0]}–${lim![1]} s movement video here — this take is ${secs}`
        : printFor ? `This take is ${take.width}×${take.height} — this shot is ${aspect}. Print for ${aspect} (never stretched)`
        : null;
    return { name: previsTakeName(take.shotName, take.n), take, lit: !why, why, length, printFor, part, key: part === 'previs' ? take.previsKey : take.guideKey, model: r.name };
}

/** The birth shot row of a cable (null = the shot is gone). */
export const birthRowOf = (p: Pick<Project, 'shotRows'> | null | undefined, shotRowId: string) => p?.shotRows.find((r) => r.id === shotRowId) ?? null;

/** The card's plain line when its birth shot is gone / has no take. */
export function previsCardGone(p: Pick<Project, 'shotRows'> | null | undefined, shotRowId: string | null): string | null {
    if (!shotRowId) return 'This Previs card has no shot.';
    const row = birthRowOf(p, shotRowId);
    if (!row) return 'The shot this previs was printed from was removed — nothing is sent from this card.';
    if (!row.previsTakes?.length) return 'No take printed yet — Print it in the 3D room (Shot mode).';
    return null;
}

/** The AD's shot words: "movement: Previs 1A take 3 (Seedance 2.5 reads it)" / "(greyed — Kling 3 doesn't take a movement video)". */
export function movementWords(m: MovementRow): string {
    return `movement: ${m.name.replace(' · ', ' ')} (${m.lit ? `${m.model} reads it` : `greyed — ${m.why}`})`;
}

/** previs-5-true-price (owner 2026-11-30): THE answer to "a movement rides → what is REALLY sent". The runner's send
 *  (movementRide) AND every price of the shot (videoCell → the shot card, the AD pay card, lookUpPrice) read THIS — the
 *  maker's video-input mode (reference-to-video, the shot's `video-to-video` door) with the take's seconds as the input
 *  video. null = nothing rides (no cable / greyed) → the shot's normal send and price. */
export function movementSend(m: MovementRow | null | undefined): { capability: 'video-to-video'; sourceSeconds: number; key: string; name: string } | null {
    return m?.lit ? { capability: 'video-to-video', sourceSeconds: m.take.lengthS, key: m.key, name: m.name } : null;
}

/** The file that rides with a shot when its Movement is lit — read from the vault by MediaKey (never a blob: URL saved). The
 *  shot's first / last frame and Bible pictures go along as the reference pictures (the maker's video mode takes no first
 *  frame of its own). `getMedia` is passed in (the runner's own vault read; a mock in tests). */
export async function movementRide(
    m: MovementRow, pictures: { frame?: Blob | null; endFrame?: Blob | null; refs?: readonly string[] },
    getMedia: (key: string) => Promise<Blob | null | undefined>,
): Promise<{ sourceVideo: Blob; refImages: string[]; shotMode: 'video-to-video'; sourceSeconds: number }> {
    const send = movementSend(m);
    if (!send) throw new Error(m.why ?? 'The movement is not sent with this shot.');
    const sourceVideo = await getMedia(send.key);
    if (!sourceVideo?.size) throw new Error(`${m.name} is no longer in the media vault — Print it again. Nothing was sent.`);
    const frames = await Promise.all([pictures.frame, pictures.endFrame].filter((b): b is Blob => !!b).map(blobDataUrl));
    return { sourceVideo, refImages: [...frames, ...(pictures.refs ?? [])], shotMode: send.capability, sourceSeconds: send.sourceSeconds };
}

async function blobDataUrl(b: Blob): Promise<string> {
    const bytes = new Uint8Array(await b.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${b.type || 'application/octet-stream'};base64,${btoa(bin)}`;
}

/** A shot's Movement as the RUN / the card / the AD see it NOW: the first Previs cable into it (canvas wiring store), its
 *  birth shot's takes, the shot's model pick and shape. null = no Previs cable. `gone` = a cable whose take can't be read. */
export function shotMovement(segId: string, pick: string | undefined, aspect: string): { row: MovementRow | null; gone: string | null } | null {
    const ref = useSegmentWired.getState().byId[segId]?.cables?.find((c) => c.kind === 'previs');
    if (!ref || ref.kind !== 'previs') return null;
    const p = useProjectStore.getState().project;
    const gone = previsCardGone(p, ref.shotRowId);
    return gone ? { row: null, gone } : { row: movementRow(birthRowOf(p, ref.shotRowId), pick, aspect), gone: null };
}

/** "movement: Previs 1A take 2" — the ride named on the shot card's engine line and the AD pay card (lit only). */
export const movementEngineWords = (m: MovementRow | null | undefined): string | null => (movementSend(m) ? `movement: ${m!.name.replace(' · ', ' ')}` : null);

/** The AD's words for a shot's Movement (readCanvas / the shot list), read with the SAME pick + shape the run uses. */
export function shotMovementWords(segId: string): string | null {
    const seg = useSegments.getState().segments.find((s) => s.id === segId);
    if (!seg) return null;
    const mv = shotMovement(segId, effectivePick(seg), seg.aspect || useOutputAspect.getState().aspect || '16:9');
    return !mv ? null : mv.gone ? `movement: greyed — ${mv.gone}` : mv.row ? movementWords(mv.row) : null;
}

/** The Previs cards to put on the canvas by themselves: a shot row with a printed take whose card was never placed, and
 *  whose shot card IS on the canvas (the card lands next to it, cabled in). Once placed, never again (`previsCardPlaced`). */
export function previsCardsToPlace(
    rows: ReadonlyArray<{ id: string; previsTakes?: unknown[]; previsCardPlaced?: true }>,
    segments: ReadonlyArray<{ id: string; shotRowId?: string }>,
    nodes: ReadonlyArray<{ id: string; type?: string; data?: Record<string, unknown> }>,
): Array<{ shotRowId: string; shotNodeId: string }> {
    const out: Array<{ shotRowId: string; shotNodeId: string }> = [];
    for (const r of rows) {
        if (!r.previsTakes?.length || r.previsCardPlaced) continue;
        if (nodes.some((n) => n.type === PREVIS_NODE_TYPE && n.data?.shotRowId === r.id)) continue;
        const seg = segments.find((s) => s.shotRowId === r.id && nodes.some((n) => n.id === `segment-${s.id}`));
        if (seg) out.push({ shotRowId: r.id, shotNodeId: `segment-${seg.id}` });
    }
    return out;
}

/** The AD's cablePrevisToShot AND the hand's drag land on the same cable: put (or find) the birth shot's Previs card next to
 *  the shot card (`putPrevisCard`), then THE cable writer (the canvas connector → planCable → writeCableRef). Read back:
 *  the cable is on the canvas (by id) and the shot's Movement words. Throws in plain words. `segId` = the Muybridge shot. */
export async function cablePrevisToShot(birthShotRowId: string, segId: string): Promise<{ cardId: string; edgeId?: string; message: string; movement: string | null }> {
    const { getCanvasCardDoors, getCanvasConnector, getCanvasEdgeReader } = await import('./ltx/muybridge-handle');
    const p = useProjectStore.getState().project;
    const row = birthRowOf(p, birthShotRowId);
    if (!row) throw new Error('That storyboard shot is not in this project.');
    if (!row.previsTakes?.length) throw new Error('That shot has no printed previs yet — Print it in the 3D room first (printShotPrevis).');
    if (!useSegments.getState().segments.some((s) => s.id === segId)) throw new Error('That shot is not on the Muybridge timeline.');
    const doors = getCanvasCardDoors();
    const connect = getCanvasConnector();
    if (!doors?.putPrevisCard || !connect) throw new Error('Muybridge is not open, so I can\'t cable the previs. Open Muybridge first, then ask again.');
    const shotNode = `segment-${segId}`;
    const put = doors.putPrevisCard(row.id, { nearNodeId: shotNode });
    if (!put.ok) throw new Error(put.error);
    const cardId = put.cardId!;
    // a new card is on the canvas after React's next render — the writer needs it there (≤1 s)
    for (let i = 0; i < 20 && !doors.read(cardId); i++) await new Promise((r) => setTimeout(r, 50));
    let res = connect(cardId, shotNode);
    for (let i = 0; i < 10 && !res.ok && /can.t find/i.test(res.message); i++) { await new Promise((r) => setTimeout(r, 100)); res = connect(cardId, shotNode); }
    if (!res.ok) throw new Error(res.message);
    for (let i = 0; i < 10 && !getCanvasEdgeReader()?.(cardId, shotNode, res.edgeId); i++) await new Promise((r) => setTimeout(r, 100));
    if (!getCanvasEdgeReader()?.(cardId, shotNode, res.edgeId)) throw new Error('The previs cable did not land on the canvas.');
    // the canvas's wiring pass fills the shot's cable list a moment later — the Movement is read from the SAME rule now
    const seg = useSegments.getState().segments.find((s) => s.id === segId)!;
    const mv = movementRow(row, effectivePick(seg), seg.aspect || useOutputAspect.getState().aspect || '16:9');
    const movement = mv ? movementWords(mv) : null;
    return { cardId, ...(res.edgeId ? { edgeId: res.edgeId } : {}), message: `${res.message}${movement ? ` Its ${movement}.` : ''}`, movement };
}
