/* ═══════════════════════════════════════════════════════════════
   fal-luma-modify.ts — Video to Video (Restyle / Reimagine) on fal.ai.
   2026-11-07 — door fault fix (t_9c98794d): the old endpoints this file
   called (fal-ai/luma-dream-machine/ray-2/modify, ray-2-flash/modify) are
   PAST fal's own retirement date (retires_at 2026-11-05, already passed).
   fal's own replacement, named on the retiring endpoint's catalogue entry,
   is `luma/agent/ray/v3.2/video-to-video` — official maker name "Luma Ray 3.2"
   (Luma AI). This file now calls ONLY that endpoint. The id/door stays
   `fal-luma-modify` so the Video-to-video tool's existing wiring (menu,
   priority, video-to-video capability) needs no caller-side change, but
   the MODEL id is new (`ray-3.2-video-to-video`) → wireVerified:false until
   Axon proves it live (house rule: any new id starts unverified).

   Provider:  fal.ai · Luma Ray 3.2 Video to Video
   Key:       FAL_KEY (the user's key bag — BYOK)
   Capability: video-to-video

   Endpoint (queue.fal.run), schema read from fal's own llms.txt (2026-11-07):
     https://fal.ai/models/luma/agent/ray/v3.2/video-to-video/llms.txt
     - luma/agent/ray/v3.2/video-to-video
   Input:  { prompt (required), video_url (required), start_image_url?,
             resolution: '540p'|'720p'|'1080p' (default 540p),
             duration: '5s'|'10s' (default 5s),
             edit_strength?: adhere_1..3 | flex_1..3 | reimagine_1..3
               (mutually exclusive with auto_controls),
             auto_controls?: boolean (default false),
             hdr?: boolean (default false, needs 720p/1080p + HDR account access),
             exr_export?: boolean (default false, needs hdr:true) }
   Output: { video: { url } } (same fal video-file shape as the retired endpoints).

   Pricing (fal's own llms.txt, verified 2026-11-07 — no "tentative" language):
     5s:  540p $0.72 · 720p $1.08 · 1080p $2.16
     10s: 540p $1.44 · 720p $2.16 · 1080p $4.32
     HDR (720p/1080p only) is exactly 2× the base rate; HDR+EXR is exactly 3×.
     540p has no HDR tier — reject loudly rather than silently drop the flag.

   Restyle  = same shot and motion, a new look  → edit_strength adhere_2 (default here)
   Reimagine = keep the movement, change the world/character → edit_strength flex_2
   (providerOptions.mode overrides, same field name as the old endpoint for a
   smaller caller-side diff.) The source video/start-frame arrive as data URIs;
   at submit they are put on our own short-lived signed link (host-frame hostMedia)
   because fal needs a URL.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    Resolution,
    CardSetting,
} from '../types';
import { applyCardSettings } from '../card-settings';
import { validateFalKey } from '../fal-key-check';
import { ProviderJobFailedError } from '../provider-job-failed';

const ENDPOINT = 'luma/agent/ray/v3.2/video-to-video';
const MODES = ['adhere_1', 'adhere_2', 'adhere_3', 'flex_1', 'flex_2', 'flex_3', 'reimagine_1', 'reimagine_2', 'reimagine_3'] as const;

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): Luma Ray 3.2's own edit settings, maker's words + enums — ONE list for
 *  both doors: fal (fal-schemas/luma__agent__ray__v3.2__video-to-video.json: `edit_strength`, `controls.*`, flat) and Luma
 *  direct (maker-docs/luma-ray-3.2-direct.md: the same under `video.edit.*`). A control's "enabled" is the maker's
 *  default only INSIDE a sent control — untouched here = the control is not sent at all. */
export function lumaEditSettings(at: '' | 'video.edit.'): CardSetting[] {
    const onOff = [{ value: true, label: 'On' }, { value: false, label: 'Off' }] as const;
    const level = (v: string) => v.replace(/_(\d)$/, ' $1').replace(/^./, (c) => c.toUpperCase());
    return [
        { kind: 'choice', key: 'edit_strength', label: 'Keep original', sendAs: at ? `${at}strength` : 'edit_strength', choices: MODES.map((m) => ({ value: m, label: level(m) })) },
        { kind: 'choice', key: 'auto_controls', label: 'Model picks the controls', sendAs: `${at}auto_controls`, choices: onOff, advanced: true },
        { kind: 'choice', key: 'pose', label: 'Follow pose', sendAs: `${at}controls.pose.enabled`, choices: onOff, advanced: true },
        { kind: 'choice', key: 'pose_strength', label: 'Pose', sendAs: `${at}controls.pose.strength`, choices: [{ value: 'precise', label: 'Precise' }, { value: 'coarse', label: 'Coarse' }], advanced: true },
        { kind: 'choice', key: 'depth', label: 'Follow depth', sendAs: `${at}controls.depth.enabled`, choices: onOff, advanced: true },
        { kind: 'slider', key: 'depth_blur', label: 'Depth blur', sendAs: `${at}controls.depth.blur`, min: 0, max: 1, step: 0.05, advanced: true },
        { kind: 'choice', key: 'normals', label: 'Follow surfaces', sendAs: `${at}controls.normals.enabled`, choices: onOff, advanced: true },
        { kind: 'slider', key: 'normals_augmentation', label: 'Surface freedom', sendAs: `${at}controls.normals.augmentation`, min: 0, max: 1, step: 0.05, advanced: true },
        { kind: 'choice', key: 'trajectory', label: 'Follow motion paths', sendAs: `${at}controls.trajectory.enabled`, choices: onOff, advanced: true },
        { kind: 'slider', key: 'trajectory_sparsity', label: 'Motion-path sparsity', sendAs: `${at}controls.trajectory.sparsity`, min: 0, max: 1, step: 0.05, advanced: true },
        { kind: 'choice', key: 'face', label: 'Keep face identity', sendAs: `${at}controls.face.enabled`, choices: onOff, advanced: true },
    ];
}

/** fal's own extras on top (same schema): Length, the first-frame look picture, HDR / EXR, safety. */
const FAL_LUMA_SETTINGS: CardSetting[] = [
    lumaEditSettings('')[0],
    // GUIDE FRAMES leftover (owner GO 2026-12-09): fal's `resolution` enum IS the card's Size row. Neither fal's schema
    // (fal-schemas/luma__agent__ray__v3.2__video-to-video.json, llms.txt read 2026-12-09) nor Luma's docs
    // (docs.agents.lumalabs.ai/guides/videos/editing) publish a pixel size for 540p / 720p / 1080p ("The output preserves
    // the source video's aspect ratio") — so the maker's own words are shown, never invented pixels.
    { kind: 'choice', key: 'resolution', label: 'Size', sendAs: 'resolution', def: '540p', size: true,
        choices: [{ value: '540p', label: '540p' }, { value: '720p', label: '720p' }, { value: '1080p', label: '1080p' }] },
    { kind: 'choice', key: 'duration', label: 'Length', sendAs: 'duration', choices: [{ value: '5s', label: '5 s' }, { value: '10s', label: '10 s' }], def: '5s' },
    { kind: 'media', key: 'start_image_url', label: 'First frame look', sendAs: 'start_image_url', media: 'image', max: 1, wire: 'one' },
    ...lumaEditSettings('').slice(1),
    { kind: 'switch', key: 'hdr', label: 'HDR', sendAs: 'hdr', def: false, advanced: true },
    { kind: 'switch', key: 'exr_export', label: 'EXR file too (needs HDR)', sendAs: 'exr_export', def: false, advanced: true },
    { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check', sendAs: 'enable_safety_checker', def: true, advanced: true },
];

/** The card's settings on this request (empty when none were sent). */
const cardOf = (req: GenerationRequest) => (req.providerOptions?.cardSettings ?? {}) as Record<string, unknown>;

/** Luma's rule, said loudly before anything is sent: Keep original, "model picks" and the per-signal controls are exclusive
 *  (fal: edit_strength "Cannot be combined with auto_controls"; controls "Cannot be combined with auto_controls"). */
export function lumaControlsRefusal(c: Record<string, unknown>): string | null {
    const controls = ['pose', 'pose_strength', 'depth', 'depth_blur', 'normals', 'normals_augmentation', 'trajectory', 'trajectory_sparsity', 'face'].some((k) => c[k] !== undefined);
    if (c.auto_controls === true && (c.edit_strength !== undefined || controls)) return 'Ray3.2: "Model picks the controls" can\'t be combined with Keep original or the per-signal controls (Luma\'s rule) — turn one off. Nothing was sent.';
    return null;
}
/** GUIDE FRAMES: the card's keyframes + keyframe_indexes (cardSettings), checked against Luma's rules before anything is
 *  sent — same length, ≤64, non-negative, unique. null = none pinned. Shared with the Luma direct door. */
export function guideKeyframes(c: Record<string, unknown>): { urls: string[]; indexes: number[] } | null {
    const urls = c.keyframes, indexes = c.keyframe_indexes;
    if (urls === undefined && indexes === undefined) return null;
    if (!Array.isArray(urls) || !Array.isArray(indexes) || !urls.length || urls.length !== indexes.length) throw new Error('Ray3.2: guide frames need a picture AND a frame position each (same count). Nothing was sent.');
    if (urls.length > 64) throw new Error(`Ray3.2 takes at most 64 guide frames (the maker's limit) — got ${urls.length}. Nothing was sent.`);
    if (urls.some(u => typeof u !== 'string' || !u)) throw new Error('Ray3.2: a guide frame has no picture. Nothing was sent.');
    if (indexes.some(i => !Number.isInteger(i) || i < 0) || new Set(indexes).size !== indexes.length) throw new Error('Ray3.2: guide frame positions must be whole, non-negative and unique (the maker\'s rule). Nothing was sent.');
    return { urls: urls as string[], indexes: indexes as number[] };
}
type LumaModifyRes = '540p' | '720p' | '1080p';
type LumaModifyDur = '5s' | '10s';

// Base (non-HDR) per-clip price, fal's own llms.txt (verified 2026-11-07).
const BASE_PRICE: Record<LumaModifyRes, Record<LumaModifyDur, number>> = {
    '540p': { '5s': 0.72, '10s': 1.44 },
    '720p': { '5s': 1.08, '10s': 2.16 },
    '1080p': { '5s': 2.16, '10s': 4.32 },
};

function priceFor(resolution: LumaModifyRes, duration: LumaModifyDur, hdr: boolean, exrExport: boolean): number {
    const base = BASE_PRICE[resolution][duration];
    if (exrExport) return +(base * 3).toFixed(2);
    if (hdr) return +(base * 2).toFixed(2);
    return base;
}

function mapError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'Your fal.ai key was rejected. Re-enter it in Settings → API keys.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('balance') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Your fal.ai balance is empty. Top up at fal.ai/dashboard.', retryable: false };
    if (status === 413 || b.includes('too large')) return { category: 'payload_too_large', userMessage: 'This clip is too big to send. Try a shorter clip.', retryable: false };
    return { category: 'unknown', userMessage: `Ray3.2 (Video to Video) error (${status}): ${(body || 'Unknown error').slice(0, 220)}`, retryable: status >= 500 };
}

function resolutionOf(req: GenerationRequest): LumaModifyRes {
    const picked = cardOf(req).resolution;
    if (picked === '540p' || picked === '720p' || picked === '1080p') return picked; // the card's Size row — priced as sent
    const r = (req as VideoGenerationRequest).resolution as string | undefined;
    if (r === '540p' || r === '720p' || r === '1080p') return r;
    return '540p'; // fal's own default
}

function durationOf(req: GenerationRequest): LumaModifyDur {
    const picked = cardOf(req).duration;
    if (picked === '5s' || picked === '10s') return picked; // the card's Length — priced as sent
    const secs = (req as VideoGenerationRequest).duration ?? 5;
    return secs > 7 ? '10s' : '5s';
}

export const falLumaModifyManifest: ProviderManifest = {
    id: 'fal-luma-modify',
    name: 'Ray 3.2 (Video to Video) · fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['luma/agent/ray/v3.2/video-to-video'],
    description: 'Video to Video — restyle or reimagine a clip, keeping its motion (Luma Ray 3.2 via fal.ai; replaces the retired Ray 2 Modify endpoints).',
    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(265, 60%, 60%)',

    capabilities: ['video-to-video'],
    priority: 2,
    resolutions: ['720p', '1080p'] as Resolution[], // 540p also exists wire-side (fal's own default) but isn't in the shared Resolution union
    wireVerified: false, // NEW id/endpoint (t_9c98794d door-fault fix) — Axon proves it with one real run before this flips true

    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, Authorization: `Key ${key}` } }),
    },

    models: [
        {
            id: 'ray-3.2-video-to-video',
            name: 'Ray3.2 (Video to Video)',
            sourceUrl: 'https://lumalabs.ai/ray3-2',
            checkedAt: '2026-11-24',
            technicalName: 'luma/agent/ray/v3.2/video-to-video',
            costPerUnit: 1.08, // 720p/5s base rate — the real cost is resolution+duration+HDR dependent (see costEstimator/responseTransformer)
            unit: 'per-generation',
            // CHANGE-CARDS-SETTINGS: + Restyle / Relight / Replace Background (fal: "re-renders an existing video into new
            // cinematic motion guided by a text prompt"; luma docs: "Restyle or reinterpret an existing video").
            cardSettings: FAL_LUMA_SETTINGS,
            // GUIDE FRAMES (owner GO 2026-12-09): fal's schema — `keyframes` "up to 64 image URLs pinned at the source-frame
            // positions given by keyframe_indexes. Mutually exclusive with start_image_url" (+ `keyframe_indexes`
            // "Non-negative, unique, and the same length as keyframes"). Sent by requestTransformer below.
            guideFrames: { kind: 'pinned', max: 64, excludes: 'start_image_url' },
            capabilities: ['video-to-video', 'color-grade', 'restyle-video', 'relight-video', 'background-video'], // TOOLS-C3 (2026-11-07): also the 'grade' job — prompt-driven re-look re-creates the picture, reuses this cell
            supportedFeatures: ['video-to-video', 'restyle', 'reimagine', 'hdr'],
        },
    ],

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        if (!vid.sourceVideo) throw new Error('Video to Video needs the clip to change (no source video was sent).');
        const resolution = resolutionOf(req);
        const duration = durationOf(req);
        const hdr = (req.providerOptions?.hdr as boolean | undefined) === true || cardOf(req).hdr === true;
        const exrExport = (req.providerOptions?.exrExport as boolean | undefined) === true || cardOf(req).exr_export === true;
        if (resolution === '540p' && (hdr || exrExport)) {
            throw new Error('Ray3.2 has no HDR tier at 540p (no silent drop) — pick 720p or 1080p for HDR/EXR, or turn HDR off.');
        }
        if (exrExport && !hdr) {
            throw new Error('Ray3.2 EXR export requires HDR to also be on — turn HDR on, or turn EXR off.');
        }

        const asked = req.providerOptions?.mode as string | undefined;
        const autoControls = (req.providerOptions?.autoControls as boolean | undefined) === true;
        // CHANGE-CARDS-SETTINGS: a Change it card run (cardSettings sent) owns the edit conditioning — "Maker default" on
        // its Keep original row means NOTHING is sent (Luma's default), never a hidden adhere_2.
        const fromCard = req.providerOptions?.cardSettings !== undefined;
        const editStrength = asked && (MODES as readonly string[]).includes(asked) ? asked : (autoControls || fromCard ? undefined : 'adhere_2');
        const refused = lumaControlsRefusal(cardOf(req));
        if (refused) throw new Error(refused);

        const body: Record<string, unknown> = {
            video_url: vid.sourceVideo,
            resolution,
            duration,
            _endpoint: ENDPOINT,
        };
        if (req.prompt && req.prompt.trim().length >= 3) body.prompt = req.prompt.trim().slice(0, 5000);
        else body.prompt = ''; // required field by the maker schema
        if (vid.firstFrame) body.start_image_url = vid.firstFrame;
        if (autoControls) body.auto_controls = true;
        else if (editStrength) body.edit_strength = editStrength;
        if (hdr) body.hdr = true;
        if (exrExport) body.exr_export = true;
        applyCardSettings(body, 'Ray3.2', FAL_LUMA_SETTINGS, req.providerOptions?.cardSettings);
        // GUIDE FRAMES: the card's pinned looks (hosted URLs) + their source-frame indexes (run-modifier: time × real fps).
        const kf = guideKeyframes(cardOf(req));
        if (kf) {
            if (body.start_image_url) throw new Error('Ray3.2: the First frame look picture and Guide Frames can\'t go together (fal: keyframes are "Mutually exclusive with start_image_url") — remove one. Nothing was sent.');
            body.keyframes = kf.urls;
            body.keyframe_indexes = kf.indexes;
        }

        return { url: `https://queue.fal.run/${ENDPOINT}`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { video?: { url?: string } };
        const url = data?.video?.url;
        if (!url) throw new Error('Ray3.2 returned no video.');
        const resolution = resolutionOf(req);
        const duration = durationOf(req);
        const hdr = (req.providerOptions?.hdr as boolean | undefined) === true || cardOf(req).hdr === true;
        const exrExport = (req.providerOptions?.exrExport as boolean | undefined) === true || cardOf(req).exr_export === true;
        return {
            provider: 'fal-luma-modify',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: priceFor(resolution, duration, hdr, exrExport),
            metadata: {
                model: 'ray-3.2-video-to-video',
                resolution,
                duration,
                hdr,
                exrExport,
                mode: (req.providerOptions?.mode as string | undefined) ?? 'adhere_2',
                responseMode: 'async-queue',
            },
        };
    },
    responseType: 'json',

    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = (reqBody._endpoint as string) || ENDPOINT;
            delete reqBody._endpoint;
            // fal needs a URL: a data-URI clip/frame is put on our own short-lived signed link
            // (the same hosting the keyframes and sound slices use). fal's file store refuses
            // keys without upload permission (seen live on the retired endpoint, 2026-10-18:
            // "This API key is not permitted to perform this action").
            if (typeof reqBody.video_url === 'string' && reqBody.video_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.video_url = await hostMedia(reqBody.video_url);
            }
            if (typeof reqBody.start_image_url === 'string' && reqBody.start_image_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.start_image_url = await hostMedia(reqBody.start_image_url);
            }
            const res = await fetch(`https://queue.fal.run/${endpoint}`, {
                method: 'POST',
                headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(reqBody),
            });
            if (!res.ok) throw new Error(`Ray3.2 submit error (${res.status}): ${(await res.text()).slice(0, 300)}`);
            const d = await res.json() as { request_id: string; status_url?: string; response_url?: string };
            const statusUrl = d.status_url || `https://queue.fal.run/${endpoint}/requests/${d.request_id}/status`;
            const responseUrl = d.response_url || `https://queue.fal.run/${endpoint}/requests/${d.request_id}`;
            console.log(`[fal-luma-modify] Submit OK — request_id=${d.request_id}, endpoint=${endpoint}, mode=${String(reqBody.edit_strength ?? (reqBody.auto_controls ? 'auto_controls' : 'default'))}`);
            return { jobId: `${d.request_id}|${endpoint}`, pollUrl: `${statusUrl}|||${responseUrl}` };
        },
        poll: async (pollUrl: string, key: string) => {
            const [statusUrl, responseUrl] = pollUrl.split('|||');
            const res = await fetch(statusUrl, { headers: { Authorization: `Key ${key}` } });
            if (!res.ok) {
                console.warn(`[fal-luma-modify] Poll non-ok: HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
                return { done: false };
            }
            const d = await res.json() as { status: string; error?: unknown; response_url?: string };
            if (d.status === 'FAILED') throw new ProviderJobFailedError(`Ray3.2 failed: ${typeof d.error === 'string' ? d.error : JSON.stringify(d.error ?? 'unknown')}`);
            if (d.status !== 'COMPLETED') return { done: false };
            let last = '';
            for (let i = 0; i < 3; i++) {
                if (i) await new Promise(r => setTimeout(r, i * 2000));
                const r = await fetch(d.response_url || responseUrl, { headers: { Authorization: `Key ${key}` } });
                if (r.ok) return { done: true, result: await r.json() };
                last = `HTTP ${r.status}: ${(await r.text().catch(() => '')).slice(0, 300)}`;
            }
            throw new Error(`Ray3.2 result fetch failed: ${last}`);
        },
        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            try { await fetch(`https://queue.fal.run/${endpoint}/requests/${requestId}/cancel`, { method: 'PUT', headers: { Authorization: `Key ${key}` } }); } catch { /* best-effort */ }
        },
    },

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const resolution = resolutionOf(req);
        const duration = durationOf(req);
        const hdr = (req.providerOptions?.hdr as boolean | undefined) === true || cardOf(req).hdr === true;
        const exrExport = (req.providerOptions?.exrExport as boolean | undefined) === true || cardOf(req).exr_export === true;
        const cost = priceFor(resolution, duration, hdr, exrExport);
        return { min: cost, max: cost, unit: `${duration} ${resolution}${hdr ? (exrExport ? ' HDR+EXR' : ' HDR') : ''} (fal page price, luma/agent/ray/v3.2/video-to-video)` };
    },

    errorMapper: mapError,
};

export default falLumaModifyManifest;
