/* ═══════════════════════════════════════════════════════════════
   Story Town — Performance Transfer ENGINE SELECTION (client-safe)

   WHY THIS FILE EXISTS (t_d84aaa97 — urgent blank-app fix):
   `pickPerfTransferProvider` is the perf router's ONE selection rule, but it
   used to live in `perf-transfer-router.ts`, which STATICALLY imports node-only
   modules (`comfyui-loader` → 'child_process', provider-utils → 'fs'/'path').
   A dynamic `import()` in `ad-budget.ts` STILL bundles the whole module for the
   browser, so the client (AssistantDirectorOverlay → use-assistant-director →
   ad-executor → ad-budget) dragged 'fs/promises' + 'child_process' into the
   bundle and the app rendered BLANK ("Module not found: Can't resolve
   'fs/promises'").

   RULE: this file has NO node imports — no fs, no path, no child_process, no
   comfyui-loader. It carries ONLY the pure, browser-safe selection data
   (id → { capabilities, maxDuration, resolutions, priority, apiKeyEnvVar }) and
   the pure selection function. `perf-transfer-router.ts` imports the table +
   adds the `execute` functions (the node side); `ad-budget.ts` imports from
   HERE only, so the browser never sees a node module.

   ONE selection rule: both the router (`routePerfTransfer`) and the AD's price
   estimate call `pickPerfTransferProvider` — never a second copy.
   ═══════════════════════════════════════════════════════════════ */

import { KeyBag, resolveKey } from './key-bag';

// ─── Capability Types ───

export type PerfTransferCapability =
    | 'full-body-transfer'     // driving video + character image → full re-render
    | 'face-swap'              // source video + face image → face replacement only
    | 'expression-transfer';   // driving video + portrait → expression/pose only (lightweight)

/**
 * The PURE half of every perf-transfer engine: only what engine SELECTION needs
 * — never the wire code (that lives in the router, which is node-only).
 * `perf-transfer-router.ts` extends each row with its `execute` function; the
 * two halves are keyed by the SAME id, so they can't drift (the router asserts a
 * row exists for every executor and throws LOUDLY at load if one is missing).
 */
export interface PerfTransferProviderRow {
    capabilities: PerfTransferCapability[];
    maxDuration: number;
    resolutions: string[];
    priority: number;
    apiKeyEnvVar: string;
}

/**
 * The engine table (selection half). ONE copy of the id/capability/key data —
 * the router spreads the matching row's `execute` alongside it. Add an engine
 * here AND its `execute` in `perf-transfer-router.ts` (keyed by the same id).
 *
 * Priorities (lower wins): 1 = verified real performance engines (Luma Ray 3.2,
 * Higgsfield Genjutsu, MiniMax H3 Max Recast), then 2 Runway, 3 Kling, 4 Wan,
 * 5 LTX/Akool, 6 LivePortrait, 10 ComfyUI (local, $0, last resort).
 */
export const PERF_TRANSFER_PROVIDER_ROWS: Record<string, PerfTransferProviderRow> = {
    // t_4486dac8: Higgsfield Genjutsu — motion transfer. driving video = source;
    // characterImageUrl + referenceImageUrls = 1–8 references. 480p/720p/1080p.
    'higgsfield-genjutsu': {
        capabilities: ['full-body-transfer'],
        maxDuration: 30,
        resolutions: ['480p', '720p', '1080p'],
        priority: 1,                        // real full-body engine — alongside Luma
        apiKeyEnvVar: 'HIGGSFIELD_API_KEY', // BYOK: one pasted key from open.higgsfield.ai
    },
    // t_22926c81: retargeted from the retired 'google-veo' id to the live
    // 'google-omni' manifest. HONESTY FIX (DIRECTIVE_PERFORMANCE_REIMAGINATION):
    // Gemini Omni Flash has NO driving-video input — capabilities stay EMPTY so it
    // is never selected for full-body-transfer.
    'google-omni': {
        capabilities: [],
        maxDuration: 10,
        resolutions: ['720p', '1080p'],
        priority: 99,
        apiKeyEnvVar: 'GOOGLE_AI_API_KEY',
    },
    'luma-ray-edit': {
        capabilities: ['full-body-transfer'],
        maxDuration: 30,                 // Luma video_edit source cap = 30s
        resolutions: ['720p', '1080p'],  // also 540p; HDR needs 720p+
        priority: 1,                     // verified real performance engine
        apiKeyEnvVar: 'LUMA_API_KEY',    // BYOK: user's Luma Agents API key
    },
    'runway-act-two': {
        capabilities: ['full-body-transfer'],
        maxDuration: 30,
        resolutions: ['720p', '1080p'],
        priority: 2,
        apiKeyEnvVar: 'RUNWAY_API_KEY',
    },
    'kling-motion': {
        capabilities: ['full-body-transfer'],
        maxDuration: 10,
        resolutions: ['720p', '1080p'],
        priority: 3,
        apiKeyEnvVar: 'KLING_API_KEY',
    },
    'wan-animate-replace': {
        capabilities: ['full-body-transfer', 'face-swap'],
        maxDuration: 10,
        resolutions: ['480p', '720p'],
        priority: 4,
        apiKeyEnvVar: 'REPLICATE_API_TOKEN',
    },
    'akool-character-swap': {
        capabilities: ['full-body-transfer', 'face-swap'],
        maxDuration: 120,
        resolutions: ['480p', '720p', '1080p'],
        priority: 5,
        apiKeyEnvVar: 'AKOOL_API_KEY',
    },
    'liveportrait-fal': {
        capabilities: ['expression-transfer'],
        maxDuration: 30,
        resolutions: ['720p'],
        priority: 6,
        apiKeyEnvVar: 'FAL_KEY',
    },
    'ltx-control': {
        // LTX v2v via fal.ai. priority 5 (after Kling 3, before LivePortrait 6).
        capabilities: ['full-body-transfer'],
        maxDuration: 30,
        resolutions: ['720p', '1080p'],
        priority: 5,
        apiKeyEnvVar: 'FAL_KEY',         // fal.ai runner
    },
    // MiniMax H3 Max Recast (fal) — t_4f84858e. 768P|1080P, 5–30s source.
    'minimax-h3-max-recast': {
        capabilities: ['full-body-transfer', 'face-swap'],
        maxDuration: 30,
        resolutions: ['720p', '1080p'],
        priority: 1,   // real character-replacement engine, verified endpoint
        apiKeyEnvVar: 'FAL_KEY',
    },
    // Local ComfyUI — $0, priority 10 (last resort). Gate behind an explicit
    // COMFYUI_URL (see key-bag.ts); local providers are never key-gated.
    'comfyui': {
        capabilities: ['full-body-transfer', 'face-swap', 'expression-transfer'],
        maxDuration: 60,
        resolutions: ['480p', '720p', '1080p'],
        priority: 10,
        apiKeyEnvVar: 'COMFYUI_URL',
    },
};

/** The minimal request shape engine selection reads. */
export interface PerfTransferPickInput {
    capability: PerfTransferCapability;
    duration?: number;
    preferredProvider?: string;
}

/**
 * Which perf-transfer engine WOULD run for this request — the SAME filter +
 * priority order `routePerfTransfer` uses (key in bag → capability → duration →
 * priority), honouring a forced `preferredProvider`. Pure, no network, no work:
 * the AD's pre-run price estimate calls this so it prices the engine that will
 * really run (t_979c6bae — the gate used to say "no clear price" for a perf
 * transfer because nothing resolved its engine). Returns undefined when no
 * engine is available (no key / no capability) — callers must then treat the
 * price as unknown, never a guess.
 */
export function pickPerfTransferProvider(
    req: PerfTransferPickInput,
    keyBag?: KeyBag,
): string | undefined {
    const resolve = (envVar: string) => (keyBag ? resolveKey(keyBag, envVar) : undefined);
    const available = Object.entries(PERF_TRANSFER_PROVIDER_ROWS)
        .filter(([, p]) => resolve(p.apiKeyEnvVar)?.length)
        .filter(([, p]) => p.capabilities.includes(req.capability))
        .filter(([, p]) => (req.duration ?? 5) <= p.maxDuration)
        .sort(([, a], [, b]) => a.priority - b.priority);
    if (req.preferredProvider) {
        return available.some(([id]) => id === req.preferredProvider) ? req.preferredProvider : undefined;
    }
    return available[0]?.[0];
}
