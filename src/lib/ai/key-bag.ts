/* ─── Story Town — API Key Bag ─── */
/* Request-scoped API key resolution for provider routers. */

import { encodeComfyKey } from '@/lib/studio-bridge/comfy-auth';

/**
 * KeyBag maps env-var names to values.
 * Provider keys come ONLY from the user (per-request, via localStorage → providerKeys).
 * The server NEVER supplies provider keys from process.env (BYOK invariant).
 * OUR infrastructure vars (COMFYUI_URL) may come from env.
 *
 * Convention: keys use the same names as the router apiKeyEnvVar fields
 * (e.g. 'GOOGLE_AI_API_KEY', 'FAL_KEY', 'RUNWAY_API_KEY').
 */
export type KeyBag = Record<string, string | undefined>;

/**
 * The canonical mapping from providerStore field names → env var names.
 * Must stay in sync with UserProviderConfig in providerStore.ts
 * and the apiKeyEnvVar fields in every router.
 */
export const CLIENT_KEY_TO_ENV: Record<string, string> = {
    openaiKey:      'OPENAI_API_KEY',
    siliconflowKey: 'SILICONFLOW_API_KEY',
    googleKey:      'GOOGLE_AI_API_KEY',
    anthropicKey:   'ANTHROPIC_API_KEY',
    klingKey:       'KLING_API_KEY',
    replicateKey:   'REPLICATE_API_TOKEN',
    falKey:         'FAL_KEY',
    bflKey:         'BFL_API_KEY',
    runwayKey:      'RUNWAY_API_KEY',
    elevenlabsKey:  'ELEVENLABS_API_KEY',
    minimaxKey:     'MINIMAX_API_KEY',
    stabilityKey:   'STABILITY_API_KEY',
    hedraKey:       'HEDRA_API_KEY',
    syncLabsKey:    'SYNC_LABS_API_KEY',
    akoolKey:       'AKOOL_API_KEY',
    sunoKey:        'SUNO_API_KEY',
    ltxDirectKey:   'LTX_DIRECT_API_KEY',
    lumaKey:        'LUMA_API_KEY',
    openrouterKey:  'OPENROUTER_API_KEY',
    // Higgsfield (t_ac988d43) — ONE pasted key from open.higgsfield.ai/api-keys
    // (older accounts hold KEY_ID:SECRET; the manifest sends either as-is).
    higgsfieldKey:  'HIGGSFIELD_API_KEY',
    // ── Reference libraries (free tiers) — Look Space browser ──
    tmdbKey:        'TMDB_API_KEY',      // The Movie Database — cinematic stills/backdrops
    pexelsKey:      'PEXELS_API_KEY',    // Pexels — photographic references
    // World Labs "Marble" — 3D world generation (Step Inside). Was missing, so the
    // key saved from Settings never reached the routers (t_11469acb).
    worldlabsKey:   'WORLDLABS_API_KEY',
    // Rented cloud GPU (Cloud GPU stage 1) — the one provider list is src/lib/cloud-gpu/providers.ts.
    runpodKey:      'RUNPOD_API_KEY',
};

/**
 * Returns true if a value looks like a masked/display key rather than a real
 * one — e.g. maskKey() in providerStore.ts produces "AIzaSyB...abcd" or a
 * bullet placeholder "••••••••". If this ever got saved back into the real
 * key field (stale UI bug, bad paste, copy of the masked display value), it
 * must never be sent to a provider — skip it so the manifest's own
 * MissingKeyError fires with a clear "add your key" message instead of a
 * confusing 400 from the provider.
 */
function looksMasked(val: string): boolean {
    return val.includes('...') || val.includes('…') || /[•]{4,}/.test(val);
}

/**
 * Build a KeyBag from a client-sent provider config object.
 *
 * BYOK INVARIANT (DIRECTIVE_BYOK_INVARIANT.md):
 *   Provider keys come ONLY from the user, per request. The server never supplies,
 *   substitutes, or falls back to a provider key on the user's behalf. The only
 *   secrets the server may hold are for OUR OWN infrastructure (Supabase, our DB).
 *
 * If no user key is present → the router throws MissingKeyError → "add your {provider} key."
 */
export function buildKeyBag(clientKeys?: Record<string, string | undefined>): KeyBag {
    const bag: KeyBag = {};

    // ── Provider keys — USER-ONLY, from client providerKeys overlay ──
    // NO env baseline. No process.env fallback. BYOK non-negotiable.
    if (clientKeys) {
        for (const [clientField, envName] of Object.entries(CLIENT_KEY_TO_ENV)) {
            const raw = clientKeys[clientField];
            if (!raw) continue;
            // Trim stray whitespace/newlines (the #1 suspected cause of a valid
            // key failing after being copy-pasted into the Settings input — see
            // t_e1f2cad0). Skip anything that looks like a masked display value
            // rather than the real key (see looksMasked above).
            const val = raw.trim();
            if (val.length === 0) continue;
            if (looksMasked(val)) {
                console.warn(`[key-bag] "${clientField}" looks masked (contains "..." or "•") — skipping. Re-save the real key in Settings.`);
                continue;
            }
            bag[envName] = val;
        }
        // ── ComfyUI (local, priority-0, $0) — gate behind EXPLICIT local selection ──
        // ComfyUI wins on priority 0, so the MERE PRESENCE of COMFYUI_URL must NOT
        // silently beat an explicit cloud pick (e.g. the 'Google' pill). A bare
        // process.env.COMFYUI_URL with no user opt-in used to make comfyui a priority-0
        // provider for text-to-image and quietly outrank the user's chosen cloud
        // provider. We now wire COMFYUI_URL ONLY when the user explicitly opted into
        // local ComfyUI:
        //   • Settings → comfyUrl set (points at THEIR machine, Directive #68), OR
        //   • comfyEnabled === 'true' (the Local toggle) — env value if set, else localhost.
        // Without an explicit opt-in, COMFYUI_URL is left unset so cloud picks win.
        if (clientKeys.comfyUrl && clientKeys.comfyUrl.length > 0) {
            bag['COMFYUI_URL'] = encodeComfyKey(clientKeys.comfyUrl, clientKeys.comfyToken);
        } else if (clientKeys.comfyEnabled === 'true') {
            bag['COMFYUI_URL'] = encodeComfyKey(process.env.COMFYUI_URL || 'http://localhost:8188', clientKeys.comfyToken);
        }
        // Special: local Assistant Director — Ollama server URL (Settings → ollamaBaseUrl).
        // Local infra, not a provider secret; enabled only when localAiEnabled is on.
        if (clientKeys.localAiEnabled === 'true') {
            bag['OLLAMA_BASE_URL'] = (clientKeys.ollamaBaseUrl && clientKeys.ollamaBaseUrl.length > 0)
                ? clientKeys.ollamaBaseUrl
                : 'http://localhost:11434';
        }
    }

    return bag;
}

/**
 * Resolve a single key from the bag.
 * Routers call this instead of process.env directly.
 */
export function resolveKey(bag: KeyBag, envVarName: string): string | undefined {
    return bag[envVarName];
}

/**
 * Extract client keys from a Next.js request body.
 * Expects the body to have a `providerKeys` field with the client-side key object.
 * Returns a KeyBag ready for router use.
 */
export function keyBagFromRequest(body: Record<string, unknown>): KeyBag {
    const clientKeys = body.providerKeys as Record<string, string | undefined> | undefined;
    return buildKeyBag(clientKeys);
}
