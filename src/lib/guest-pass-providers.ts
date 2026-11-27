/* ═══════════════════════════════════════════════════════════════
   guest-pass-providers — THE ONE provider list for the guest pass
   (KEY-G1d, Part A). Browser-safe: no server imports (no crypto, no
   supabase-js, no next/server) — this file is imported by BOTH client
   code (providerStore.ts, guest-pass-client.ts) and server code
   (studio-bridge/guest-pass.ts, observability/guests-actions.ts,
   the guests admin route).

   Every key Settings → Access offers (SettingsPanel.tsx ENV_TO_FIELD),
   plus OpenRouter, lives here ONCE. Before this file there were 4
   hand-kept lists (5 providers each, drifted); this is now the single
   source every one of them reads. Test (guest-pass.test.ts, "provider
   list parity"): every `env` here must match an entry in SettingsPanel's
   ENV_TO_FIELD — add a row here BEFORE/WHEN you add a key to Settings,
   or the parity test fails loudly instead of the guest list silently
   staying stale.

   `id`    — guest_keys.provider / GUEST_KEY_PROVIDERS id (lowercase, stable).
   `name`  — the maker's OWN name (shown in the Guests tab + the AD), e.g.
             "World Labs Marble", not "worldlabs".
   `env`   — the KeyBag env-var name (SAME string SettingsPanel's ENV_TO_FIELD
             uses, SAME string CLIENT_KEY_TO_ENV in key-bag.ts maps to).
   `field` — the providerStore UserProviderConfig field this key lives in.
   `llmField` — present ONLY for providers LLMKeyBag actually has a field for
             (src/lib/llm/llmTypes.ts `LLMKeyBag`) — openai/google/anthropic/
             openrouter/fal. Every other provider has no LLM-shaped door.
   ═══════════════════════════════════════════════════════════════ */

export interface GuestProviderDef {
    id: string;
    name: string;
    env: string;
    field: string;
    llmField?: 'openaiKey' | 'googleKey' | 'anthropicKey' | 'openrouterKey' | 'falKey';
}

export const GUEST_PROVIDERS: GuestProviderDef[] = [
    { id: 'openai', name: 'OpenAI', env: 'OPENAI_API_KEY', field: 'openaiKey', llmField: 'openaiKey' },
    { id: 'siliconflow', name: 'SiliconFlow', env: 'SILICONFLOW_API_KEY', field: 'siliconflowKey' },
    { id: 'google', name: 'Google', env: 'GOOGLE_AI_API_KEY', field: 'googleKey', llmField: 'googleKey' },
    { id: 'anthropic', name: 'Anthropic', env: 'ANTHROPIC_API_KEY', field: 'anthropicKey', llmField: 'anthropicKey' },
    { id: 'kling', name: 'Kling', env: 'KLING_API_KEY', field: 'klingKey' },
    { id: 'replicate', name: 'Replicate', env: 'REPLICATE_API_TOKEN', field: 'replicateKey' },
    { id: 'fal', name: 'fal.ai', env: 'FAL_KEY', field: 'falKey', llmField: 'falKey' },
    { id: 'bfl', name: 'Black Forest Labs', env: 'BFL_API_KEY', field: 'bflKey' },
    { id: 'runway', name: 'Runway', env: 'RUNWAY_API_KEY', field: 'runwayKey' },
    { id: 'elevenlabs', name: 'ElevenLabs', env: 'ELEVENLABS_API_KEY', field: 'elevenlabsKey' },
    { id: 'minimax', name: 'MiniMax', env: 'MINIMAX_API_KEY', field: 'minimaxKey' },
    { id: 'stability', name: 'Stability AI', env: 'STABILITY_API_KEY', field: 'stabilityKey' },
    { id: 'hedra', name: 'Hedra', env: 'HEDRA_API_KEY', field: 'hedraKey' },
    { id: 'syncLabs', name: 'Sync Labs', env: 'SYNC_LABS_API_KEY', field: 'syncLabsKey' },
    { id: 'akool', name: 'Akool', env: 'AKOOL_API_KEY', field: 'akoolKey' },
    { id: 'suno', name: 'Suno', env: 'SUNO_API_KEY', field: 'sunoKey' },
    { id: 'ltxDirect', name: 'LTX Video', env: 'LTX_DIRECT_API_KEY', field: 'ltxDirectKey' },
    { id: 'openrouter', name: 'OpenRouter', env: 'OPENROUTER_API_KEY', field: 'openrouterKey', llmField: 'openrouterKey' },
    { id: 'higgsfield', name: 'Higgsfield', env: 'HIGGSFIELD_API_KEY', field: 'higgsfieldKey' },
    { id: 'luma', name: 'Luma', env: 'LUMA_API_KEY', field: 'lumaKey' },
    { id: 'tmdb', name: 'TMDB', env: 'TMDB_API_KEY', field: 'tmdbKey' },
    { id: 'pexels', name: 'Pexels', env: 'PEXELS_API_KEY', field: 'pexelsKey' },
    // World Labs "Marble" — 3D world generation for locations (Step Inside).
    // Owner (2026-11-05): "the only thing missing is the World Labs Marble API".
    { id: 'worldlabs', name: 'World Labs Marble', env: 'WORLDLABS_API_KEY', field: 'worldlabsKey' },
];

export type GuestProviderId = (typeof GUEST_PROVIDERS)[number]['id'];

export const guestProviderById = (id: string): GuestProviderDef | undefined =>
    GUEST_PROVIDERS.find((p) => p.id === id);

/** True if `id` is a real guest-pass provider — guard before writing a guest_keys row. */
export const isGuestProviderId = (id: string): boolean => GUEST_PROVIDERS.some((p) => p.id === id);
