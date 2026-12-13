/* ═══════════════════════════════════════════════════════════════
   Story Town — Performance Transfer: the cell → route() adapter (VIDEO-GRID, owner 2026-11-11:
   "video and sound go through the grid").

   Actor performs → AI re-renders as a character (Recast / Replace Character / the AD's perfTransfer / the old
   panel's perf button). EVERY run goes through ONE path:
     1. the client decides the cell with THE video decider (videoCell, job 'video-to-video', ability
        'performance-transfer') and shows its card line;
     2. /api/route-perf-transfer sends that cell id + its exact send (seconds, size);
     3. HERE the server re-decides with ITS key bag (truthFromKeyBag → videoCell: grid truth + runGate). A missing
        cell, an unknown cell, a cell the keys can't run, or a send different from the card's = a loud refusal,
        nothing spent;
     4. route() runs ONLY that cell's door (preferredProvider) and model (providerOptions.model). The wire lives in
        the door's manifest (luma-ray, runway Act-Two, kling Motion Control, fal-ltx LTX-2 19B, higgsfield Genjutsu,
        fal-minimax-h3-max-recast, wan-replicate Animate Replace, fal-live-portrait, akool). No maker URL here.
     5. an answer from another door is refused; the clip is downloaded to a data: URI (maker URLs expire: Luma ~1 h,
        Higgsfield 7 days) so the caller keeps it with putMediaToBin + MediaKey.
   ═══════════════════════════════════════════════════════════════ */

import { KeyBag, resolveKey } from './key-bag';
import type { VideoGenerationRequest } from '@/lib/studio-bridge/types';
import { PERF_TRANSFER_PROVIDER_ROWS, type PerfTransferCapability } from './perf-transfer-pick';
import { guardedFetch } from '@/lib/net-guard'; // SSRF: URL fetches never reach a private address on Vercel
import { sameModelCells, sameModelName } from '@/lib/studio-bridge/same-model-doors';
import { getProviderById } from '@/lib/studio-bridge/registry';

export type { PerfTransferCapability } from './perf-transfer-pick';

// ─── Normalized control model (ONE tool, many engines) — each door's manifest maps it to its own wire ───

/** Preservation preset — Luma's 9 strength bands (others map onto these). */
export type VideoEditStrength =
    | 'adhere_1' | 'adhere_2' | 'adhere_3'
    | 'flex_1' | 'flex_2' | 'flex_3'
    | 'reimagine_1' | 'reimagine_2' | 'reimagine_3';

/** Per-signal conditioning (Luma controls; LTX-2 19B pose/depth/edge map here). Manual mode. */
export interface VideoEditControls {
    pose?: { enabled: boolean; strength?: 'precise' | 'coarse' };
    depth?: { enabled: boolean; blur?: number };          // 0–1
    normals?: { enabled: boolean; augmentation?: number }; // 0–1 (Luma)
    trajectory?: { enabled: boolean; sparsity?: number };  // 0–1 (Luma); Kling / LTX: locked camera
    edge?: { enabled: boolean };                           // LTX edge (canny)
    face?: { enabled: boolean };                           // identity lock — keep the performance
}

/** A guide image pinned at a source-frame position (the shared keyframe model). */
export interface VideoKeyframe {
    frameIndex: number;
    imageUrl?: string;
    imageData?: string;
    mediaType?: string;
}

export interface PerfTransferRequest {
    /** THE grid cell the card showed ("manifestId|modelId"). Required — no cell, no run. */
    cell?: string;
    drivingVideoUrl: string;
    characterImageUrl?: string;
    /** Extra references (Genjutsu takes 1–8 in total, Recast 1–4): characterImageUrl is the first. */
    referenceImageUrls?: string[];
    prompt?: string;
    /** Seconds — the card's send (the source clip's real length). */
    duration?: number;
    /** Size — the card's send. */
    resolution?: string;
    gestureControl?: boolean;
    sourceData?: string;
    sourceMediaType?: string;
    preservationMode?: 'auto' | 'strength' | 'controls';
    strength?: VideoEditStrength;
    controls?: VideoEditControls;
    keyframes?: VideoKeyframe[];
    hdr?: boolean;
    exr?: boolean;
    /** CHANGE-CARDS-SETTINGS: the picked engine's own card settings → providerOptions.cardSettings (manifest applies last). */
    cardSettings?: Record<string, unknown>;
}

export interface PerfTransferResult {
    /** The engine's words ("Runway Act-Two · Runway") — what the card said. */
    provider: string;
    /** The Bridge door that answered (route()'s result.provider) — the client's ranAnotherCell reads it. */
    providerId: string;
    /** The grid cell that ran + its model — what the ledger records. */
    cell: string;
    model: string;
    videoUrl: string;
    durationSec: number;
    resolution: string;
    /** USD of this run (the door's own price of THIS send), or null when the maker publishes no money price. */
    cost: number | null;
    priceNote?: string;
    /** Genjutsu with no size asked → its highest tier, said in the result line. */
    resolutionNote?: string;
    /** The SAME model ran on another door than the card's ("Replicate is out of credits — ran … on fal.ai instead."). */
    doorLine?: string;
}

const GENJUTSU = 'higgsfield|higgsfield/genjutsu/motion-transfer/v1.0';
const NO_SWAP = "StoryTown won't swap in a different performance model.";

const makerOf = (manifestId: string) => getProviderById(manifestId)?.organization ?? manifestId;

/** WHY a door can't run this job for a reason of the VENDOR's (nothing was made): credits / key / access (credit-switch's
 *  `deadReason`, + the video makers' own words) or down (never reached / 5xx). undefined = anything else — no switch.
 *  A timeout is NOT down: the job may be running and billed. */
export async function vendorWhy(e: unknown): Promise<'credits' | 'key' | 'access' | 'down' | undefined> {
    const msg = e instanceof Error ? e.message : String(e);
    const cat = (e as { category?: string } | null)?.category;
    if (cat === 'content_filtered' || (e as { kind?: string } | null)?.kind === 'content-blocked') return undefined;
    // Replicate's "billing issue" (402), fal's "Exhausted balance" (403) — before deadReason reads a 403 as a bad key.
    if (/billing|payment required|exhausted balance|HTTP 402|\(402\)/i.test(msg)) return 'credits';
    const { deadReason } = await import('@/lib/studio-bridge/credit-switch');
    const dead = deadReason(e);
    if (dead) return dead;
    if (/token is invalid|HTTP 40[13]\b/i.test(msg)) return 'key';
    if (cat === 'network' || /HTTP 5\d\d\b|\(5\d\d\)|service unavailable|bad gateway/i.test(msg)) return 'down';
    return undefined;
}

/** "Replicate is out of credits" — the first half of the door line. */
export function vendorLine(why: 'credits' | 'key' | 'access' | 'down', maker: string, name: string): string {
    return why === 'credits' ? `${maker} is out of credits` : why === 'key' ? `${maker} says this key isn't valid`
        : why === 'access' ? `Your ${maker} account can't use ${name}` : `${maker} is down right now`;
}

/** THE one run. See the header. */
export async function runPerfTransferCell(req: PerfTransferRequest, keyBag: KeyBag): Promise<PerfTransferResult> {
    const want = String(req.cell ?? '').trim();
    if (!want) throw new Error(`No engine was named for this performance transfer — the card's engine must ride the run. Nothing was spent. ${NO_SWAP}`);

    // Genjutsu has fixed tiers and no "match the source" mode: no size asked → its highest (1080p), said aloud.
    const resolutionNote = !req.resolution && want === GENJUTSU ? 'resolution 1080p (highest tier — Genjutsu offers 480p/720p/1080p only)' : undefined;
    const resolution = req.resolution || (want === GENJUTSU ? '1080p' : '720p');
    const seconds = Number(req.duration) > 0 ? Number(req.duration) : 5;

    // Re-decide with THIS request's key bag: the same decider the card used (grid truth + runGate).
    const [{ videoCell }, { truthFromKeyBag }] = await Promise.all([
        import('@/components/vpb/ltx/video-cell'),
        import('@/lib/studio-bridge/sound-cell'),
    ]);
    const first = await videoCell({ job: 'video-to-video', ability: 'performance-transfer', want, seconds, resolution }, { ctx: truthFromKeyBag(keyBag), filmResolution: resolution });
    if ('error' in first) throw new Error(first.error);
    let cell = first;
    // A door with no key here → the same model's other door (videoCell said it on the card) — the same cell row, never another model.
    if (cell.pick !== want && !sameModelCells(want).includes(cell.pick)) throw new Error(`The card showed "${want}", but that is not a performance engine cell (it matched ${cell.words}). Nothing was spent. ${NO_SWAP}`);
    if (cell.send.resolution && cell.send.resolution !== resolution) {
        throw new Error(`${cell.words} makes ${cell.send.resolution}, not the ${resolution} this run asked for — ask again so the card shows the real size. Nothing was spent.`);
    }

    // ── Media the door can read ──
    const refs = [req.characterImageUrl, ...(req.referenceImageUrls ?? [])].filter((r): r is string => typeof r === 'string' && r.trim().length > 0);
    if ([req.drivingVideoUrl, ...refs].some((u) => u?.startsWith('blob:'))) {
        throw new Error(`${cell.words} cannot read a blob: address (it lives only in your browser). Send the clip / picture as a hosted URL or a data: URI. Nothing was spent.`);
    }
    // CHANGE-CARDS-SETTINGS: the card's settings media hosted once here (loud on failure); its own picture list (e.g.
    // Genjutsu image_urls, Recast reference_image_urls) is checked by the manifest against the maker's limits.
    const cardSettings = req.cardSettings ? await (await import('./prepare-frames')).hostCardSettingMedia(req.cardSettings) : undefined;
    if (want === GENJUTSU && !cardSettings?.image_urls && (refs.length === 0 || refs.length > 8)) {
        throw new Error(refs.length === 0
            ? 'Higgsfield Genjutsu needs 1–8 reference images (the character to render as). None were supplied.'
            : `Higgsfield Genjutsu accepts at most 8 reference images (got ${refs.length}).`);
    }
    const sourceVideo = req.sourceData
        ? `data:${req.sourceMediaType || 'video/mp4'};base64,${req.sourceData.replace(/^data:[^,]*,/, '')}`
        : req.drivingVideoUrl;
    if (!sourceVideo) throw new Error(`${cell.words} needs the performance (driving) video.`);

    const sbReqFor = (cell: Extract<typeof first, { pick: string }>) => ({
        type: 'video',
        capability: 'performance-transfer',
        prompt: req.prompt || '',
        sourceVideo,
        ...(refs[0] ? { firstFrame: refs[0] } : {}),
        duration: cell.send.seconds,
        ...(cell.send.resolution ? { resolution: cell.send.resolution } : {}),
        aspectRatio: cell.send.aspect,
        providerOptions: {
            model: cell.modelId,
            imageUrls: refs,             // Higgsfield Genjutsu (1–8)
            referenceImageUrls: refs,    // MiniMax H3 Max Recast (1–4)
            ...(req.preservationMode ? { preservationMode: req.preservationMode } : {}),
            ...(req.strength ? { strength: req.strength } : {}),
            ...(req.controls ? { controls: req.controls } : {}),
            ...(req.keyframes?.length ? { keyframes: req.keyframes } : {}),
            ...(req.hdr ? { hdr: true } : {}),
            ...(req.exr ? { exr: true } : {}),
            ...(req.gestureControl != null ? { gestureControl: req.gestureControl } : {}),
            ...(req.sourceMediaType ? { sourceMediaType: req.sourceMediaType } : {}),
            ...(cardSettings ? { cardSettings } : {}),
        },
    }) as unknown as VideoGenerationRequest; // 'performance-transfer' is a Capability, not a VideoCapability

    // same-model-doors-tools (owner 2026-11-27): a door that fails for a VENDOR reason (no credits, bad key, maker down
    // — nothing was made) → the SAME model on its next door (VIDEO_SAME_MODEL_DOORS), said in one plain line. Never
    // another model; any other failure (content, bad input, a job that failed after it started) stops here.
    const { route, JobStillRunningError } = await import('@/lib/studio-bridge/routing');
    const doors = sameModelCells(cell.pick).slice(1);
    const name = sameModelName(cell.pick) ?? cell.words;
    const failed: string[] = [];
    let r;
    for (;;) {
        try {
            r = await route(sbReqFor(cell), keyBag, { preferredProvider: cell.run.manifestId });
            break;
        } catch (err) {
            if (err instanceof JobStillRunningError) throw err;
            const why = await vendorWhy(err);
            if (!why) throw new Error(`${cell.words} failed: ${err instanceof Error ? err.message : String(err)} ${NO_SWAP}`);
            failed.push(vendorLine(why, makerOf(cell.run.manifestId), name));
            let next: typeof cell | undefined;
            while (!next && doors.length) {
                const id = doors.shift()!;
                const c = await videoCell({ job: 'video-to-video', ability: 'performance-transfer', want: id, seconds, resolution }, { ctx: truthFromKeyBag(keyBag), filmResolution: resolution });
                if (!('error' in c) && c.pick === id) next = c; // no key there (videoCell would hand back a door already tried)
            }
            if (!next) throw new Error(`${failed.join('; ')}${failed.length > 1 ? '' : ` — and none of your other keys sells ${name}`}. Nothing was made. ${NO_SWAP} Pick another engine on the card to try a different one.`);
            console.warn(`[perf-transfer] ${failed[failed.length - 1]} — trying ${name} on ${makerOf(next.run.manifestId)}`);
            cell = next;
        }
    }
    const doorLine = failed.length ? `${failed[failed.length - 1]} — ran ${name} on ${makerOf(cell.run.manifestId)} instead.` : cell.notes.find((n) => n.startsWith('No ') && n.endsWith(' instead.'));
    if (r.provider !== cell.run.manifestId) throw new Error(`The clip came back from "${r.provider}", not ${cell.words} — it was not kept. ${NO_SWAP}`);
    if (!r.outputUrl) throw new Error(`${cell.words} returned no video.`);

    // ── DURABILITY: maker URLs expire (Luma presigned ~1 h, Higgsfield 7 days, fal CDN). Download to a data: URI so
    // the caller persists real bytes (putMediaToBin + MediaKey). A failed download passes the URL through LOUDLY in
    // the log (still usable now) rather than losing a paid clip — never presented as durable.
    let videoUrl = r.outputUrl;
    if (videoUrl.startsWith('http')) {
        try {
            const res = await guardedFetch(videoUrl);
            if (res.ok) videoUrl = `data:${res.headers.get('content-type') || 'video/mp4'};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
            else console.warn(`[perf-transfer] ${cell.words}: durability download failed (${res.status}) — returning the maker URL (it expires).`);
        } catch (e) {
            console.warn(`[perf-transfer] ${cell.words}: durability download threw — returning the maker URL (it expires).`, e);
        }
    }

    return {
        provider: cell.words,
        providerId: r.provider,
        cell: cell.pick,
        model: cell.modelId,
        videoUrl,
        durationSec: cell.send.seconds,
        resolution: cell.send.resolution ?? resolution,
        // The door's own price of what it ran (the maker's echoed charge when it sends one), else the card's price
        // of this send. null = the maker publishes no money price (never a guessed $).
        cost: r.cost ?? cell.usd,
        ...(cell.priceNote ? { priceNote: cell.priceNote } : {}),
        ...(doorLine ? { doorLine } : {}),
        ...(resolutionNote ? { resolutionNote } : {}),
    };
}

// ─── Capability Discovery (Settings / /api/capabilities: which perf kinds the keys reach) ───

export function getAvailablePerfTransferCapabilities(keyBag?: KeyBag): PerfTransferCapability[] {
    const caps = new Set<PerfTransferCapability>();
    for (const p of Object.values(PERF_TRANSFER_PROVIDER_ROWS)) {
        if (keyBag && resolveKey(keyBag, p.apiKeyEnvVar)?.length) p.capabilities.forEach((c) => caps.add(c));
    }
    return Array.from(caps);
}
