/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Coming Soon Stubs

   Display-only manifests for planned providers. Each declares:
   - Identity (id, name, organization)
   - Capabilities (for correct grouping/coverage icons)
   - brandColor (for the badge)
   - signupUrl (optional — link before we integrate)
   - comingSoon: true

   No transformers, no pricing, no models. These are never routed,
   never selectable, and never accept keys. They render as muted
   "Coming Soon" entries in the Access tab for breadth display.

   When a provider graduates to active:
   1. Remove it from this file
   2. Create a full manifest in its own file
   3. Register it in registry.ts
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, GenerationResult, CostEstimate, MappedError, ValidationResult } from '../types';

// ─── Shared no-op implementations for required manifest fields ───
// comingSoon manifests are never routed, but TypeScript requires all fields.

const noopValidate = async (): Promise<ValidationResult> => ({ ok: false, reason: 'Coming soon' });
const noopInjectAuth = (url: string, headers: Record<string, string>) => ({ url, headers });
const noopTransformReq = (_req: GenerationRequest) => ({
    url: '', method: 'POST' as const, headers: {} as Record<string, string>,
    body: {} as Record<string, unknown>,
});
const noopTransformRes = (_raw: unknown, req: GenerationRequest): GenerationResult => ({
    provider: 'coming-soon', capability: req.capability, outputUrl: '', cost: 0,
});
const noopCostEstimator = (): CostEstimate => ({ min: 0, max: 0, unit: 'coming soon' });
const noopErrorMapper = (status: number): MappedError => ({
    category: 'unknown', userMessage: `Error ${status}`, retryable: false,
});
const noopAuth = {
    type: 'apiKey' as const, envVar: '', clientField: '',
    signupUrl: '', validate: noopValidate, injectAuth: noopInjectAuth,
};

// ─── Lip-Sync ───

export const hedraManifest: ProviderManifest = {
    id: 'hedra',
    name: 'Hedra',
    organization: 'Hedra',
    description: 'Character-1 — photorealistic talking head generation.',
    brandColor: 'hsl(160, 55%, 45%)',
    capabilities: ['lipsync'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    auth: { ...noopAuth, signupUrl: 'https://www.hedra.com', clientField: 'hedraKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};

export const syncLabsManifest: ProviderManifest = {
    id: 'sync-labs',
    name: 'Sync Labs',
    organization: 'Sync Labs',
    description: 'Real-time lip-sync for any face, any language.',
    brandColor: 'hsl(270, 55%, 55%)',
    capabilities: ['lipsync'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    auth: { ...noopAuth, signupUrl: 'https://synclabs.so', clientField: 'syncLabsKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};

// world-labs: PROMOTED out of this file 2026-10-31 (t_90080b0e) — Marble now has
// a real manifest at ./world-labs.ts (capability '3d-world', multi-image, credits).

// ─── Music / Audio ───

export const sunoManifest: ProviderManifest = {
    id: 'suno',
    name: 'Suno',
    organization: 'Suno',
    description: 'AI music generation — songs, instrumentals, jingles.',
    brandColor: 'hsl(340, 65%, 55%)',
    capabilities: ['music-generation'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    auth: { ...noopAuth, signupUrl: 'https://suno.com', clientField: 'sunoKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};

export const minimaxManifest: ProviderManifest = {
    id: 'minimax',
    name: 'MiniMax',
    organization: 'MiniMax',
    description: 'Music, speech, and sound-effect generation.',
    brandColor: 'hsl(45, 70%, 50%)',
    capabilities: ['music-generation', 'text-to-speech'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    auth: { ...noopAuth, signupUrl: 'https://www.minimax.io', clientField: 'minimaxKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};

export const stabilityManifest: ProviderManifest = {
    id: 'stability',
    name: 'Stability AI',
    organization: 'Stability AI',
    description: 'Stable Audio — music and sound-effect generation.',
    brandColor: 'hsl(260, 50%, 50%)',
    capabilities: ['music-generation', 'sound-effects'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    auth: { ...noopAuth, signupUrl: 'https://platform.stability.ai', clientField: 'stabilityKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};

// ─── Media Aggregators ───

export const wavespeedManifest: ProviderManifest = {
    id: 'wavespeed',
    name: 'WaveSpeed',
    organization: 'WaveSpeed',
    description: '300+ models — image, video, audio, and LLM through one API.',
    brandColor: 'hsl(190, 65%, 48%)',
    capabilities: ['text-to-image', 'text-to-video'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    aggregator: true,
    auth: { ...noopAuth, signupUrl: 'https://wavespeed.ai', clientField: 'wavespeedKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};

export const runwareManifest: ProviderManifest = {
    id: 'runware',
    name: 'Runware',
    organization: 'Runware',
    description: 'Budget inference — images from ~$0.0006, video from ~$0.14.',
    brandColor: 'hsl(15, 65%, 50%)',
    capabilities: ['text-to-image'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    aggregator: true,
    auth: { ...noopAuth, signupUrl: 'https://runware.ai', clientField: 'runwareKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};

export const pixazoManifest: ProviderManifest = {
    id: 'pixazo',
    name: 'Pixazo',
    organization: 'Pixazo',
    description: 'Unified visual API — image, video, audio, avatar, and lip-sync.',
    brandColor: 'hsl(300, 50%, 50%)',
    capabilities: ['text-to-image', 'text-to-video', 'lipsync'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    aggregator: true,
    auth: { ...noopAuth, signupUrl: 'https://pixazo.com', clientField: 'pixazoKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};

// higgsfield: promoted out of this file 2026-10-24 (t_ac988d43) — it now has a
// real manifest at ./higgsfield.ts (Soul 2 / Cinema Studio 4.0 / Genjutsu).

export const novitaManifest: ProviderManifest = {
    id: 'novita',
    name: 'Novita AI',
    organization: 'Novita AI',
    description: 'Media + LLM inference aggregator.',
    brandColor: 'hsl(175, 60%, 45%)',
    capabilities: ['text-to-image', 'text-to-video', 'llm-chat'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    aggregator: true,
    auth: { ...noopAuth, signupUrl: 'https://novita.ai', clientField: 'novitaKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};

export const freepikManifest: ProviderManifest = {
    id: 'freepik',
    name: 'Freepik',
    organization: 'Freepik',
    description: 'Media aggregator — evolved from stock into AI generation.',
    brandColor: 'hsl(200, 70%, 45%)',
    capabilities: ['text-to-image', 'text-to-video'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    aggregator: true,
    auth: { ...noopAuth, signupUrl: 'https://www.freepik.com', clientField: 'freepikKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};

// ─── Image (Flux Direct) ───

export const bflManifest: ProviderManifest = {
    id: 'bfl',
    name: 'BFL (Flux)',
    organization: 'Black Forest Labs',
    description: 'Flux Pro / Dev — direct from the model creator.',
    brandColor: 'hsl(140, 45%, 40%)',
    capabilities: ['text-to-image'],
    priority: 99,
    resolutions: [],
    wireVerified: false,
    comingSoon: true,
    auth: { ...noopAuth, signupUrl: 'https://api.bfl.ml', clientField: 'bflKey' },
    models: [],
    requestTransformer: noopTransformReq,
    responseTransformer: noopTransformRes,
    costEstimator: noopCostEstimator,
    errorMapper: noopErrorMapper,
};
