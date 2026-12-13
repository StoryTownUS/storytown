/* ═══════════════════════════════════════════════════════════════
   videoCell — THE one answer to "which video engine runs, on which provider, with what send, at what price"
   (VIDEO-GRID, owner 2026-11-11: "Video and sound go through the grid." Same law as pictureCell:
   picked cell = cell run = price shown = usage ledger.)

   (job, wanted engine words or cell id, length, size, shape, the user's keys) → ONE grid cell + the EXACT send
   (seconds, resolution, aspect, fps) + the price of THAT send. The AD pay card, the shot card's price line and the
   run (use-segment-runner) all read this one answer:
     - `want` named → exactly that engine, or a LOUD refusal listing what the keys CAN run. Never "best available".
     - no `want` → the SAME best available the Model menu shows (`bestRow`), named in the answer BEFORE the run.
     - "ready" = the grid's own truth for THIS job (rankModels → cellTruth) + `runGate` — never the hand catalog in
       /api/capabilities (it lacked fal Kling 4.0 Flash, so a "ready" engine failed "not available for
       image-to-video" at run time — live 2026-11-11).
     - length: LENGTH LOCK (owner 2026-11-13) — the nearest of `shotLengths` (the door's own lengths inside the
       model's), said before the run when it differs from the ask. `lockedLength` sets a SHOT to it at once.
     - size: the asked size for THIS shot (any words — videoSizeSetting), else the engine's own default (makerDefaultSize —
       there is no film resolution, owner 2026-11-25); a door that doesn't make it → its nearest size, said in REAL PIXELS before the run. The price + real pixels are of exactly this send (quoteVideoJob).
   After the run `ranAnotherCell` says when the answer came from another provider (a swap → loud).
   ═══════════════════════════════════════════════════════════════ */

import { rankModels, chosenModel, plainModelName, type RankedModel, type Job, type JobSpec, type ModelCapability } from '@/lib/capability-map';
import { rankShotModels, shotJobOf, shotEngines, splitByShape, startFromJob, START_FROM_JOB, START_FROM_WORDS } from '@/lib/shot-video-plan';
import type { Capability } from '@/lib/studio-bridge/types';
import { CAPABILITY_MAP, NOT_WIRED_NOTE } from '@/lib/menu-models';
import { runGate } from '@/lib/studio-bridge/key-access';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import { gridCellByMenuId, i2vShapeFromImage } from '@/lib/studio-bridge/grid';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { sameModelCells, sameModelName } from '@/lib/studio-bridge/same-model-doors';
import { pixelOffers } from '@/lib/studio-bridge/pixel-sizes';
import { shotRunDoor, doorSeconds, allowedLengths, nearestLength, lengthRangeWords, snappedLengthWords } from '@/lib/studio-bridge/reference-images';
import { userKeySet } from '@/lib/capability-keys';
import { canonicalLength, isSoundJob, type Segment } from '@/lib/segments';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import { resolutionLabel } from '@/lib/shot-choices';
import { setShotLengthRule } from '@/lib/shot-length-rule';
import { BRIDGE_PROVIDER_ALIASES, bestRow, clipCapabilityForJob } from './segment-provider-pick';
import { payCardLine } from '@/lib/studio-bridge/pay-card-line';
import { resolveEngine, closestEngines, engineLabel, engineFromIdWords, type EngineView } from '@/lib/engine-names';
import { gpuVideoPixels, askedVideoPixels, GPU_SIZE_SCALE, LTX_RECIPE_SIZE } from '@/lib/ltx-gpu-tools';
import { isDfrModel, dfrSize, dfrFrames, dfrSeconds, temporalOfFps, DFR_FPS, type DfrTemporal, type DfrSpatial } from '@/lib/dfr-engine';

export interface VideoAsk {
    /** The shot job (text-to-video, image-to-video, first-last-frame, keyframes, audio-to-video, video-to-video). */
    job: string;
    /** The engine the director/AD named: a cell id "manifest|model" (or old alias), a name, "name · door",
     *  "door name", "name via door". Empty / 'best' = best available. */
    want?: string;
    /** Seconds asked (for a clip/sound job: the source's own length). */
    seconds: number;
    /** Size asked for this shot, in any words ('720p', '4K', '1280×720' — videoSizeSetting); absent = the engine's own default (makerDefaultSize). */
    resolution?: string;
    aspect?: string;
    fps?: number;
    /** Story Bible names in the words (a reference-picture door may run instead — shotRunDoor). */
    names?: readonly string[];
    /** A clip job whose engines must really declare this ability (grid cell `abilities`), e.g. Replace Character /
     *  perf transfer = 'performance-transfer'. Without it, cells another module sends (`wireOwner`) are left out:
     *  /api/generate-video can't run them. */
    ability?: Capability;
    /** CHANGE-CARDS-SETTINGS: a Change it card's own your-GPU engines (`comfyui|<recipe>`, clip-tools cardGpuEngines) —
     *  allowed beside the `ability` cells (a GPU recipe carries no maker ability; the card lists it as its engine). */
    gpuEngines?: readonly string[];
    /** A clip job's source pixels (probed) — an engine that makes the clip at its source's size (LTX-2 19B restyle)
     *  prices and shows THESE; the run sends the same (changeVideo `source`). */
    source?: { w: number; h: number };
    /** DFR only: the 4K path — 1 normal, 2 "save memory" (stage 2 at half size, tiled finish; sizes /128). */
    spatial?: DfrSpatial;
    /** SHIP R-2: the run will carry a start picture (a wired / Properties picture) — the server then runs it as
     *  image-to-video whatever the job says, and some models make it in the PICTURE's shape (grid `i2vShapeFromImage`). */
    startPicture?: boolean;
    /** S25 size truth: the start picture's real pixels (project.mediaShapes — `startPictureSize` in make-fill), when known. */
    startPictureSize?: { w: number; h: number } | null;
    /** AD-FIX K2 (MT-7): the shot's Start from tool (its plan). Ingredients has NO first frame: the shape is the shot's
     *  own, said as sent ("Shape: 21:9 · 1584×672 sent"), never "follows the first frame". */
    startFrom?: 'first-frame' | 'ingredients';
    /** FIX P1 (KC11-3): the shot's shown take's record (`Model`, `Resolution`) — its REAL pixels are this send's size
     *  when the same engine made it (`takeMadeSize`), so the card says "1568×672", never a shape where a size goes. */
    take?: Record<string, string> | readonly Record<string, string>[];
    /** previs-5-true-price: the Muybridge shot this ask is for — a Previs cable into it (its Movement) is read for the cell
     *  that runs, and a lit one is priced as the maker's video-input send (previs-card movementSend). */
    shotId?: string;
    /** UPRES LADDER: the shot's Draft row — the MAKER's own draft mode (ModelSpec.draft: Seedance 2.5, FLUX 3). Sent and
     *  priced only on an engine that has one; on any other engine it is said, never silently dropped. */
    draft?: boolean;
}

/** The fields that change the price — the SAME object the runner puts on the wire. */
export interface VideoSend { seconds: number; resolution?: string; aspect: string; fps?: number;
    /** LTX-1: your GPU makes EXACTLY these pixels (the asked W×H snapped to 32 — gpuVideoPixels); cloud doors: unset. */
    width?: number; height?: number;
    /** DFR (Fidelity) only: the pod's own fields — stage-1 frames (8n+1), temporal rounds (fps 24×2^t), 4K path. */
    dfr?: { frames: number; temporal: DfrTemporal; spatial: DfrSpatial };
    /** S25 size truth: present only when the model's image-to-video takes NO shape (grid `i2vShapeFromImage`) — the
     *  first frame's shape it will come out in ('21:9'), null when the picture's size isn't known. The after-check
     *  compares the file with THIS, never with a shape that was not sent. */
    followsFrame?: string | null;
    /** UPRES LADDER: the maker's draft rides (shotProviderOptions `draft`) — priced as the draft. */
    draft?: true }

export interface VideoCell {
    /** The grid cell id ("manifestId|modelId") — what seg.modelPick stores; the pay card / ledger name it. */
    pick: string;
    /** The provider id sent to /api/generate-video (the alias table's bridge id). */
    bridgeId: string;
    modelId: string;
    /** The door that really runs (a reference-picture door when the words name Bible pictures). */
    run: { manifestId: string; modelId?: string };
    /** "Kling 4.0 Flash · fal.ai" — the pay card, the shot card and the take label say this. */
    words: string;
    /** True when the director named it; false = best available (still named in `words`). */
    named: boolean;
    local: boolean;
    send: VideoSend;
    /** USD for this exact send, or null (no price — the gate asks). */
    usd: number | null;
    /** When usd is null because the maker publishes no money price: the card's words ("price not published by Akool"). */
    priceNote?: string;
    /** Real pixels of this send ("1280×720"), or null when not measured. */
    sizeText: string | null;
    /** Plain lines said BEFORE the run: a length or size the door can't make exactly. */
    notes: string[];
    /** previs-5-true-price: the shot's Movement for THIS cell (previs-card shotMovement) — the runner rides exactly this;
     *  `words` = "movement: Previs 1A take 2" when it is lit (and priced in `usd`). Absent = no Previs cable. */
    movement?: { row: import('../previs-card').MovementRow | null; gone: string | null; words: string | null };
}

export type VideoCellAnswer = VideoCell | { error: string };

const idOf = (r: RankedModel) => `${r.model.manifestId}|${r.model.modelId}`;
const isGpuRow = (r: RankedModel) => r.model.manifestId === 'comfyui' || r.model.keyNeeded === 'comfyui';

/** The door words of a row: the grid cell's door ("fal.ai", "Higgsfield"), 'your GPU', else the row's provider label. */
export function doorOf(r: RankedModel): string {
    if (isGpuRow(r)) return 'your GPU';
    return gridCellByMenuId(idOf(r))?.door.doorName ?? r.model.provider;
}
/** A ranked row as the ONE resolver sees it (engine-names.ts). */
export const rankedView = (r: RankedModel, door: (r: RankedModel) => string = doorOf): EngineView => ({ ...r.model, door: door(r) });
/** "Kling 4.0 Flash · fal.ai"; a GPU row = its card name "LTX-2.5 22B Distilled · Two-Stage · your GPU" (engineLabel). */
export const rowWords = (r: RankedModel) => engineLabel(rankedView(r));

/** Pure (tested): the rows a director's words name — THE resolver (engine-names.ts `resolveEngine`): exact cell id /
 *  alias first; an id-shaped word only its exact cell (SHIP R-1); then any spelling of the name ± door; then a door
 *  alone. More than one = ambiguous (the caller refuses, listing them). */
export function matchVideoRows(rows: readonly RankedModel[], want: string, door: (r: RankedModel) => string = doorOf): RankedModel[] {
    return resolveEngine(rows, want, (r) => rankedView(r, door), (w) => !!getProviderById(w));
}

/** H-RUN-90: the size a director asks for, in any words ("720p", "720", "HD", "4K", "2160p", "768p", "1280×720") →
 *  the stored setting ('480p' | '720p' | '1080p' | '1440p' | '4k'), or null when it isn't a size. Pixels map by their
 *  short side; videoCell then says the real pixels of the send (and when they differ from the pixels asked). */
export function videoSizeSetting(word: string): string | null {
    const w = word.trim().toLowerCase().replace(/\s+/g, '');
    const px = w.match(/^(\d{3,4})[x×*:](\d{3,4})$/);
    const short = px ? Math.min(Number(px[1]), Number(px[2]))
        : /^(4k|uhd|2160p?)$/.test(w) ? 2160 : /^(2k|qhd|1440p?)$/.test(w) ? 1440 : /^(fhd|fullhd|1080p?)$/.test(w) ? 1080
        : /^(hd|720p?|768p?)$/.test(w) ? 720 : /^(sd|480p?)$/.test(w) ? 480 : NaN;
    if (!Number.isFinite(short)) return null;
    // ponytail: nearest of the five stored settings by short side; odd pixel asks (e.g. 1344×768) land on 720p and the note says the real size.
    const steps: Array<[number, string]> = [[480, '480p'], [720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4k']];
    return steps.reduce((a, b) => (Math.abs(b[0] - short) < Math.abs(a[0] - short) ? b : a))[1];
}

/** "480p" → 480, "4k" → 2160, unknown → NaN. */
const lines = (s: string) => (/^4k$/i.test(s) ? 2160 : /^2k$/i.test(s) ? 1440 : parseInt(s, 10));

/** Pure (tested): the size a door makes when `wanted` is asked — `wanted` when offered (or nothing is declared),
 *  else the largest offered at or under it, else the smallest offered. */
/** FIX O1 (KC10-1/KC10-2: the pay card said "MiniMax H3 doesn't make 1080p" while the Resolution list offered 1080p):
 *  THE sizes a door makes — its model's own list (pixel-sizes), else the door's. The run's clamp (`videoCell` →
 *  `doorResolution`) AND the card's Resolution list (SegmentSettings `resolutionChoices`) read this one list. */
export function doorSizes(manifestId: string, modelId: string | undefined): readonly string[] {
    const offer = pixelOffers().find((o) => o.manifestId === manifestId && o.modelId === modelId);
    return (offer?.settings ?? getProviderById(manifestId)?.videoControls?.resolutions ?? []) as readonly string[];
}

/** Shape-not-resolution (owner 2026-11-25): a shot with no size of its own is made at the engine's OWN default — the
 *  first size its own menu lists (doorSizes; manifests declare no other default). undefined = the door states no sizes
 *  (nothing is sent; the maker decides). */
export function makerDefaultSize(manifestId: string | undefined, modelId: string | undefined): string | undefined {
    return manifestId ? doorSizes(manifestId, modelId)[0] : undefined;
}

export function doorResolution(offered: readonly string[], wanted: string | undefined): string | undefined {
    if (!wanted || !offered.length || offered.includes(wanted)) return wanted;
    const w = lines(wanted);
    if (!Number.isFinite(w)) return wanted;
    const sorted = [...offered].filter((o) => Number.isFinite(lines(o))).sort((a, b) => lines(a) - lines(b));
    return [...sorted].reverse().find((o) => lines(o) <= w) ?? sorted[0] ?? wanted;
}

/** H-RUN-99 (live: changeClip offered "MiniMax H3 Max Camera · fal" for a restyle, priced $0.56; the server said it
 *  "can't do video to video", 502): a cell may restyle a clip (video in → video out, by words) only when
 *   - the door the server routes accepts 'video-to-video' (route() matches the manifest's own capabilities), and
 *   - the model's OWN abilities say video-to-video and not performance transfer (those need a character picture), or
 *     it has none and its door is a pure clip door (no text/image-to-video on it — a mixed door's v2v is another model's).
 *  Exported for the guard test. */
export function canRestyle(r: RankedModel): boolean {
    const cell = gridCellByMenuId(idOf(r));
    const door = getProviderById(cell?.door.manifestId ?? r.model.manifestId);
    const own = cell?.abilities;
    // A model whose maker says it restyles too (LTX-2 19B: prompt + video_strength — its ModelSpec carries 'restyle')
    // runs on a picked door even when the door-wide list lacks video-to-video (route()'s own-model rule).
    const says = !!own?.includes('video-to-video') && !!door?.models.find((m) => m.id === (cell?.doorModelId ?? r.model.modelId))?.supportedFeatures?.includes('restyle');
    if (!door || (!door.capabilities.includes('video-to-video') && !says)) return false;
    if (own?.length) return own.includes('video-to-video') && (!own.includes('performance-transfer') || says);
    return !door.capabilities.some((c) => c === 'text-to-video' || c === 'image-to-video');
}

/** H-RUN-104b (live: the AD offered "LTX-2 19B" — a performance-transfer cell on a door with no video-to-video — as a
 *  restyle engine): the AD's restyle lists (listVideoEngines job video-to-video, readToolEngines "restyle") offer
 *  ONLY the rows videoCell's restyle filter accepts — your GPU, or a non-wireOwner cell that `canRestyle`. Only
 *  `model.manifestId|modelId|keyNeeded` are read. */
export function offeredForRestyle(r: { model: { manifestId: string; modelId: string; keyNeeded?: string } }): boolean {
    const row = r as RankedModel;
    return isGpuRow(row) || (!gridCellByMenuId(idOf(row))?.wireOwner && canRestyle(row));
}

const jobWords = (j: string) => { const w = j.replace(/-/g, ' '); return `${/^[aeiou]/.test(w) ? 'an' : 'a'} ${w} shot`; };

export interface VideoCellDeps {
    ctx?: TruthContext;
    ranked?: RankedModel[];
    /** A size a caller (perf-transfer) already decided when the ask names none. There is no film size (2026-11-25). */
    filmResolution?: string;
    /** Price one send (default: the Bridge price door, ad-job-quote.quoteVideoJob). Injected by tests. */
    quote?: (input: { manifestId: string; modelId?: string; seconds: number; resolution?: string; aspect?: string; capability?: string; sourceWidth?: number; sourceHeight?: number; sourceSeconds?: number; draft?: boolean }) => Promise<{ usd: number; sizeText: string | null; videoInputSeconds?: number } | null>;
    /** The shot's Movement for a cell (default: previs-card shotMovement — the canvas wiring store). Injected by tests. */
    movement?: (shotId: string, pick: string, aspect: string) => { row: import('../previs-card').MovementRow | null; gone: string | null } | null;
}

/** GPU TEST H6 (owner report #7): a take your GPU made on a shot left on Best available pins that GPU engine, so a
 *  moment the GPU doesn't answer (busy rendering) never turns the next retake into a paid cloud engine. Pure. */
export function gpuPickAfterTake(seg: Pick<Segment, 'modelPick'>, ranPick: string): Partial<Pick<Segment, 'modelPick'>> {
    return !seg.modelPick && ranPick.startsWith('comfyui|') ? { modelPick: ranPick } : {};
}

/** LENGTH LOCK — THE lengths a shot can be on this engine row (`allowedLengths` of its door + its own spec);
 *  [] = no lock: the length follows the source (clip / sound jobs) or nothing is stated. */
export function shotLengths(row: { model: { manifestId: string }; spec: JobSpec }, job: string): number[] {
    const cap = clipCapabilityForJob(job);
    if (row.spec.lengthFollowsInput || cap === 'video-to-video' || cap === 'audio-to-video') return [];
    const id = row.model.manifestId;
    return allowedLengths(getProviderById(id) ? id : BRIDGE_PROVIDER_ALIASES[id] ?? id, row.spec);
}

/** LENGTH LOCK — the length a shot must become on its engine, and the plain notice, or null when it already is one
 *  of its engine's lengths. "Shot C is now 6 s — LTX 2.5 Fast makes 6, 8 … or 20 s." Same engine rule as the card
 *  (`chosenModel` over the user's keys). */
export function lockedLength(seg: Pick<Segment, 'id' | 'job' | 'modelPick' | 'duration'> & Partial<Pick<Segment, 'startFrom' | 'lastKey' | 'refKeys' | 'inputVideoKey' | 'inputAudioKey'>>, all: readonly Segment[] = []): { seconds: number; words: string; maker: string } | null {
    if (isSoundJob(seg.job) || !(seg.duration > 0)) return null;
    const row = chosenModel(rankShotModels(CAPABILITY_MAP, seg, userKeySet(), seg.duration), seg.modelPick); // FIX O1
    const lengths = row ? shotLengths(row, shotJobOf(seg)) : [];
    if (!row || !lengths.length) return null;
    // ponytail: 0.15 s slack — a made take is often 6.04 s for a 6 s ask; that is the engine's length, not a wrong one.
    if (lengths.some((d) => Math.abs(d - seg.duration) < 0.15)) return null;
    const seconds = canonicalLength(seg.job, nearestLength(lengths, seg.duration));
    // KR3-7: no real change (canonicalLength rounds back to the shot's length) → no notice.
    if (Math.abs(seconds - seg.duration) < 0.15) return null;
    const name = all.some((s) => s.id === seg.id) ? shotName(seg.id, all) : 'This shot';
    const maker = plainModelName(row.model);
    return { seconds, maker, words: `${name} is now ${seconds} s — ${maker} makes ${lengthRangeWords(lengths)}.` };
}
// The shot store applies it on every engine / kind change (card, Make box, AD, canvas) — one rule, every door.
setShotLengthRule(lockedLength);

/** The shot jobs the Bridge's route() dispatches by manifest capability (video-router BRIDGE_CAPABILITIES). */
const BRIDGE_ROUTED = new Set(['text-to-video', 'image-to-video', 'audio-to-video', 'keyframed-multi']);
/** False when the row's run door (its manifest) doesn't list this job's capability — route() would refuse it. */
/** G9 (rehearsal 2): the ONE words for a source clip smaller than an engine takes — the run's refusal (videoCell) and the
 *  engine list (listVideoEngines) say the same, so a list never offers as ready what the run refuses. null = fits / unknown. */
export function sourceTooSmall(manifestId: string, source?: { w: number; h: number }): string | null {
    const id = getProviderById(manifestId) ? manifestId : BRIDGE_PROVIDER_ALIASES[manifestId] ?? manifestId;
    const minPx = getProviderById(id)?.sourceMinPx;
    // The maker's rule is the clip's HEIGHT (fal, live 2026-12-10: "Minimum height is 720 pixels. Found 624 pixels height.").
    return minPx && source && source.h < minPx
        ? `needs a clip at least ${minPx} px tall — this take is ${source.h}. Upscale it first` : null;
}
/** proofs-change-it: THE refusal for a too-small source — videoCell (shots) and the Change it card + its run say it. */
export function sourceRefusal(words: string, manifestId: string, source?: { w: number; h: number } | null): string | null {
    const small = sourceTooSmall(manifestId, source ?? undefined);
    return small ? `${words} ${small} or pick another model. Nothing was spent.` : null;
}
/** change-it-polish-3 (live 2026-12-10: Kling 422 "min height 720" on a 1472 × 624 take): a Change it card SENDS a copy of a
 *  take under the engine's height floor scaled up to the floor, SAME shape (even width) — the landing fits the result back
 *  to the take's pixels (lib/take-fit). null = no floor / tall enough / unread. Shots (videoCell) still refuse.
 *  ponytail: no maker max-width check (Kling 3840) — a take wider than 5.3:1 at 720 high is not a film shape. */
export function sourceSendUp(manifestId: string, source?: { w: number; h: number } | null): { w: number; h: number; minPx: number } | null {
    const id = getProviderById(manifestId) ? manifestId : BRIDGE_PROVIDER_ALIASES[manifestId] ?? manifestId;
    const minPx = getProviderById(id)?.sourceMinPx;
    if (!minPx || !source || source.h >= minPx) return null;
    return { w: Math.round((source.w * minPx) / source.h / 2) * 2, h: minPx, minPx };
}

export function doorTakesJob(r: RankedModel, job: string): boolean {
    const cap = clipCapabilityForJob(job);
    if (!BRIDGE_ROUTED.has(cap) || isGpuRow(r)) return true;
    const id = getProviderById(r.model.manifestId) ? r.model.manifestId : BRIDGE_PROVIDER_ALIASES[r.model.manifestId] ?? r.model.manifestId;
    const p = getProviderById(id);
    return !p || (p.capabilities as readonly string[]).includes(cap);
}

/** The plain reason a row's run door can't take its job (listVideoEngines + the panel's "Can't make this shot" say it).
 *  FIX R1 (KC13-6): plain words, the director's own tool names — "has no First frame mode in StoryTown yet" (never "door",
 *  "endpoint wired"). `startFrom` names the tool (an Ingredients shot's job is filed as text-to-video). */
export const doorWhy = (job: string, startFrom?: string) =>
    `has no ${startFrom === 'ingredients' ? 'Ingredients' : startFrom === 'first-frame' || job === 'image-to-video' ? 'First frame' : job.replace(/-/g, ' ')} mode in StoryTown yet`;
/** GUARD Q2 (one truth): a Start from shot's engines whose run door can't take their OWN mode for the tool
 *  (`doorTakesJob` — the run's refusal), by id → the reason. The panel greys them; videoCell / listVideoEngines refuse them. */
export function shotDoorRefusals(seg: Parameters<typeof shotEngines>[1]): Map<string, string> {
    if (!startFromJob(seg)) return new Map();
    return new Map(shotEngines(CAPABILITY_MAP, seg, new Set()).filter((r) => !doorTakesJob(r, r.spec.job)).map((r) => [idOf(r), doorWhy(r.spec.job, seg.startFrom)]));
}

/** The frame shapes a door's model makes ("16:9", "21:9" …): the model's own list, else the door's. [] = any. */
export function doorAspects(manifestId: string, modelId?: string): string[] {
    const p = getProviderById(manifestId);
    const own = p?.models.find((m) => m.id === modelId)?.supportedAspectRatios;
    const list = own?.length ? own : p?.videoControls?.aspectRatios?.length ? p.videoControls.aspectRatios : p?.aspectRatios ?? [];
    return list.filter((a) => /^\d+(\.\d+)?:\d+(\.\d+)?$/.test(a)); // 'auto' / 'adaptive' are not shapes
}
/** S25 size truth: a picture's shape in the words the card uses — the nearest named shape within 4% (3168×1344 → 21:9),
 *  else its exact w:h. */
export function pictureShape(w: number, h: number): string {
    const val = (a: string) => { const [x, y] = a.split(':').map(Number); return x / y; };
    const r = w / h;
    const best = ['21:9', '2.39:1', '16:9', '3:2', '4:3', '1:1', '3:4', '2:3', '9:16'].reduce((b, x) => (Math.abs(Math.log(val(x) / r)) < Math.abs(Math.log(val(b) / r)) ? x : b));
    if (Math.abs(val(best) / r - 1) <= 0.04) return best;
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    const g = gcd(Math.round(w), Math.round(h)) || 1;
    return `${Math.round(w) / g}:${Math.round(h) / g}`;
}
/** Pure (tested): `asked` when the list has it (or is empty / asked is no shape), else the nearest listed shape. */
export function nearestAspect(list: readonly string[], asked: string): string {
    const val = (a: string) => { const [w, h] = a.split(':').map(Number); return w > 0 && h > 0 ? w / h : NaN; };
    const a = val(asked);
    if (!list.length || list.includes(asked) || !Number.isFinite(a)) return asked;
    if (list.some((x) => Math.abs(val(x) - a) < 1e-6)) return list.find((x) => Math.abs(val(x) - a) < 1e-6)!;
    return list.reduce((best, x) => (Math.abs(Math.log(val(x) / a)) < Math.abs(Math.log(val(best) / a)) ? x : best));
}

/** Pure (tested): the listed shapes closest to `asked`, nearest first (shapes-menu: the pay card offers these). */
export function nearestAspects(list: readonly string[], asked: string, n = 3): string[] {
    const val = (a: string) => { const [w, h] = a.split(':').map(Number); return w > 0 && h > 0 ? w / h : NaN; };
    const r = val(asked);
    if (!Number.isFinite(r)) return list.slice(0, n);
    return list.filter((x) => Number.isFinite(val(x))).sort((a, b) => Math.abs(Math.log(val(a) / r)) - Math.abs(Math.log(val(b) / r))).slice(0, n);
}

/** The shape a shot is REALLY sent at — the same snap `videoCell` does below (owner 2026-11-13, honesty #5: the card's
 *  size list is built at THIS shape, so it can never offer a size of another shape). Your GPU and clips that follow
 *  their source take the asked shape; a cloud door makes its nearest listed shape (the card's line says so). */
export function shotSentAspect(row: Pick<RankedModel, 'model'> | undefined, job: string, asked: string): string {
    if (!row || isGpuRow(row as RankedModel)) return asked;
    const cap = clipCapabilityForJob(job);
    if (cap === 'video-to-video' || cap === 'audio-to-video') return asked;
    return nearestAspect(modelDoorAspects(row.model), asked);
}
/** The shapes a menu model's door makes (its registry id through the bridge aliases) — FIX N1: also the model list's
 *  "can't make this shot" shape reason (lib/shot-engine-fit). */
export function modelDoorAspects(model: Pick<ModelCapability, 'manifestId' | 'modelId'>): string[] {
    const m = model.manifestId;
    return doorAspects(getProviderById(m) ? m : BRIDGE_PROVIDER_ALIASES[m] ?? m, model.modelId);
}
/** GUARD Q2 (KC12-1): THE shape a shot's engine list is checked at — the shot's own shape, else the film's (the panel's
 *  `seg.aspect || filmAspect`) + each engine's door shapes. Every door passes this to `shotEngines(…, shape)`. */
export function shotShape(seg: { aspect?: string }, filmAspect: string | null | undefined): { aspect: string; aspectsOf: typeof modelDoorAspects } {
    return { aspect: seg.aspect || filmAspect || '16:9', aspectsOf: modelDoorAspects };
}
/** A size is always in the shot's SHAPE (owner 2026-11-13, honesty #5): pixels of another shape (a size picked before
 *  the shape changed — 1080×1920 on a 2.39:1 shot) count as their tier (1080p) at this shape. Same rule the card's
 *  size list shows (`sizeAtShape` in SegmentSettings.tsx), so the run sends what the card says. */
export function sizeInShape(words: string | undefined, aspect: string): string | undefined {
    const px = String(words ?? '').trim().match(/^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/);
    const [a, b] = aspect.split(':').map(Number);
    if (!px || !(a > 0 && b > 0)) return words;
    const off = Math.abs(Math.log(Number(px[1]) / Number(px[2]) / (a / b))) > 0.08;   // ponytail: 8% = rounding to 32/64 px, never another shape
    return off ? videoSizeSetting(px[0]) ?? words : words;
}

/** FIX P1: why a named engine isn't on a Start from shot's list — by its plain name (THE resolver over every engine,
 *  so a wrong id like "fal-minimax-h3-max-reference" still finds MiniMax H3 Max Reference): "Gen-4 Turbo has no
 *  Ingredients mode — it can't make this shot". */
export function noToolWords(want: string, tool: 'first-frame' | 'ingredients', toolIds: ReadonlySet<string> = new Set()): string {
    const view = (m: ModelCapability) => ({ ...m, door: m.provider ?? '' });
    let hits = resolveEngine(CAPABILITY_MAP, want, view);
    // GUARD Q2 (KC12-5): a made-up id still names its engine by its words — never '"that engine" is not an engine'
    if (hits.length !== 1) { const g = engineFromIdWords(CAPABILITY_MAP, want, view); if (g) hits = [g]; }
    const word = START_FROM_WORDS[tool];
    if (hits.length === 1 && toolIds.has(`${hits[0].manifestId}|${hits[0].modelId}`)) return `${plainModelName(hits[0])} has ${word}, but StoryTown can't run it for this shot right now.`;
    return hits.length === 1 ? `${plainModelName(hits[0])} has no ${word} mode — it can't make this shot (Start from ${word}).`
        : `${/[|]/.test(want) ? 'The engine asked for' : `"${want}"`} is not an engine that makes a ${START_FROM_JOB[tool].label} shot (Start from ${word}).`;
}

/** FIX P1 (KC11-2/3): THE made size of a take for an engine — the take record's real pixels ("1568×672") when that
 *  engine made it (its `Model` line names it), else null. The Resolution list's rows, the box line and the pay card read
 *  this ONE function. ponytail: the take's own size setting isn't recorded — a size picked after the take still shows
 *  the take's pixels on the box line until the next take; record the setting on the take if that misleads. */
export function takeMadeSize(take: Record<string, string> | readonly Record<string, string>[] | null | undefined, engineName: string): string | null {
    // GUARD Q2 (KC12-2): a list = every take of the shot (the shown one first) — the first one THIS engine made says it
    for (const t of Array.isArray(take) ? take : [take]) {
        const px = t?.Resolution?.trim();
        if (px && /^\d+×\d+$/.test(px) && (t?.Model ?? '').split(' · ')[0].trim() === engineName.trim()) return px;
    }
    return null;
}
/** A size setting in the maker's words — the Resolution list's own label (`resolutionLabel`: MiniMax's 720p = "768p"). */
const settingWord = (r: string | undefined, pick?: string) => (r ? resolutionLabel(pick?.split('|')[0], r, pick ? pick.slice(pick.indexOf('|') + 1) : undefined) : '');

/** THE video decider. See the header. */
export async function videoCell(ask: VideoAsk, deps: VideoCellDeps = {}): Promise<VideoCellAnswer> {
    const ctx = deps.ctx ?? await (await import('@/lib/studio-bridge/browser-truth')).browserTruthContextNow();
    // FIX P1 (KC11-7: an Ingredients shot was checked against the Text to Video list — MiniMax H3 Max Reference refused,
    // FLUX 3 Max offered): a shot with a Start from = THE engines usable for it (`shotEngines`, the Model menu's own
    // list); each row's job = its OWN mode for the tool (the job really sent), never the card's kind.
    const tool = ask.startFrom && (ask.job === 'text-to-video' || ask.job === 'image-to-video') ? ask.startFrom : undefined;
    // GUARD Q2 (KC12-1): with the shot's shape — an engine the panel puts under "Can't make this shot" (shape) is never
    // "Ready" here (Wan 3.0 / Grok Imagine 1.5 / Happy Horse 1.1 for a 2.39:1 shot). ONE list: `shotEngines(…, shape)`.
    const shape = tool && ask.aspect ? { aspect: ask.aspect, aspectsOf: modelDoorAspects } : undefined;
    const toolAll = !deps.ranked && tool ? shotEngines(CAPABILITY_MAP, { job: ask.job as Job, startFrom: tool }, ctx, ask.seconds) : [];
    const all = deps.ranked ?? (tool ? splitByShape(toolAll, shape).fits : rankModels(CAPABILITY_MAP, ask.job as Job, ctx, ask.seconds));
    const jobOf = (r: RankedModel): string => (tool ? r.spec.job : ask.job);
    const askWords = tool ? `a ${START_FROM_JOB[tool].label} shot (Start from ${START_FROM_WORDS[tool]})` : jobWords(ask.job);
    const restyle = !ask.ability && clipCapabilityForJob(ask.job) === 'video-to-video';
    const ranked = all.filter((r) => {
        const cell = gridCellByMenuId(idOf(r));
        if (ask.ability) return !!cell?.abilities?.includes(ask.ability) || !!ask.gpuEngines?.includes(idOf(r));
        if (cell?.wireOwner) return false;
        // S3-28 (owner ship bar 2026-11-13): a shot job the run door can't take is never offered — the Bridge's route()
        // picks a door ONLY by its manifest `capabilities` (Seedance 2.0 has no text-to-video endpoint wired; the research
        // row offered it, the run refused "can't do text to video" AFTER Go ahead). Refused here = before the card.
        if (!doorTakesJob(r, jobOf(r))) return false;
        // H-RUN-99: a clip restyle is offered ONLY on a cell that really does video-to-video (canRestyle).
        return !restyle || isGpuRow(r) || canRestyle(r);
    });
    const ready = ranked.filter((r) => r.unlocked && r.model.wired !== false);
    // Owner 2026-11-14 (live: ~40 engines in ONE grey block): a refusal lists the ≤ 8 closest, one per line + "N more".
    const readyLine = (near = '') => (ready.length ? `Ready for ${askWords}${near ? ' (closest first)' : ''}:\n${closestEngines(ready, near, (r) => rankedView(r))}\n` : 'None of your keys can make this kind of shot — add a key in Settings → Keys, or connect your GPU. ');
    const want = String(ask.want ?? '').trim();
    let row: RankedModel | undefined;
    if (want && want.toLowerCase() !== 'best') {
        const hits = matchVideoRows(ranked, want);
        if (hits.length > 1) return { error: `"${want}" is ${hits.length} engines — say which one:\n${closestEngines(hits, want, (r) => rankedView(r))}\nNothing was spent.` };
        row = hits[0];
        // GUARD Q2: a named engine left out for the shot's SHAPE says that reason by its name (the panel's own words)
        const offShape = !row && tool ? splitByShape(matchVideoRows(toolAll, want), shape).off : [];
        if (offShape.length === 1) return { error: `${plainModelName(offShape[0].row.model)} can't make this shot: it ${offShape[0].why}. ${readyLine(want)}Nothing was spent.` };
        if (!row) return { error: `${tool ? noToolWords(want, tool, new Set(all.map(idOf))) : `"${want}" is not an engine that makes ${askWords}.`} ${readyLine(want)}Nothing was spent.` };
    } else {
        row = bestRow(ranked);
        if (!row) return { error: `${readyLine()}Nothing was spent.` };
    }
    // same-model-doors-tools (owner 2026-11-27): an edit tool's engine whose door has no key here → the SAME model on
    // a door that does (VIDEO_SAME_MODEL_DOORS), said on the card. Never another model.
    let doorLine: string | undefined;
    if (ask.ability && (!row.unlocked || !runGate(row.model.manifestId, row.model.modelId, ctx).allowed)) {
        const from = row;
        const other = sameModelCells(idOf(row)).slice(1).map((id) => ranked.find((r) => idOf(r) === id))
            .find((r) => r && r.unlocked && r.model.wired !== false && runGate(r.model.manifestId, r.model.modelId, ctx).allowed);
        if (other) {
            row = other;
            doorLine = `No ${doorOf(from)} key — runs ${sameModelName(idOf(row)) ?? plainModelName(row.model)} on ${doorOf(row)} instead.`;
        }
    }
    if (row.model.wired === false) return { error: `${rowWords(row)} is ${NOT_WIRED_NOTE} — nothing was made. ${readyLine(want)}` };
    if (!row.unlocked) return { error: `${rowWords(row)} can't make ${askWords} here: ${row.truth.reason} ${readyLine(want)}Nothing was spent.` };
    const gate = runGate(row.model.manifestId, row.model.modelId, ctx);
    if (!gate.allowed) return { error: `${rowWords(row)}: ${gate.reason} ${readyLine(want)}` };

    const job = jobOf(row);
    const capability = clipCapabilityForJob(job);
    const local = isGpuRow(row);
    const alias = BRIDGE_PROVIDER_ALIASES[row.model.manifestId];
    const regId = getProviderById(row.model.manifestId) ? row.model.manifestId : alias ?? row.model.manifestId;
    const door = local ? { manifestId: regId, modelId: row.model.modelId, name: row.model.name, viaRefDoor: false }
        : shotRunDoor(regId, row.model.modelId, capability, ask.names ?? []);
    const words = door.viaRefDoor ? `${door.name} · ${doorOf(row)}` : rowWords(row);
    const notes: string[] = doorLine ? [doorLine] : [];
    // S3-17: a source clip smaller than the maker takes is refused BEFORE the card — never a fal 422 after Go ahead.
    const small = sourceRefusal(words, door.manifestId, ask.source);
    if (small) return { error: small };

    // Length: a clip/sound job follows its source; a shot gets the door's own nearest length — said before the run.
    const follows = capability === 'video-to-video' || capability === 'audio-to-video';
    const asked = Number(ask.seconds) > 0 ? Number(ask.seconds) : 5;
    const dfr = local && isDfrModel(door.modelId);
    // DFR: the length is stage-1 frames (8n+1 at 24 fps, ≤257) — 5 s → 121 frames = 5 s.
    const lengths = follows || dfr ? [] : shotLengths(row, job);
    const seconds = dfr ? dfrSeconds(dfrFrames(asked)) : follows ? asked : doorSeconds(door.manifestId, nearestLength(lengths, asked));
    if (Math.abs(seconds - asked) > 0.05) {
        const w = snappedLengthWords(plainModelName(row.model), lengths.length ? lengths : [seconds], asked) || `made at ${seconds} s, not ${+asked.toFixed(2)} s`;
        notes.push(`${w[0].toUpperCase()}${w.slice(1)}.`);
    }
    // Size: the shot's OWN size setting; unset → the engine's own default (makerDefaultSize, the first row of its menu).
    // There is no film resolution (owner 2026-11-25). A door that doesn't make the asked size → its nearest, said before the run.
    const askedRes = ask.resolution ? videoSizeSetting(ask.resolution) : undefined;
    if (ask.resolution && !askedRes) return { error: `"${ask.resolution}" is not a video size — say 480p, 720p, 1080p, 1440p, 4K or pixels like 1280×720. Nothing was spent.` };
    const wantedRes = askedRes || deps.filmResolution || makerDefaultSize(door.manifestId, door.modelId);
    // The MODEL's own sizes (pixel-sizes: its tier's list, else the door's) — a door's list can be another model's
    // (Higgsfield's door says 480p/720p for Cinema Studio; Genjutsu makes 1080p). A clip job whose model has no own
    // size list follows its source: nothing to clamp.
    const offered = follows ? (pixelOffers().find((o) => o.manifestId === door.manifestId && o.modelId === door.modelId)?.settings ?? []) : doorSizes(door.manifestId, door.modelId);
    // LTX-1: your GPU takes any W×H (multiples of 32) — no preset clamp; the made pixels are said below.
    const resolution = local ? wantedRes : doorResolution(offered, wantedRes);
    // S3-20 (owner ship bar 2026-11-13): a shot's shape the door can't make (the film's 2.39:1 → MiniMax H3 Max) is
    // snapped to the nearest shape it lists and said on the card — never sent as-is for a fal 422 after Go ahead.
    const askedAspect = ask.aspect || '16:9';
    // SHIP R-2 (live: Turbo asked 21:9 → a 1344×768 file): a picture-started shot on a door whose picture endpoint takes
    // no shape is made in the start picture's shape — said on the card before the run, never a silent 16:9.
    // S25 size truth (live: Kling v2.6 Pro card said "16:9", the 21:9 first frame made a 2208×936 file): per MODEL, from
    // its real fal schema (grid `i2vShapeFromImage`) — the card names the first frame's shape, never one not sent.
    const fromPicture = !local && !follows && ask.startFrom !== 'ingredients' && (ask.startPicture || job === 'image-to-video' || job === 'first-last-frame')
        && i2vShapeFromImage(door.manifestId, door.modelId);
    const px = fromPicture ? ask.startPictureSize : null;
    const frameShape = px && px.w > 0 && px.h > 0 ? pictureShape(px.w, px.h) : null;
    const aspect = local || follows || fromPicture ? frameShape ?? askedAspect : nearestAspect(doorAspects(door.manifestId, door.modelId), askedAspect);
    if (fromPicture) notes.push(frameShape ? `Shape follows the first frame: ${frameShape} (the shot's picture is ${px!.w}×${px!.h}).`
        : `Shape follows the first frame — ${words} takes no frame shape when a shot starts on a picture, so it will not be ${askedAspect} unless the start picture is.`);
    // shapes-menu (owner 2026-11-25): a video is never trimmed in the browser — the card names the engine's nearest shapes instead.
    else if (aspect !== askedAspect) notes.push(`${aspect} — the closest shape ${words} makes (it doesn't make ${askedAspect}). Its nearest shapes: ${nearestAspects(doorAspects(door.manifestId, door.modelId), askedAspect).join(', ')} — pick one or another engine; a video is not trimmed to ${askedAspect}.`);
    const send: VideoSend = { seconds, ...(resolution ? { resolution } : {}), aspect, ...(ask.fps ? { fps: ask.fps } : {}), ...(fromPicture ? { followsFrame: frameShape } : {}) };
    // UPRES LADDER: the maker's draft rides only on an engine whose manifest declares one — else said, never dropped silently.
    if (ask.draft) {
        if (getProviderById(door.manifestId)?.models.find((m) => m.id === door.modelId)?.draft) send.draft = true;
        else notes.push(`${words} has no draft mode of its own — it will be made at the size shown (its smallest size is its draft).`);
    }
    if (dfr) {
        const temporal = temporalOfFps(ask.fps), spatial: DfrSpatial = ask.spatial === 2 ? 2 : 1;
        if (ask.fps && !(DFR_FPS as readonly number[]).includes(ask.fps)) notes.push(`${words} makes 24, 48 or 96 fps — it will be made at 24 fps, not ${ask.fps}.`);
        send.fps = 24 * 2 ** temporal;
        send.dfr = { frames: dfrFrames(asked), temporal, spatial };
    }

    // previs-5-true-price (owner 2026-11-30, "true pricing = core honesty"): a Previs cable into this shot, read for THIS
    // cell at the shape sent — the SAME answer the runner rides (cell.movement). Lit → the price is the maker's video-input
    // send (movementSend: reference-to-video, the take's seconds billed as input), never the normal mode's.
    const pc = ask.shotId ? await import('../previs-card') : null;
    const mv = pc && ask.shotId ? (deps.movement ?? pc.shotMovement)(ask.shotId, idOf(row), send.aspect) : null;
    const ride = pc ? pc.movementSend(mv?.row) : null;
    const movement = mv && pc ? { ...mv, words: pc.movementEngineWords(mv.row) } : null;
    let usd: number | null = local ? 0 : null;
    let sizeText: string | null = null;
    if (local && !follows) {
        // DFR: the pod's grid (64 px, 128 on the save-memory path; 4K = 3840×2176), not the recipes' 32.
        const sizeAsk = sizeInShape(ask.resolution ?? wantedRes, send.aspect);
        const raw = dfr ? askedVideoPixels(sizeAsk, send.aspect) : null;
        // GPU smoke 2026-11-15 (item 20): no size of the shot's own → LTX's own size for the recipe (the size list's first row).
        const own = !dfr && !ask.resolution ? LTX_RECIPE_SIZE[door.modelId ?? ''] : undefined;
        const px = own ? { ...own } : raw ? dfrSize(raw.width, raw.height, send.dfr!.spatial) : gpuVideoPixels(sizeAsk, send.aspect, door.modelId);
        if (own) {
            send.resolution = videoSizeSetting(`${own.width}×${own.height}`) ?? send.resolution;
            if (sizeInShape(`${own.width}×${own.height}`, send.aspect) !== `${own.width}×${own.height}`) {
                notes.push(`${words} makes LTX's own size ${own.width}×${own.height}, not your ${send.aspect} shape — pick "fit to project ${send.aspect}" under Resolution for that.`);
            }
        }
        if (px) {
            send.width = px.width; send.height = px.height;
            sizeText = `${px.width}×${px.height}`;
            const askedPx = String(ask.resolution ?? '').replace(/\s+/g, '').replace(/[x*:]/i, '×');
            if (/^\d+×\d+$/.test(askedPx) && askedPx !== sizeText) notes.push(`${words} makes sizes in steps of ${dfr ? (send.dfr!.spatial === 2 ? 128 : 64) : 32 * (GPU_SIZE_SCALE[door.modelId ?? ''] ?? 1)} px — it will be made at ${sizeText}, not ${askedPx}.`);
        }
    }
    if (!local) {
        const quote = deps.quote ?? (await import('@/lib/assistant-director/ad-job-quote')).quoteVideoJob;
        const q = await quote({ manifestId: door.manifestId, ...(door.modelId ? { modelId: door.modelId } : {}), seconds, ...(resolution ? { resolution } : {}), aspect: send.aspect, ...(send.draft ? { draft: true } : {}),
            capability: ride ? ride.capability : capability, ...(ride ? { sourceSeconds: ride.sourceSeconds } : {}),
            ...(follows && ask.source ? { sourceWidth: ask.source.w, sourceHeight: ask.source.h } : {}) }).catch(() => null);
        // A riding movement the price door did NOT price (no video-input price published / known) → refused, loud. Never
        // the normal mode's price shown as if it were the real one, never a silent run.
        if (ride && !q?.videoInputSeconds) return { error: `${words} · ${movement!.words}: the price for movement-video mode is unknown — not run. Unplug the Previs cable or pick another engine to make this shot without it. Nothing was spent.` };
        usd = q?.usd ?? null;
        // S25: a shape-from-picture model's pixels follow the picture — the quote's W×H would be a guess at another shape.
        sizeText = fromPicture ? null : q?.sizeText ?? null;
    }
    // FIX P1 (KC11-3): not in the pixel table → the shot's own take on this engine says the real pixels (same function
    // as the Resolution list). Callers pass `take` only at the shot's own size (never with a size asked this turn).
    sizeText ??= ask.take ? takeMadeSize(ask.take, plainModelName(row.model)) : null;
    // Said in real pixels (owner rule: never only "720p"): the door's nearest size, or pixels asked that it doesn't make.
    // FIX P1 (KC11-3): a size word where a size goes ("made at 768p"), never the shape ("made at 21:9")
    const real = sizeText ?? `${settingWord(resolution, idOf(row))} · exact size shown after the first take`;
    if (ask.startFrom === 'ingredients') notes.push(`Shape: ${send.aspect}${sizeText ? ` · ${sizeText}` : ''} sent (the shot's own — Ingredients has no first frame).`);
    if (wantedRes && resolution !== wantedRes) notes.push(`${words} doesn't make ${wantedRes} — it will be made at ${real}.`);
    else if (!local && ask.resolution && /\d\s*[x×*:]\s*\d/.test(ask.resolution) && sizeText && ask.resolution.replace(/\s+/g, '').replace(/[x*:]/i, '×') !== sizeText) {
        notes.push(`${words} doesn't make ${ask.resolution.trim()} — the nearest it makes is ${sizeText}.`);
    }
    const priceNote = usd == null ? getProviderById(door.manifestId)?.models.find((m) => m.id === door.modelId)?.priceNote : undefined;
    return {
        pick: idOf(row), bridgeId: alias ?? row.model.manifestId, modelId: row.model.modelId,
        run: { manifestId: door.manifestId, ...(door.modelId ? { modelId: door.modelId } : {}) },
        words, named: !!want && want.toLowerCase() !== 'best', local, send, usd, ...(priceNote ? { priceNote } : {}), sizeText, notes,
        ...(movement ? { movement } : {}),
    };
}

/** SHIP R-2 (2026-11-13): the card's size words — the real W×H, else the SHAPE it will send + "exact size shown after
 *  the first take". Never no shape at all (live: a Turbo text-to-video card said none; a 16:9 file landed in a 2.39:1 film).
 *  The ONE spelling for videoCellLine and the AD's pay card (ad-budget). */
export function cellSizeWords(c: Pick<VideoCell, 'sizeText' | 'send'> & { pick?: string }): string {
    // FIX P1 (KC11-3): the size word leads ("768p at 21:9 · …") — the shape alone is never said where a size goes
    return c.sizeText ?? `${c.send.resolution ? `${settingWord(c.send.resolution, c.pick)} at ` : ''}${c.send.aspect} · exact size shown after the first take`;
}

/** "Kling 4.0 Flash · fal.ai · 5 s · 1280×720 · $0.42" — the ONE line the AD card and the shot card show (H-RUN-95: payCardLine). */
/** "Seedance 2.5 · fal.ai · movement: Previs 1A take 2" — the engine words with the riding movement named (previs-5). */
export const cellEngineWords = (c: Pick<VideoCell, 'words' | 'movement'>): string => (c.movement?.words ? `${c.words} · ${c.movement.words}` : c.words);

export function videoCellLine(c: VideoCell): string {
    return payCardLine({ engine: cellEngineWords(c), seconds: c.send.seconds, sizeText: cellSizeWords(c),
        usd: c.local ? null : c.usd, priceNote: c.local ? 'your GPU time' : c.priceNote, notes: c.notes });
}

/** After a run: the answer's provider must be the cell's door. Returns the loud words when another provider
 *  answered (a swap), else ''. `ran` = the Bridge provider id the server reports. */
export function ranAnotherCell(c: Pick<VideoCell, 'bridgeId' | 'run' | 'words' | 'pick'>, ran: string | undefined): string {
    if (!ran) return '';
    // The same door under its catalog spelling (fal-ltx <-> ltx-video) is the same cell.
    const same = [c.bridgeId, c.run.manifestId, c.pick.split('|')[0]];
    const spellings = [ran, BRIDGE_PROVIDER_ALIASES[ran], ...Object.entries(BRIDGE_PROVIDER_ALIASES).filter(([, v]) => v === ran).map(([k]) => k)];
    if (spellings.some((s) => s && same.includes(s))) return '';
    return `This clip came back from "${ran}", not ${c.words} as shown before the run. It was kept and labelled with what really ran — check Settings → Usage.`;
}

/** The ONE progress line of a long video run — the shot card and the AD say the same words:
 *  "Kling 4.0 Flash · fal.ai · 2m 05s · still making". */
export function progressLine(engine: string, startedAt: number, now = Date.now()): string {
    const s = Math.max(0, Math.round((now - startedAt) / 1000));
    const t = s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
    return `${engine} · ${t} · still making`;
}
