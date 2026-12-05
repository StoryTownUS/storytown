/* ═══════════════════════════════════════════════════════════════
   VIDEO REFS (owner 2026-11-09) — "does this engine take the character's picture?"

   ONE answer, read from the manifests (ModelSpec.referenceImages / referenceDoor) and the GRID —
   never a hand list. The shot card's box under the prompt shows `line` BEFORE spending; the
   runner sends at most `max` pictures; routeVideo asks the SAME function for the door it really
   uses (so a door switch can never drop pictures silently).
   ═══════════════════════════════════════════════════════════════ */
import type { Capability, ModelSpec, ReferenceImageSpec } from './types';
import { getProviderById } from './registry';
import { gridCellByMenuId } from './grid';

export interface ReferencePlan {
    /** true = pictures go along. */
    takes: boolean;
    /** How many pictures this request can carry (0 when !takes; Infinity = the maker publishes no cap). */
    max: number;
    /** The maker's real field (when takes). */
    field?: string;
    /** Set when the pictures go through ANOTHER door of the same model (GRID cell). `capability` = the door's own job
     *  name for a references-only run when it differs (MiniMax H3 Max Reference calls it image-to-video, no frame). */
    via?: { manifestId: string; modelId: string; name: string; capability?: Capability };
    /** Plain words for the box under the prompt. */
    line: string;
}

function modelOf(manifestId: string, modelId?: string): ModelSpec | undefined {
    const p = getProviderById(manifestId);
    return p?.models.find(m => m.id === modelId) ?? (modelId ? undefined : p?.models[0]);
}

/** "Sal", "Sal and Mo", "Sal, Mo and Ann". */
export function namesWords(names: readonly string[]): string {
    if (names.length <= 1) return names[0] ?? 'the Story Bible entry';
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The shot card's 'keyframed' spelling → the bridge capability. */
function capOf(capability: string): Capability {
    return (capability === 'keyframed' ? 'keyframed-start-end' : capability) as Capability;
}

function room(spec: ReferenceImageSpec, capability: Capability): number {
    if (spec.max === undefined) return Infinity;
    const frames = !spec.framesCount ? 0 : capability === 'keyframed-start-end' ? 2 : capability === 'image-to-video' ? 1 : 0;
    return Math.max(0, spec.max - frames);
}

/**
 * Will reference pictures go along on this engine for this kind of shot?
 * `names` = the Story Bible entries the words name (for the plain line); `count` = pictures we have.
 */
export function videoReferencePlan(manifestId: string | undefined, modelId: string | undefined, capability: string, names: readonly string[], count = 0): ReferencePlan {
    const who = namesWords(names);
    const words = (why: string): ReferencePlan => ({ takes: false, max: 0, line: `${why} — ${who} ${names.length > 1 ? 'go' : 'goes'} in as words.` });
    if (!manifestId) return words('No engine is picked yet');
    const cap = capOf(capability);
    const model = modelOf(manifestId, modelId);
    const name = model?.name ?? 'This engine';
    const direct = model?.referenceImages;
    // Owner 2026-11-09: "if the model supports it, assume it does and test it" — a WIRED door sends the
    // pictures whether or not it's proven yet; an unproven one only gets a quiet note in the box.
    const fits = (spec: ReferenceImageSpec, engine: string, door: { manifestId: string; modelId?: string }, via?: ReferencePlan['via']): ReferencePlan => {
        const max = room(spec, cap);
        if (max === 0) return words(`${engine} has no room for reference pictures next to the shot's frames`);
        const over = count > max ? ` Only the first ${max} fit — the rest go in as words.` : '';
        const through = via ? ` (through ${via.name})` : '';
        const untested = door.modelId && gridCellByMenuId(`${door.manifestId}|${door.modelId}`)?.proven === false ? ' Not yet test-run on StoryTown.' : '';
        return { takes: true, max, field: spec.field, via, line: `${who}'s picture${count > 1 ? 's go' : ' goes'} along as reference${through}, and in words.${over}${untested}` };
    };
    // VIDEO-J2 (owner 2026-11-17, "two tools in one card"): a shot that opens on a first frame NEVER carries reference
    // pictures, on any engine — references are the Ingredients tool (no first frame). Only an engine whose "first
    // frame" is itself a reference (firstFrameIsReference) names its references-only mode image-to-video.
    const framed = cap === 'image-to-video' || cap === 'keyframed-start-end' || capability === 'first-last-frame';
    if (framed && !model?.firstFrameIsReference && (direct || model?.referenceDoor)) return words(`${name} takes a first frame or references, not both`);
    if (direct?.jobs.includes(cap)) return fits(direct, name, { manifestId, modelId: model?.id });
    if (model?.referenceDoor) {
        const cell = gridCellByMenuId(model.referenceDoor);
        const refModel = cell ? modelOf(cell.door.manifestId, cell.doorModelId) : undefined;
        const spec = refModel?.referenceImages;
        // a words → video shot's references go to a references-only door under that door's own job name
        const doorCap: Capability | undefined = spec?.jobs.includes(cap) ? cap
            : cap === 'text-to-video' && refModel?.firstFrameIsReference && spec?.jobs.includes('image-to-video') ? 'image-to-video' : undefined;
        if (cell && refModel && spec && doorCap) {
            if (!cell.wired) return words(`${name} takes reference pictures only through ${refModel.name}, which isn't connected on StoryTown yet`);
            const via = { manifestId: cell.door.manifestId, modelId: cell.doorModelId, name: refModel.name, ...(doorCap !== cap ? { capability: doorCap } : {}) };
            return fits(spec, name, via, via);
        }
    }
    if (direct) return words(`${name} can't take reference pictures on this kind of shot`);
    return words(`${name} can't take reference pictures`);
}

/* ═══ VIDEO-J2 (owner 2026-11-17): "Start from" = TWO LOCKED TOOLS — First frame | Ingredients ═══
   THE mode facts, one row per video engine in the menu: the endpoint each tool posts to, or null = that engine can't
   do it. First frame = the shot's storyboard picture OPENS the video (image_url / start_image_url / its maker's own
   first-frame field), nothing else as a picture. Ingredients = the Story Bible pictures as references, NO first frame.
   fal ids checked on fal's queue OpenAPI 2026-11-17 (https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=<id>);
   the rest from the manifest's own request builder. A row with no verified mode stays null — never guessed. */
export interface StartModes { firstFrame: string | null; ingredients: string | null }
const FF = (firstFrame: string, ingredients: string | null = null): StartModes => ({ firstFrame, ingredients });
const ING = (ingredients: string): StartModes => ({ firstFrame: null, ingredients });
const NONE: StartModes = { firstFrame: null, ingredients: null };
export const START_MODES: Readonly<Record<string, StartModes>> = {
    'fal-flux3|flux-3': FF('blackforestlabs/flux-3/image-to-video'),
    'fal-flux-3-max|flux-3-max': FF('blackforestlabs/flux-3-max/image-to-video'),
    'fal-ltx|ltx-2-5-fast': FF('lightricks/ltx-2.5/image-to-video/fast'),
    'fal-ltx|ltx-2-5-pro': FF('lightricks/ltx-2.5/image-to-video/pro'),
    'fal-ltx-a2v|ltx-2.3-quality-a2v': FF('fal-ai/ltx-2.3-quality/audio-to-video'),
    'fal-ltx-fast-a2v|ltx-2-5-fast-a2v': FF('lightricks/ltx-2.5/audio-to-video/fast'),
    'fal-ltx-pro-a2v|ltx-2-5-pro-a2v': FF('lightricks/ltx-2.5/audio-to-video/pro'),
    'fal-seedance|seedance-2.0': FF('bytedance/seedance-2.0/image-to-video'),
    // its reference-to-video reads providerOptions.refImageUrls (clip restyle), not the Bible pictures → no Ingredients yet
    'fal-seedance-2.5|seedance-2.5': FF('bytedance/seedance-2.5/image-to-video'),
    // its picture is image_urls[0] on reference-to-video (no first-frame field) and it declares no Bible references
    'fal-seedance-a2v|seedance-2.5-a2v': NONE,
    'fal-wan3|wan-3.0': FF('alibaba/wan-3.0/image-to-video', 'alibaba/wan-3.0/reference-to-video'),
    'fal-kling|kling-v2.6': FF('fal-ai/kling-video/v2.6/pro/image-to-video'),
    // elements ride only on image-to-video next to start_image_url (required) — no references-only endpoint
    'fal-kling-v3|kling-v3.0-pro': FF('fal-ai/kling-video/v3/pro/image-to-video'),
    'fal-kling-v4|kling-v4': FF('kling/v4/image-to-video', 'kling/v4/reference-to-video'),
    'fal-kling-v4-flash|kling-v4-flash': FF('kling/v4/flash/image-to-video', 'kling/v4/flash/reference-to-video'),
    'fal-minimax-h3|minimax-h3': FF('minimax/h3/image-to-video', 'minimax/h3/reference-to-video'),
    // Ingredients through its Reference door (referenceDoor); that endpoint's optional image_url is never sent
    'fal-minimax-h3-max|minimax-h3-max': FF('minimax/h3-max/image-to-video', 'minimax/h3-max/reference-to-video'),
    'fal-minimax-h3-max-turbo|minimax-h3-max-turbo': FF('minimax/h3-max-turbo/image-to-video'),
    'fal-minimax-h3-max-ref|minimax-h3-max': ING('minimax/h3-max/reference-to-video'),
    'fal-minimax-h3-max-camera|minimax-h3-max': FF('minimax/h3-max/camera-controls'),
    'fal-grok-video|grok-imagine-1.5': FF('xai/grok-imagine-video/v1.5/image-to-video', 'xai/grok-imagine-video/v1.5/reference-to-video'),
    'fal-happyhorse|happy-horse-1.1': FF('alibaba/happy-horse/v1.1/image-to-video', 'alibaba/happy-horse/v1.1/reference-to-video'),
    // i2v image_url = the first frame; no reference-pictures endpoint (fal openapi 2026-11-29)
    'fal-marey|marey-realism-v1.5': FF('moonvalley/marey/i2v'),
    'fal-veo31|veo-3.1': FF('fal-ai/veo3.1/image-to-video', 'fal-ai/veo3.1/reference-to-video'),
    // ── not fal: the manifest's own request builder ──
    'google-omni|gemini-omni-1.2-flash': FF('google:v1beta/interactions', 'google:v1beta/interactions'),
    'higgsfield|higgsfield/cinema-studio/4.0': ING('higgsfield:higgsfield/cinema-studio/4.0'), // its "first frame" is image_urls[0], a reference
    'ltx-direct|ltx-2-5-fast': FF('ltx:v2/image-to-video'),
    'ltx-direct|ltx-2-5-pro': FF('ltx:v2/image-to-video'),
    'runway|gen4.5': FF('runway:v1/image_to_video'),
    'runway|gen4_turbo': FF('runway:v1/image_to_video'),
    'wan-replicate|wan-2.1': FF('replicate:wan-video/wan-2.1'),
    'kling|kling-v2-6': FF('kling:v1/videos/image2video'),
    'luma-ray-video|ray-3.2': FF('luma:v1/generations'),
    'openrouter-video|bytedance/seedance-2.0': FF('openrouter:v1/videos'),
    'openrouter-video|bytedance/seedance-2.0-fast': FF('openrouter:v1/videos'),
    'openrouter-video|black-forest-labs/flux-3-video': FF('openrouter:v1/videos'),
    'openrouter-video|minimax/hailuo-3': FF('openrouter:v1/videos'),
    'openrouter-video|minimax/hailuo-3-max': FF('openrouter:v1/videos'),
    'openrouter-video|x-ai/grok-imagine-video-1.5': FF('openrouter:v1/videos'),
    'comfyui|ltx-2.5-text-image-to-video-v2': FF('comfyui:ltx-2.5-text-image-to-video-v2'),
    'comfyui|ltx-2.5-text-image-to-video-v2-draft': FF('comfyui:ltx-2.5-text-image-to-video-v2-draft'),
    'comfyui|ltx-2.5-i2v-single-stage-distilled': FF('comfyui:ltx-2.5-i2v-single-stage-distilled'),
    'comfyui|ltx-2.5-two-stage-hires-v1': FF('comfyui:ltx-2.5-two-stage-hires-v1'),
    'comfyui|ltx-2.5-dfr': FF('dfr:gate/dfr'),
    'comfyui|ltx-motion-track-v2': FF('comfyui:ltx-motion-track-v2'),
    'comfyui|ltx-ingredients': ING('comfyui:ltx-ingredients'), // reference_image ×3 on text-to-video
    // a lip-sync tool (lipsync-router fills driving_audio) — not a Storyboard-shot start
    'comfyui|ltx-2.5-lipsync-v1': NONE,
};

/** THE mode facts for an engine (`gpu:<machine>|` prefix ok). An engine not on the table (a GPU recipe read at run
 *  time, a test's stand-in) = what its own capability fields say: First frame when a mode takes a real first frame,
 *  Ingredients when reference pictures go with no frame — the engine's own id as the endpoint. */
export function startModesOf(manifestId: string | undefined, modelId: string | undefined, jobs?: ReadonlyArray<{ job: string; inputs: readonly string[] }>,
    refTakes?: (job: string) => boolean): StartModes {
    if (!manifestId) return NONE;
    const id = `${manifestId}|${modelId ?? ''}`.replace(/^gpu:[^|]*\|/, '');
    if (START_MODES[id]) return START_MODES[id];
    return jobs ? deriveStartModes(manifestId, modelId, jobs, refTakes) : NONE;
}

/** The mode facts an engine's own capability fields state (the lock checks every table row against it). */
export function deriveStartModes(manifestId: string, modelId: string | undefined, jobs: ReadonlyArray<{ job: string; inputs: readonly string[] }>,
    refTakes?: (job: string) => boolean): StartModes {
    const id = `${manifestId}|${modelId ?? ''}`;
    const refOnly = firstFrameIsReference(manifestId, modelId);
    const ff = !refOnly && jobs.some((j) => (j.job === 'image-to-video' || j.job === 'audio-to-video') && j.inputs.some((i) => /^image\??$/.test(i)));
    const takes = refTakes ?? ((j: string) => videoReferencePlan(manifestId, modelId, j, [], 1).takes);
    const ing = jobs.some((j) => (j.job === 'text-to-video' || j.job === 'audio-to-video' || (refOnly && j.job === 'image-to-video')) && takes(j.job));
    return { firstFrame: ff ? id : null, ingredients: ing ? id : null };
}

/** AD-FIX I1 (KR5-1): true = this engine has no real first-frame mode (its "first frame" is a reference picture). */
export function firstFrameIsReference(manifestId: string | undefined, modelId: string | undefined): boolean {
    return !!(manifestId && modelOf(manifestId, modelId)?.firstFrameIsReference);
}

/** THE "which door will really run this shot" answer (2026-11-09). The picked engine, or — when the
 *  shot names Story Bible entries and the picked model takes their pictures only through ANOTHER door
 *  (`plan.via`, e.g. MiniMax H3 Max → its Reference door) — that door. The runner (length sent), the
 *  AD's spend gate and the engine list's shot price all ask this, so the length and price stated
 *  before spending are the ones the door that runs will make and bill. */
export function shotRunDoor(manifestId: string, modelId: string | undefined, capability: string, names: readonly string[]): { manifestId: string; modelId?: string; name: string; viaRefDoor: boolean } {
    const plan = names.length ? videoReferencePlan(manifestId, modelId, capability, names) : undefined;
    if (plan?.takes && plan.via) return { manifestId: plan.via.manifestId, modelId: plan.via.modelId, name: plan.via.name, viaRefDoor: true };
    return { manifestId, modelId, name: modelOf(manifestId, modelId)?.name ?? getProviderById(manifestId)?.name ?? manifestId, viaRefDoor: false };
}

/** A door's own selectable lengths (its manifest videoControls), smallest first; [] = not declared. */
export function doorDurations(manifestId: string): number[] {
    const ds = getProviderById(manifestId)?.videoControls?.durationsSec ?? [];
    return ds.filter((d): d is number => typeof d === 'number').sort((a, b) => a - b);
}

/** The length a door really makes when `wanted` s is asked — the first of its lengths ≥ wanted, else
 *  its longest (the SAME rule as clip-ai `fitDuration`). No declared lengths → `wanted` unchanged. */
export function doorSeconds(manifestId: string, wanted: number): number {
    const ds = doorDurations(manifestId);
    if (!ds.length) return wanted;
    return ds.find(d => d >= wanted - 0.05) ?? ds[ds.length - 1];
}

/* LENGTH LOCK (owner 2026-11-13: "you don't allow the length that the model doesn't allow — it's locked by the
   application itself, at the short end and at the long end"). ONE list of the lengths a shot can be: the door's own
   lengths (what the run sends — doorSeconds), kept inside the model's own lengths. The card's Duration picker, the
   Make box LENGTH chip, the engine pick (store rule) and the AD all read it; a shot is SET to one of them at once. */

/** THE lengths (s, smallest first) a shot can be on this door + model spec. Door list ∩ the model's exact list (or
 *  inside its min..max); no door list → the model's own; [] = nothing stated (no lock — the model picks). */
export function allowedLengths(manifestId: string, spec?: { durationsSec?: readonly number[] | null; minSec?: number | null; maxSec?: number | null } | null): number[] {
    const exact = (spec?.durationsSec ?? []).filter((d) => Number.isFinite(d)).sort((a, b) => a - b);
    const lo = Math.max(1, Math.ceil(spec?.minSec ?? 1)), hi = Math.floor(spec?.maxSec ?? spec?.minSec ?? 0);
    const own = exact.length ? exact : spec?.minSec != null || spec?.maxSec != null ? Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i) : [];
    const door = doorDurations(manifestId);
    if (!door.length) return own;
    if (!own.length) return door;
    const inside = exact.length ? door.filter((d) => exact.some((e) => Math.abs(e - d) < 0.05))
        : door.filter((d) => d >= own[0] - 0.05 && d <= own[own.length - 1] + 0.05);
    return inside.length ? inside : door;
}

/** The allowed length nearest `asked` (a tie → the longer, like the door's own round-up). No list → `asked`. */
export function nearestLength(lengths: readonly number[], asked: number): number {
    if (!lengths.length) return asked;
    return lengths.reduce((best, d) => (Math.abs(d - asked) < Math.abs(best - asked) - 1e-9 || (Math.abs(Math.abs(d - asked) - Math.abs(best - asked)) < 1e-9 && d > best) ? d : best));
}

/** "6 to 10 s" (every whole second) / "only 5 s" / "6, 8 or 10 s". */
export function lengthRangeWords(lengths: readonly number[]): string {
    if (!lengths.length) return 'any length';
    if (lengths.length === 1) return `only ${lengths[0]} s`;
    const steady = lengths.every((d, i) => i === 0 || d - lengths[i - 1] === 1);
    return steady ? `${lengths[0]} to ${lengths[lengths.length - 1]} s` : `${lengths.slice(0, -1).join(', ')} or ${lengths[lengths.length - 1]} s`;
}

/** The AD's words when it was asked for a length the engine can't make: '' when it makes it.
 *  "made at 6 s — the shortest LTX 2.5 Fast makes". */
export function snappedLengthWords(engine: string, lengths: readonly number[], asked: number): string {
    const made = nearestLength(lengths, asked);
    if (Math.abs(made - asked) < 0.05) return '';
    const which = made === lengths[0] ? 'the shortest' : made === lengths[lengths.length - 1] ? 'the longest' : 'the nearest length';
    return `made at ${made} s, not ${+asked.toFixed(2)} s — ${which} ${engine} makes (${lengthRangeWords(lengths)})`;
}
