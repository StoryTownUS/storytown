/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: world-labs (World Labs Marble)

   Provider: World Labs · Marble
   Capability: '3d-world' (rebuild a location into a navigable 3D world)
   Auth: API key (WORLDLABS_API_KEY) — BYOK, house law 1

   PROMOTED 2026-10-31 out of coming-soon.ts (t_90080b0e): the call is now a
   real bridge manifest, not a display-only stub. The manifest owns the WIRE
   SHAPE (the exact body fields + the response field names); the server leg at
   `/api/worldlabs-generate/route.ts` owns the LONG-RUN slice (submit → poll →
   resume-by-operationId, which can run ~330 s and must survive a page reload
   without re-billing). Route imports the two pure helpers exported below so
   there is exactly ONE copy of the body/parse rules.

   Verified API facts (handoff §5, real runs 2026-10-31):
   - Base `https://api.worldlabs.ai/marble/v1`; header `WLT-Api-Key: <key>`.
   - POST /worlds:generate { display_name, model:'marble-1.1', world_prompt }
       1 image  → world_prompt.type 'image',       image_prompt    {source:'data_base64'|'uri', …}
       2–4 imgs → world_prompt.type 'multi-image', multi_image_prompt[{azimuth, content:{source:'data_base64', data_base64, extension}}]
       → { operation_id, done, response? }
   - GET  /operations/{id} → poll until done:true (~330 s) → response.world_id
   - GET  /worlds/{world_id} → the FINISHED world. Field is `world_id` (NOT `id`).
       world_marble_url = https://marble.worldlabs.ai/world/<id>   (singular "world")
       assets.caption, assets.thumbnail_url
       assets.splats.spz_urls{500k,100k,full_res}
       assets.splats.semantics_metadata{metric_scale_factor, ground_plane_offset}
       assets.mesh.collider_mesh_url
       assets.imagery.pano_url
   - GET  /credits → { remaining_credits:N }. 1,600 credits ≈ $1.28 per marble-1.1 world.

   Cost is metered per-world on World Labs' side (not per-second/per-MP), so the
   cost estimate reports the published point cost in USD; the route returns the
   REAL credits-before/after so Settings→Usage can show the true spend.

   NODE-SAFE: registry.ts is imported by client components (SettingsPanel), so
   this manifest imports nothing Node-only (no sharp/fs/child_process/process.env).
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
} from '../types';

export const WORLDLABS_BASE = 'https://api.worldlabs.ai/marble/v1';
export const WORLDLABS_MODEL = 'marble-1.1';

/** Published cost of one marble-1.1 world in USD. Source: docs.worldlabs.ai/api/pricing
 *  (fetched 2026-11-05) — World generation is 1,500 credits; a multi-image/video pano
 *  generation step adds up to 100 more (1,600 total, the worst case we meter guests
 *  at). API rate is $1.00 per 1,250 credits → 1,600 × (1/1250) = $1.28. */
export const WORLDLABS_USD_PER_WORLD = 1.28;

/** One location photo plus the compass direction its camera faced, in degrees. */
export interface WorldLabsImage {
    /** Camera heading in degrees (0 = the reference/photo-A view, 180 = reverse). */
    azimuth: number;
    /** data: URI (base64) or a public https URL. blob: is rejected loudly. */
    dataUrl: string;
}

/** The `world_prompt.content` object World Labs accepts for inline base64. */
export interface WorldLabsImageContent {
    source: 'data_base64' | 'uri';
    data_base64?: string;
    uri?: string;
    extension?: string;
}

// ─── Pure body builder (ONE copy — route imports this) ───

/** Sniff a file extension from a data: URI / URL. Defaults to jpg. */
export function worldLabsExtension(dataUrl: string): string {
    if (dataUrl.startsWith('data:')) {
        const mime = dataUrl.slice(5, dataUrl.indexOf(';') === -1 ? undefined : dataUrl.indexOf(';'));
        if (mime.includes('png')) return 'png';
        if (mime.includes('webp')) return 'webp';
        if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
    }
    return 'jpg';
}

/**
 * Turn ONE image field (data: URI or https URL) into the World Labs content
 * object. Throws LOUDLY on a blob: URL — that URL only exists inside the tab
 * that minted it, so World Labs can never fetch it.
 */
export function worldLabsContent(dataUrl: string): WorldLabsImageContent {
    if (dataUrl.startsWith('blob:')) {
        throw new Error('World Labs cannot fetch a blob: URL — send a data: URI or a public https URL.');
    }
    if (dataUrl.startsWith('data:')) {
        const comma = dataUrl.indexOf(',');
        if (comma === -1) throw new Error('World Labs image is a malformed data: URI (no comma).');
        return {
            source: 'data_base64',
            data_base64: dataUrl.slice(comma + 1),
            extension: worldLabsExtension(dataUrl),
        };
    }
    return { source: 'uri', uri: dataUrl };
}

/**
 * Build the `world_prompt` object exactly as verified in handoff §5.
 * - 1 image  → type 'image' (single-image path, as the app shipped before)
 * - 2–4 imgs → type 'multi-image' (each image carries its azimuth)
 * 0 images with a text prompt → type 'text'.
 * Throws loudly for >4 images or 0 images + no text.
 */
export function buildWorldLabsPrompt(
    images: WorldLabsImage[],
    textPrompt?: string,
): Record<string, unknown> {
    const text = textPrompt?.trim() || undefined;

    if (images.length === 0) {
        if (!text) throw new Error('World Labs needs at least one photo or a text prompt.');
        return { type: 'text', text_prompt: text };
    }
    if (images.length > 4) {
        throw new Error(`World Labs accepts at most 4 photos — got ${images.length}.`);
    }
    if (images.length === 1) {
        return {
            type: 'image',
            image_prompt: worldLabsContent(images[0].dataUrl),
            text_prompt: text,
        };
    }
    return {
        type: 'multi-image',
        multi_image_prompt: images.map(img => ({
            azimuth: img.azimuth,
            content: worldLabsContent(img.dataUrl),
        })),
        text_prompt: text,
    };
}

// ─── Response parsing ───

export interface WorldLabsWorld {
    world_id: string;
    world_marble_url?: string;
    caption?: string;
    thumbnail_url?: string;
    spz_urls?: { '500k'?: string; '100k'?: string; full_res?: string; [k: string]: string | undefined };
    metric_scale_factor?: number;
    ground_plane_offset?: number;
    collider_mesh_url?: string;
    pano_url?: string;
}

/** The canonical world page URL — singular `/world/<id>` (NOT `/worlds/`). */
export function worldLabsPageUrl(worldId: string): string {
    return `https://marble.worldlabs.ai/world/${worldId}`;
}

/**
 * Normalize the raw `GET /worlds/{id}` payload into our flat shape. The API
 * nests these under `assets.{splats,mesh,imagery}` but real responses have
 * drifted (flat vs nested), so read BOTH — never a guess, just the first
 * present value. Missing fields stay undefined; the caller decides loudness.
 */
export function parseWorldLabsWorld(raw: unknown): WorldLabsWorld {
    const r = (raw ?? {}) as Record<string, unknown>;
    const assets = (r.assets ?? {}) as Record<string, unknown>;
    const splats = (assets.splats ?? r.splats ?? {}) as Record<string, unknown>;
    const mesh = (assets.mesh ?? r.mesh ?? {}) as Record<string, unknown>;
    const imagery = (assets.imagery ?? r.imagery ?? {}) as Record<string, unknown>;
    const semantics = (splats.semantics_metadata ?? r.semantics_metadata ?? {}) as Record<string, unknown>;

    const worldId = (r.world_id ?? r.id) as string | undefined;
    if (!worldId) {
        throw new Error('World Labs world response has no world_id — refusing to guess.');
    }

    const num = (v: unknown): number | undefined =>
        typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : undefined;

    return {
        world_id: worldId,
        world_marble_url: (r.world_marble_url ?? r.world_url) as string | undefined,
        caption: (assets.caption ?? r.caption) as string | undefined,
        thumbnail_url: (assets.thumbnail_url ?? r.thumbnail_url) as string | undefined,
        spz_urls: (splats.spz_urls ?? r.spz_urls) as WorldLabsWorld['spz_urls'],
        metric_scale_factor: num(semantics.metric_scale_factor),
        ground_plane_offset: num(semantics.ground_plane_offset),
        collider_mesh_url: (mesh.collider_mesh_url ?? r.collider_mesh_url) as string | undefined,
        pano_url: (imagery.pano_url ?? r.pano_url) as string | undefined,
    };
}

/** Prefer a mid-res splat for viewer speed; fall back to whatever exists. */
export function pickWorldLabsSpzUrl(spzUrls: WorldLabsWorld['spz_urls']): string | undefined {
    if (!spzUrls) return undefined;
    return spzUrls['500k'] || spzUrls.full_res || spzUrls['100k'] || Object.values(spzUrls).find(Boolean);
}

// ─── Key validation / credits probe ───

export interface WorldLabsKeyCheck {
    ok: boolean;
    remainingCredits?: number;
    reason?: string;
}

/**
 * `checkWorldLabsKey(key)` — a tiny probe the Settings key field calls on paste.
 * Returns `{ok:true, remainingCredits}` or a LOUD `{ok:false, reason}` (never a
 * silent success). BYOK: the key is passed in and used only for this one call —
 * never read from process.env, never logged.
 */
export async function checkWorldLabsKey(key: string): Promise<WorldLabsKeyCheck> {
    if (!key || key.trim().length < 8) return { ok: false, reason: 'Key too short' };
    try {
        const res = await fetch(`${WORLDLABS_BASE}/credits`, {
            headers: { 'WLT-Api-Key': key.trim() },
        });
        if (res.status === 401 || res.status === 403) {
            return { ok: false, reason: 'World Labs rejected this key (401/403). Check it in Settings → World Labs.' };
        }
        if (!res.ok) {
            return { ok: false, reason: `World Labs credits check failed: HTTP ${res.status}` };
        }
        const data = await res.json() as { remaining_credits?: number };
        return { ok: true, remainingCredits: data.remaining_credits };
    } catch (err) {
        return { ok: false, reason: `Could not reach World Labs: ${err instanceof Error ? err.message : String(err)}` };
    }
}

async function validateWorldLabsKey(key: string): Promise<ValidationResult> {
    const check = await checkWorldLabsKey(key);
    if (!check.ok) return { ok: false, reason: check.reason };
    return { ok: true };
}

// ─── Error Mapping ───

export function mapWorldLabsError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'World Labs API key is invalid or expired. Check Settings → World Labs.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'World Labs rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Not enough World Labs credits to build this world. Top up at worldlabs.ai.', retryable: false };
    if (status === 413 || b.includes('too large') || b.includes('payload')) return { category: 'payload_too_large', userMessage: 'Photo payload too large for World Labs. Send fewer or smaller photos.', retryable: false };
    if (status === 400 || status === 422) return { category: 'invalid_request', userMessage: `World Labs rejected the request (${status}): ${(body || 'invalid input').slice(0, 200)}`, retryable: false };
    return { category: 'unknown', userMessage: `World Labs error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

// ─── The Manifest ───
export const worldLabsManifest: ProviderManifest = {
    id: 'world-labs',
    name: 'World Labs · Marble',
    organization: 'World Labs',
    description: 'Marble — rebuild one or more location photos (each with a camera direction) into a navigable 3D world: splat, 360° pano, collider mesh, and metric scale.',
    billingUrl: 'https://www.worldlabs.ai',
    brandColor: 'hsl(200, 60%, 50%)',

    capabilities: ['3d-world'],
    priority: 1,

    resolutions: [],
    wireVerified: true, // live-verified 2026-10-31 (handoff §5, real Marble runs)

    auth: {
        type: 'apiKey',
        envVar: 'WORLDLABS_API_KEY',
        clientField: 'worldlabsKey',
        signupUrl: 'https://www.worldlabs.ai',
        validate: validateWorldLabsKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'WLT-Api-Key': key, 'Content-Type': 'application/json' },
        }),
    },

    models: [
        {
            id: 'marble-1.1',
            name: 'Marble 1.1',
            sourceUrl: 'https://docs.worldlabs.ai/api/models.md',
            checkedAt: '2026-11-24',
            costPerUnit: WORLDLABS_USD_PER_WORLD,
            unit: 'per-generation',
            supportedFeatures: ['single-image', 'multi-image', 'text-only'],
        },
    ],

    // Request: POST /worlds:generate { display_name, model, world_prompt }.
    // The prompt is carried on the request via `providerOptions.worldPrompt`
    // (already built by buildWorldLabsPrompt) — this transformer is the bridge's
    // canonical view of the body; the route builds the same body from the SAME
    // helper, so the two can never drift.
    requestTransformer: (req: GenerationRequest) => {
        const opts = (req.providerOptions ?? {}) as Record<string, unknown>;
        const worldPrompt = (opts.worldPrompt as Record<string, unknown>) ?? { type: 'text', text_prompt: req.prompt };
        return {
            url: `${WORLDLABS_BASE}/worlds:generate`,
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                model: WORLDLABS_MODEL,
                display_name: (opts.displayName as string) || 'Story Town world',
                world_prompt: worldPrompt,
            },
        };
    },

    // Response: the finished world object (world_id + assets).
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const world = parseWorldLabsWorld(raw);
        const spzUrl = pickWorldLabsSpzUrl(world.spz_urls);
        return {
            provider: 'world-labs',
            capability: req.capability,
            outputUrl: world.world_marble_url || worldLabsPageUrl(world.world_id),
            cdnUrl: spzUrl,
            cost: WORLDLABS_USD_PER_WORLD,
            metadata: {
                model: WORLDLABS_MODEL,
                worldId: world.world_id,
                worldUrl: world.world_marble_url || worldLabsPageUrl(world.world_id),
                worldStatus: 'ready',
                spzUrl,
                spzUrls: world.spz_urls,
                colliderUrl: world.collider_mesh_url,
                panoUrl: world.pano_url,
                metricScaleFactor: world.metric_scale_factor,
                groundPlaneOffset: world.ground_plane_offset,
                caption: world.caption,
            },
        };
    },

    responseType: 'json',

    costEstimator: (): CostEstimate => ({ min: WORLDLABS_USD_PER_WORLD, max: WORLDLABS_USD_PER_WORLD, unit: 'per world' }),

    errorMapper: mapWorldLabsError,
};
