/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: akool (Akool Character Swap)

   VIDEO-GRID (owner 2026-11-11: "video and sound go through the grid"): Akool was reachable only through
   perf-transfer-router.ts's own direct call (to a v3 path Akool no longer documents). Now a Bridge door, sent
   through route() on its grid cell 'akool|akool-premium-multi-person'.

   Wire — Akool Character Swap V5 (docs.akool.com/ai-tools-suite/swap-studio/character-swap-v5, read 2026-11-11):
     1. POST /api/open/v5/characterSwap/analyze {url, media_type:'video'} → data._id; GET …/analyze/detail?_id=
        until status 3 → analysis_result.media[].obj_id (the people found).
     2. POST /api/open/v5/characterSwap/create {media_type:'video', target_url, model_name, analyze_id,
        mappings:[{obj_id, img_url}], resolution 480p|720p, keep_original_sound, prompt} → data.list[0]._id
     3. GET /api/open/v5/characterSwap/task/detail?_id= until status 3 (url) | 4 (error_reason).
   Auth: x-api-key header. Source 3–20 s. Inputs must be public URLs — prepareRequest hosts a data: clip/picture
   on the director's fal key (falClientUpload), else a loud refusal.

   PRICE: NOT PUBLISHED in money. Akool bills credits by "selected model configuration and your account/team
   pricing" (overview, Billing) — no USD rate exists to quote. The cell carries `priceNote` so the card says
   "price not published by Akool" and the run needs the director's click; the ledger never records a guessed $.
   wireVerified: false — the first real run on the owner's key proves it.
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, VideoGenerationRequest, GenerationResult, MappedError, AsyncLifecycle, CardSetting } from '../types';
import { applyCardSettings } from '../card-settings';

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): Akool Character Swap's own fields for the Akool video model
 *  (maker-docs/akool-character-swap.md, read 2026-12-09). Door-owned: media_type, target_url, model_name, analyze_id +
 *  mappings (built at submit), resolution (Size row), prompt. `character_orientation` / `negative_prompt` are Kling-shape
 *  only — not this model — so no row. */
const AKOOL_SETTINGS: CardSetting[] = [
    { kind: 'switch', key: 'keep_original_sound', label: "Keep the clip's sound", sendAs: 'keep_original_sound', def: true },
];
import { ProviderJobFailedError } from '../provider-job-failed';
import { resolveKey } from '@/lib/ai/key-bag';

const BASE = 'https://openapi.akool.com/api/open/v5/characterSwap';
const MODEL = 'akool-premium-multi-person';

const headers = (key: string) => ({ 'x-api-key': key, 'Content-Type': 'application/json' });

async function akoolJson(res: Response, what: string): Promise<Record<string, unknown>> {
    const text = await res.text();
    if (!res.ok) throw new Error(`Akool ${what} error (HTTP ${res.status}): ${text.slice(0, 300)}`);
    const j = JSON.parse(text || '{}') as { code?: number; msg?: string; data?: Record<string, unknown> };
    if (j.code !== 1000) throw new Error(`Akool ${what} refused (code ${j.code}): ${j.msg ?? 'no message'}`);
    return j.data ?? {};
}

function mapAkoolError(status: number, body?: string): MappedError {
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'Akool API key is invalid or expired — check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'Akool rate limit — try again in a moment.', retryable: true };
    return { category: 'unknown', userMessage: `Akool error (${status}): ${(body || '').slice(0, 200)}`, retryable: status >= 500 };
}

/** Host a data: clip/picture as a public URL (Akool reads public URLs only). */
async function hosted(src: string | undefined, kind: 'video' | 'image', falKey: string): Promise<string | undefined> {
    if (!src || /^https?:\/\//i.test(src)) return src;
    const m = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/.exec(src);
    if (!m) throw new Error(`Akool needs the ${kind} as a hosted URL (got a browser-only address). Nothing was sent.`);
    if (!falKey) throw new Error(`Akool reads only public URLs, and this ${kind} is not hosted. Add a fal.ai key (used only to host it) or use a hosted clip. Nothing was sent.`);
    const { falClientUpload } = await import('./fal-storage-upload');
    const mime = m[1] || (kind === 'video' ? 'video/mp4' : 'image/png');
    const bytes = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
    return falClientUpload(bytes, mime, `akool-${kind}.${mime.split('/')[1] || 'bin'}`, falKey);
}

const lifecycle: AsyncLifecycle = {
    submit: async (body, key) => {
        const target = String(body.target_url ?? '');
        // 1. Person analysis of the SAME url (bounded: 3 min — it is a short pre-pass, not the render).
        const an = await akoolJson(await fetch(`${BASE}/analyze`, { method: 'POST', headers: headers(key), body: JSON.stringify({ url: target, media_type: 'video' }) }), 'analyze');
        const analyzeId = String(an._id ?? '');
        if (!analyzeId) throw new Error('Akool analyze returned no _id.');
        let objId: number | undefined;
        for (const end = Date.now() + 3 * 60_000; Date.now() < end;) {
            await new Promise((r) => setTimeout(r, 3000));
            const d = await akoolJson(await fetch(`${BASE}/analyze/detail?_id=${analyzeId}`, { headers: headers(key) }), 'analysis');
            if (d.status === 4) throw new ProviderJobFailedError(`Akool could not find the people in the clip: ${String(d.error_reason ?? 'analysis failed')}`);
            if (d.status === 3) {
                const media = (d.analysis_result as { media?: Array<{ obj_id?: number }> } | undefined)?.media ?? [];
                objId = media.find((x) => typeof x.obj_id === 'number')?.obj_id;
                if (objId == null) throw new ProviderJobFailedError('Akool found no person in the clip to replace.');
                break;
            }
        }
        if (objId == null) throw new Error('Akool person analysis did not finish within 3 minutes. Nothing was rendered.');
        // 2. The swap task.
        const { img_url, ...rest } = body as Record<string, unknown> & { img_url?: string };
        const created = await akoolJson(await fetch(`${BASE}/create`, {
            method: 'POST', headers: headers(key),
            body: JSON.stringify({ ...rest, analyze_id: analyzeId, mappings: [{ obj_id: objId, img_url }] }),
        }), 'create');
        const errs = created.errors as Array<{ error?: string }> | undefined;
        if (errs?.length) throw new Error(`Akool refused the task: ${errs.map((e) => e.error).join('; ')}`);
        const id = (created.list as Array<{ _id?: string }> | undefined)?.[0]?._id;
        if (!id) throw new Error('Akool returned no task _id.');
        return { jobId: id, pollUrl: `${BASE}/task/detail?_id=${id}` };
    },
    poll: async (pollUrl, key) => {
        const res = await fetch(pollUrl, { headers: headers(key) });
        if (!res.ok) return { done: false };
        const d = await akoolJson(res, 'task');
        if (d.status === 4) throw new ProviderJobFailedError(`Akool Character Swap failed: ${String(d.error_reason ?? 'unknown reason')}`);
        return d.status === 3 ? { done: true, result: d } : { done: false };
    },
};

export const akoolManifest: ProviderManifest = {
    id: 'akool',
    name: 'Akool Character Swap',
    organization: 'Akool',
    description: 'Akool Character Swap (V5) — replace the person in a clip with a character picture, keeping the scene and motion.',
    billingUrl: 'https://akool.com/api-pricing',
    brandColor: 'hsl(200, 70%, 45%)',
    capabilities: ['performance-transfer'],
    priority: 6,
    resolutions: ['480p', '720p'],
    wireVerified: false,
    auth: {
        type: 'apiKey',
        envVar: 'AKOOL_API_KEY',
        clientField: 'akoolKey',
        signupUrl: 'https://akool.com/developers',
        validate: async (key: string) => (key && key.length > 10 ? { ok: true } : { ok: false, reason: 'Key too short' }),
        injectAuth: (url, h, key) => ({ url, headers: { ...h, 'x-api-key': key } }),
    },
    models: [
        {
            id: MODEL,
            name: 'Akool Character Swap',
            sourceUrl: 'https://docs.akool.com/ai-tools-suite/swap-studio/character-swap-v5',
            checkedAt: '2026-11-24',
            technicalName: `${MODEL} — POST /api/open/v5/characterSwap/create`,
            capabilities: ['performance-transfer', 'reimagine-performance'],
            cardSettings: AKOOL_SETTINGS,
            costPerUnit: 0,
            unit: 'per-second',
            priceNote: 'price not published by Akool',
            supportedFeatures: ['performance-transfer', 'character-image'],
        },
    ],
    prepareRequest: async (req, ctx) => {
        const vid = req as VideoGenerationRequest;
        const falKey = resolveKey(ctx.keyBag, 'FAL_KEY') || '';
        return { ...vid, sourceVideo: await hosted(vid.sourceVideo, 'video', falKey), firstFrame: await hosted(vid.firstFrame, 'image', falKey) } as GenerationRequest;
    },
    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        if (!vid.sourceVideo) throw new Error('Akool Character Swap needs the clip whose person is replaced.');
        if (!vid.firstFrame) throw new Error('Akool Character Swap needs the new character picture.');
        if ((vid.duration ?? 0) > 20) throw new Error(`Akool Character Swap handles 3–20 s clips (this one is ${vid.duration} s). Nothing was sent.`);
        return {
            url: `${BASE}/create`, method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: applyCardSettings({
                media_type: 'video', target_url: vid.sourceVideo, model_name: MODEL, img_url: vid.firstFrame,
                resolution: vid.resolution === '480p' ? '480p' : '720p', keep_original_sound: true,
                ...(req.prompt ? { prompt: req.prompt.slice(0, 5000) } : {}),
            } as Record<string, unknown>, 'Akool Character Swap', AKOOL_SETTINGS, req.providerOptions?.cardSettings),
        };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const url = (raw as { url?: string })?.url;
        if (!url) throw new Error('Akool Character Swap returned no video URL.');
        const vid = req as VideoGenerationRequest;
        // No money price exists (credits on the account's own plan) — null, never a guessed $.
        return { provider: 'akool', capability: req.capability, outputUrl: url, cdnUrl: url, cost: null,
            metadata: { model: MODEL, durationSec: vid.duration, resolution: vid.resolution === '480p' ? '480p' : '720p', responseMode: 'async-poll', deductionCredit: (raw as { deduction_credit?: number }).deduction_credit } };
    },
    asyncLifecycle: lifecycle,
    costEstimator: () => ({ min: 0, max: 0, unit: 'price not published by Akool (credits on your Akool plan)' }),
    errorMapper: mapAkoolError,
};
