/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifests: lip-sync on a fal key (SOUND-GRID, 2026-11-11)

   The lip-sync engines the lipsync router used to call by hand (its own falQueueRun), moved
   onto the Bridge so a lip-sync run goes through route() + the grid gate like every other
   paid job. The manifest ids ARE the grid door ids ('lipsync-router:…') so the existing grid
   cells (and their research rows) now have a real door — no new cells, no renamed picks.

     lipsync-router:sync-labs               fal-ai/sync-lipsync/v2                   voice → a VIDEO
     lipsync-router:minimax-h3-max-lipsync  minimax/h3-max/lip-sync/image-to-video   voice → a PICTURE

   Request: `audioUrl` (the voice), `firstFrame` (the picture) or `sourceVideo` (the video),
   `duration` = the voice's REAL length (measured before the run — it is what fal bills),
   `providerOptions.size` = '480p' | '768p' | '1080p' (MiniMax only).
   Inputs per fal's own llms.txt (read 2026-11-11): Sync v2 needs video_url + audio_url (no
   picture input); MiniMax needs image_url + audio_url (≥5 s), resolution 480P|768P|1080P|2K.
   Prices = THE ONE audio price table (../audio-pricing.ts, keyed by the grid cell), never a copy.
   NODE-SAFE (the registry is in the client bundle).
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, VideoGenerationRequest, GenerationResult, CostEstimate, MappedError } from '../types';
import { validateFalKey } from '../fal-key-check';
import { soundShotCostUsd } from '../audio-pricing';
import { ProviderJobFailedError } from '../provider-job-failed';
import { uploadToFalCdn } from '@/lib/ai/provider-utils';

interface LipsyncSpec {
    id: string;
    name: string;
    /** The maker's page the name was read on + date (ModelSpec.sourceUrl/checkedAt, model-names-docs). */
    sourceUrl: string;
    checkedAt: string;
    modelId: string;
    description: string;
    wireVerified: boolean;
    body: (req: VideoGenerationRequest) => Record<string, unknown>;
}

const sizeOf = (req: GenerationRequest) => String((req.providerOptions as Record<string, unknown> | undefined)?.size ?? '') || undefined;

/** The fal fields that carry media (video_url / audio_url / image_url). */
const MEDIA_FIELDS = ['video_url', 'audio_url', 'image_url'] as const;

/**
 * H-RUN-93 (live 2026-11-11: Sync Lipsync 2.0 failed — the shot lived only in this browser, fal needs a public link):
 * a `data:` input (the browser read the Bin / timeline media into bytes) is hosted on fal's CDN with the user's OWN
 * fal key — the same upload every fal tool uses (`uploadToFalCdn`) — before the job is sent. A `blob:` URL is
 * page-local and can never be read here → loud. Exported for the guard test.
 */
export async function hostOnFal(body: Record<string, unknown>, key: string, upload: (dataUri: string, key: string, name: string) => Promise<string> = uploadToFalCdn): Promise<Record<string, unknown>> {
    const out = { ...body };
    for (const f of MEDIA_FIELDS) {
        const v = out[f];
        if (typeof v !== 'string') continue;
        if (v.startsWith('blob:')) throw new Error(`the ${f.replace('_url', '')} is only in your browser (a blob: link) and never reached the server — nothing was sent or spent.`);
        if (v.startsWith('data:')) {
            const ext = (/^data:[^/]+\/([a-z0-9.+-]+)/i.exec(v)?.[1] ?? 'bin').replace('mpeg', 'mp3').replace('x-wav', 'wav').replace('quicktime', 'mov');
            out[f] = await upload(v, key, `${f.replace('_url', '')}.${ext}`);
        }
    }
    return out;
}

function falLipsyncManifest(s: LipsyncSpec): ProviderManifest {
    const auth = (key: string) => ({ Authorization: `Key ${key}` });
    const cellId = `${s.id}|${s.modelId}`;
    const cost = (req: GenerationRequest) => soundShotCostUsd({ modelPick: cellId, seconds: (req as VideoGenerationRequest).duration, resolution: sizeOf(req) });
    const mapError = (status: number, body?: string): MappedError => {
        const b = (body || '').toLowerCase();
        if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
        if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
        if (status === 402 || b.includes('insufficient') || b.includes('balance')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
        return { category: 'unknown', userMessage: `fal.ai ${s.name} error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
    };
    return {
        id: s.id,
        name: s.name,
        organization: 'fal.ai',
        description: s.description,
        billingUrl: 'https://fal.ai/dashboard/billing',
        brandColor: 'hsl(150, 60%, 45%)',
        capabilities: ['lipsync'],
        priority: 5,
        resolutions: [],
        wireVerified: s.wireVerified,
        aggregator: true,
        auth: {
            type: 'apiKey', envVar: 'FAL_KEY', clientField: 'falKey', signupUrl: 'https://fal.ai/dashboard/keys',
            validate: validateFalKey,
            injectAuth: (url, headers, key) => ({ url, headers: { ...headers, ...auth(key) } }),
        },
        // Listed price = the table's own per-second rate at the default size (read, never copied).
        models: [{ id: s.modelId, name: s.name, sourceUrl: s.sourceUrl, checkedAt: s.checkedAt, technicalName: s.modelId, costPerUnit: soundShotCostUsd({ modelPick: cellId, seconds: 1 }) ?? 0, unit: 'per-second', capabilities: ['lipsync'] }],
        requestTransformer: (req: GenerationRequest) => {
            const v = req as VideoGenerationRequest;
            if (!v.audioUrl) throw new Error(`${s.name} needs the voice audio.`);
            return { url: `https://queue.fal.run/${s.modelId}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body: s.body(v) };
        },
        responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
            const url = (raw as { video?: { url?: string } })?.video?.url;
            if (!url) throw new Error(`fal.ai ${s.name} returned no video.`);
            const c = cost(req);
            return {
                provider: s.id, capability: req.capability, outputUrl: url, cdnUrl: url, cost: c ?? 0,
                metadata: { model: s.modelId, durationSec: (req as VideoGenerationRequest).duration, priced: c !== null },
            };
        },
        responseType: 'json',
        asyncLifecycle: {
            pollTimeoutMs: 12 * 60 * 1000,
            submit: async (reqBody: Record<string, unknown>, key: string) => {
                const body = await hostOnFal(reqBody, key);
                const res = await fetch(`https://queue.fal.run/${s.modelId}`, { method: 'POST', headers: { ...auth(key), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
                if (!res.ok) throw new Error(`fal.ai ${s.name} submit error (${res.status}): ${(await res.text()).slice(0, 300)}`);
                const d = await res.json() as { request_id?: string; status_url?: string; response_url?: string };
                if (!d.request_id) throw new Error(`fal.ai ${s.name} returned no request id.`);
                // fal serves status under the app root for nested endpoints — use the URLs it returns (real run 2026-11-06).
                const base = s.modelId.split('/').slice(0, 2).join('/');
                const statusUrl = d.status_url || `https://queue.fal.run/${base}/requests/${d.request_id}/status`;
                const responseUrl = d.response_url || `https://queue.fal.run/${base}/requests/${d.request_id}`;
                return { jobId: `${d.request_id}|${base}`, pollUrl: `${statusUrl}|||${responseUrl}` };
            },
            poll: async (pollUrl: string, key: string) => {
                const [statusUrl, responseUrl] = pollUrl.split('|||');
                const res = await fetch(statusUrl, { headers: auth(key) });
                if (!res.ok) { console.warn(`[${s.id}] poll HTTP ${res.status}`); return { done: false }; }
                const d = await res.json() as { status: string; error?: string; response_url?: string };
                if (d.status === 'FAILED' || d.status === 'ERROR') throw new ProviderJobFailedError(`fal.ai ${s.name} failed: ${d.error || 'no reason given'}`);
                if (d.status !== 'COMPLETED') return { done: false };
                const out = await fetch(d.response_url || responseUrl, { headers: auth(key) });
                if (!out.ok) throw new Error(`fal.ai ${s.name} result error (${out.status}): ${(await out.text()).slice(0, 200)}`);
                return { done: true, result: await out.json() };
            },
            cancel: async (jobId: string, key: string) => {
                const [requestId, base] = jobId.split('|');
                try { await fetch(`https://queue.fal.run/${base}/requests/${requestId}/cancel`, { method: 'PUT', headers: auth(key) }); } catch { /* best-effort */ }
            },
        },
        costEstimator: (req: GenerationRequest): CostEstimate => {
            const c = cost(req);
            // No real length → no number (never an assumed 10 s); the decider refuses before this can run.
            return c === null ? { min: 0, max: 0, unit: `${s.name}: the voice's length is needed to price it` } : { min: c, max: c, unit: `${s.name} (per second of video)` };
        },
        errorMapper: mapError,
    };
}

export const falSyncLipsyncManifest = falLipsyncManifest({
    id: 'lipsync-router:sync-labs',
    name: 'Sync Lipsync 2.0',
    sourceUrl: 'https://sync.so/docs/models',
    checkedAt: '2026-11-24',
    modelId: 'fal-ai/sync-lipsync/v2',
    description: 'Sync Labs lipsync-2 on a fal.ai key: puts a voice onto an existing VIDEO.',
    wireVerified: true, // a real run is logged in proofs.ts (sync-labs, 2026-11-06, 854×480)
    body: (v) => {
        if (!v.sourceVideo) throw new Error('Sync Lipsync 2.0 puts a voice onto a video — give it a video (it takes no picture).');
        return { video_url: v.sourceVideo, audio_url: v.audioUrl };
    },
});

const MINIMAX_SIZE: Record<string, string> = { '480p': '480P', '768p': '768P', '1080p': '1080P' };

export const falMinimaxH3LipsyncManifest = falLipsyncManifest({
    id: 'lipsync-router:minimax-h3-max-lipsync',
    name: 'MiniMax H3 Max Lip Sync',
    sourceUrl: 'https://fal.ai/models/minimax/h3-max/lip-sync/image-to-video/llms.txt',
    checkedAt: '2026-11-24',
    modelId: 'minimax/h3-max/lip-sync/image-to-video',
    description: 'MiniMax H3 Max Lip Sync on a fal.ai key: a portrait PICTURE speaks a voice (5 s – 15 min).',
    wireVerified: false, // no logged real run yet — runs when named, never picked automatically
    body: (v) => {
        if (!v.firstFrame) throw new Error('MiniMax H3 Max Lip Sync needs a portrait picture.');
        const size = MINIMAX_SIZE[String((v.providerOptions as Record<string, unknown> | undefined)?.size ?? '768p')];
        if (!size) throw new Error(`MiniMax H3 Max Lip Sync makes 480p, 768p or 1080p — not "${String(v.providerOptions?.size)}".`);
        return { image_url: v.firstFrame, audio_url: v.audioUrl, resolution: size, enable_safety_checker: true };
    },
});

/* ─── Hedra Character-3 on a Hedra key (GRID-GAPS, owner 2026-11-11: "supported = ON") ───
   The old router called api.hedra.com/v1/assets + /v1/characters — paths that are gone. This is the CURRENT public
   API, read off Hedra's own OpenAPI (https://api.hedra.com/web-app/openapi.json, 2026-11-11), header X-API-Key:
     1. GET  /public/models              → the Character-3 model's own `slug` (read at run time, never invented)
     2. POST /public/assets {type:audio} → id; POST /public/assets/{id}/upload (multipart `file`) — the voice
     3. the picture: a public https URL rides `start_keyframe_url`; anything else is uploaded as an image asset
     4. POST /public/generations {type:'video', model_slug, start_keyframe_*, audio_id,
        generated_video_inputs:{text_prompt, resolution, aspect_ratio, duration_ms}} → id
     5. GET  /public/generations/{id}/status → complete → download_url
   PRICE: Hedra publishes no USD rate for API credits (hedra.com/pricing, /plans and the docs pricing page sit behind
   a sign-in or 404, 2026-11-11) → NO number here: the sound decider names it "price not published by Hedra" and
   the run needs the director's click. Never $0. */
const HEDRA = 'https://api.hedra.com/web-app/public';
const hedraHeaders = (key: string) => ({ 'X-API-Key': key });

async function hedraJson<T>(url: string, key: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(url, { ...init, headers: { ...hedraHeaders(key), ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) } });
    if (!res.ok) throw new Error(`Hedra ${new URL(url).pathname.replace('/web-app/public', '')} error (${res.status}): ${(await res.text()).slice(0, 300)}`);
    return await res.json() as T;
}

async function hedraUpload(media: string, type: 'audio' | 'image', key: string): Promise<string> {
    const blob = await fetch(media).then((r) => { if (!r.ok) throw new Error(`Hedra: could not read the ${type} to upload (HTTP ${r.status}).`); return r.blob(); });
    const asset = await hedraJson<{ id?: string }>(`${HEDRA}/assets`, key, { method: 'POST', body: JSON.stringify({ name: type === 'audio' ? 'voice.mp3' : 'portrait.png', type }) });
    if (!asset.id) throw new Error(`Hedra made no ${type} asset.`);
    const form = new FormData();
    form.append('file', blob, type === 'audio' ? 'voice.mp3' : 'portrait.png');
    await hedraJson(`${HEDRA}/assets/${asset.id}/upload`, key, { method: 'POST', body: form });
    return asset.id;
}

const HEDRA_CELL = 'lipsync-router:hedra|character-3';

export const hedraLipsyncManifest: ProviderManifest = {
    id: 'lipsync-router:hedra',
    name: 'Hedra Character-3',
    organization: 'Hedra',
    description: 'Hedra Character-3 on your own Hedra key: a portrait PICTURE speaks a voice.',
    billingUrl: 'https://www.hedra.com/plans',
    brandColor: 'hsl(30, 80%, 55%)',
    capabilities: ['lipsync'],
    priority: 6,
    resolutions: [],
    wireVerified: false,
    auth: {
        type: 'apiKey', envVar: 'HEDRA_API_KEY', clientField: 'hedraKey', signupUrl: 'https://www.hedra.com/api-profile',
        validate: async (key) => (key && key.length >= 20 ? { ok: true, reason: 'Format looks right (not checked against Hedra).' } : { ok: false, reason: 'Key too short' }),
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, ...hedraHeaders(key) } }),
    },
    // costPerUnit 0 is NOT a price: no rate is published, and the sound decider never prices this cell from it.
    models: [{ id: 'character-3', name: 'Hedra Character 3', sourceUrl: 'https://www.hedra.com/docs/api-reference/v3/run-a-model/run-hedra-character-3-hedra-character-3', checkedAt: '2026-11-24', technicalName: 'character-3', costPerUnit: 0, unit: 'per-second', capabilities: ['lipsync'], priceNote: 'price not published by Hedra' }],
    requestTransformer: (req: GenerationRequest) => {
        const v = req as VideoGenerationRequest;
        if (!v.audioUrl) throw new Error('Hedra Character-3 needs the voice audio.');
        if (!v.firstFrame) throw new Error('Hedra Character-3 puts a voice onto a portrait picture — give it a picture.');
        const seconds = Number(v.duration);
        if (!(seconds > 0)) throw new Error('Hedra Character-3 needs the voice\'s real length.');
        return {
            url: `${HEDRA}/generations`, method: 'POST' as const, headers: {},
            body: { audioUrl: v.audioUrl, imageUrl: v.firstFrame, prompt: req.prompt || 'A person speaking naturally to camera.', resolution: sizeOf(req) ?? '720p', aspect: v.aspectRatio || '16:9', durationMs: Math.round(seconds * 1000) },
        };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = (raw as { url?: string })?.url;
        if (!url) throw new Error('Hedra Character-3 returned no video.');
        // cost 0 + priced:false = "no published price" — the ledger row says unpriced (sound-cell `priceNote`), never a real $0.
        return { provider: 'lipsync-router:hedra', capability: req.capability, outputUrl: url, cdnUrl: url, cost: 0, metadata: { model: 'character-3', durationSec: (req as VideoGenerationRequest).duration, priced: false } };
    },
    responseType: 'json',
    asyncLifecycle: {
        pollTimeoutMs: 12 * 60 * 1000,
        submit: async (b: Record<string, unknown>, key: string) => {
            const models = await hedraJson<Array<{ slug?: string; name?: string; type?: string }>>(`${HEDRA}/models`, key);
            const model = models.find((m) => /character[\s-]?3/i.test(`${m.name ?? ''} ${m.slug ?? ''}`) && (!m.type || /video/i.test(m.type)));
            if (!model?.slug) throw new Error(`Hedra lists no Character-3 model for this key (it lists: ${models.map((m) => m.name).filter(Boolean).slice(0, 8).join(', ') || 'nothing'}). Nothing was made.`);
            const audioId = await hedraUpload(String(b.audioUrl), 'audio', key);
            const image = String(b.imageUrl);
            const keyframe = /^https:\/\//.test(image) ? { start_keyframe_url: image } : { start_keyframe_id: await hedraUpload(image, 'image', key) };
            const gen = await hedraJson<{ id?: string }>(`${HEDRA}/generations`, key, {
                method: 'POST',
                body: JSON.stringify({ type: 'video', model_slug: model.slug, ...keyframe, audio_id: audioId,
                    generated_video_inputs: { text_prompt: b.prompt, resolution: b.resolution, aspect_ratio: b.aspect, duration_ms: b.durationMs } }),
            });
            if (!gen.id) throw new Error('Hedra returned no generation id.');
            return { jobId: gen.id, pollUrl: `${HEDRA}/generations/${gen.id}/status` };
        },
        poll: async (pollUrl: string, key: string) => {
            const d = await hedraJson<{ status?: string; download_url?: string | null; url?: string | null; error_message?: string | null }>(pollUrl, key);
            if (d.status === 'error') throw new ProviderJobFailedError(`Hedra Character-3 failed: ${d.error_message || 'no reason given'}`);
            if (d.status !== 'complete') return { done: false };
            return { done: true, result: { url: d.download_url || d.url } };
        },
    },
    costEstimator: () => ({ min: 0, max: 0, unit: `price not published by Hedra (${HEDRA_CELL})` }),
    errorMapper: (status: number, body?: string): MappedError => (status === 401 || status === 403
        ? { category: 'auth_failed', userMessage: 'Hedra key is invalid. Check Settings → Keys.', retryable: false }
        : { category: status === 429 ? 'rate_limited' : 'unknown', userMessage: `Hedra error (${status}): ${(body || '').slice(0, 200)}`, retryable: status >= 429 }),
};
