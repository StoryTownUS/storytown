/* ═══════════════════════════════════════════════════════════════
   reference-libraries.ts — Studio Bridge manifests for the Look
   Space reference browser.

   TMDB (film stills/backdrops/posters) + Pexels (photographs) are
   REFERENCE providers, not generators. They declare the
   'reference-search' capability so they render as first-class BYOK
   key cards in Settings and count toward "Reference Libraries"
   coverage — but the generation router never dispatches to them
   (no generator requests 'reference-search'). The actual search +
   image proxy lives in /api/look/references, which reads these keys
   from the same keyBag every other provider uses.

   Why these two and not Shotdeck/flim: the curated film-stills
   libraries have no public API by design — they don't own the films
   they index, so they legally can't relicense frames through an API.
   TMDB works because studios publish promotional imagery on purpose;
   Pexels is openly licensed. (Attribution shown in the browser UI.)
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest, GenerationRequest, GenerationResult,
    CostEstimate, MappedError, ValidationResult,
} from '../types';

// ── Reference providers are never routed for generation; these satisfy
//    the ProviderManifest shape without pretending to generate. ──
const refValidate = async (key: string): Promise<ValidationResult> =>
    key && key.length >= 8 ? { ok: true } : { ok: false, reason: 'Key too short' };
const refInjectAuth = (url: string, headers: Record<string, string>) => ({ url, headers });
const refTransformReq = (_req: GenerationRequest) => ({
    url: '', method: 'POST' as const, headers: {} as Record<string, string>, body: {} as Record<string, unknown>,
});
const refTransformRes = (_raw: unknown, req: GenerationRequest): GenerationResult => ({
    provider: 'reference-library', capability: req.capability, outputUrl: '', cost: 0,
});
const refCost = (): CostEstimate => ({ min: 0, max: 0, unit: 'free' });
const refError = (status: number): MappedError => ({
    category: 'unknown', userMessage: `Reference library error (${status})`, retryable: status >= 500,
});

export const tmdbManifest: ProviderManifest = {
    id: 'tmdb',
    name: 'TMDB',
    organization: 'TMDB',
    description: 'The Movie Database — cinematic film stills, backdrops & posters as visual references.',
    brandColor: 'hsl(200, 80%, 45%)',
    capabilities: ['reference-search'],
    priority: 99,
    resolutions: [],
    wireVerified: true,
    auth: {
        type: 'apiKey', envVar: 'TMDB_API_KEY', clientField: 'tmdbKey',
        signupUrl: 'https://www.themoviedb.org/settings/api',
        validate: refValidate, injectAuth: refInjectAuth,
    },
    models: [],
    requestTransformer: refTransformReq,
    responseTransformer: refTransformRes,
    costEstimator: refCost,
    errorMapper: refError,
};

export const pexelsManifest: ProviderManifest = {
    id: 'pexels',
    name: 'Pexels',
    organization: 'Pexels',
    description: 'Free photographic references — color, lighting, texture & mood boards.',
    brandColor: 'hsl(160, 60%, 42%)',
    capabilities: ['reference-search'],
    priority: 99,
    resolutions: [],
    wireVerified: true,
    auth: {
        type: 'apiKey', envVar: 'PEXELS_API_KEY', clientField: 'pexelsKey',
        signupUrl: 'https://www.pexels.com/api/new/',
        validate: refValidate, injectAuth: refInjectAuth,
    },
    models: [],
    requestTransformer: refTransformReq,
    responseTransformer: refTransformRes,
    costEstimator: refCost,
    errorMapper: refError,
};
