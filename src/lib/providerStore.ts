/* ─── Story Town — Provider Config Store ─── */
/* Stores user-supplied API keys + preferred cloud provider in localStorage */

import { scopedKey, getUserId } from '@/lib/user-storage';
import { getCachedGuestPassStatus, GUEST_PASS_PLACEHOLDER } from '@/lib/guest-pass-client';
import { GUEST_PROVIDERS } from '@/lib/guest-pass-providers';

const STORAGE_KEY_RAW = 'storytown-providers';

export interface UserProviderConfig {
    openaiKey?: string;
    siliconflowKey?: string;
    googleKey?: string;
    anthropicKey?: string;  // Anthropic API key — Claude (writing)
    klingKey?: string;  // Kling API: "accessKey:secretKey" format
    replicateKey?: string;  // Replicate API token
    falKey?: string;   // fal.ai API key (location angles, LTX Video, LivePortrait, upscaling)
    bflKey?: string;   // BFL API key — Flux Kontext (character consistency)
    // ── New provider keys (Router Sprint) ──
    runwayKey?: string;      // Runway API key — Gen-4 video, Act-Two perf transfer
    elevenlabsKey?: string;  // ElevenLabs API key — TTS, voice clone, SFX
    minimaxKey?: string;     // MiniMax API key — TTS
    stabilityKey?: string;   // Stability AI API key — audio, music, SFX
    hedraKey?: string;       // Hedra API key — lip-sync (Omnia / Char-3)
    syncLabsKey?: string;    // Sync Labs API key — lip-sync (lipsync-2)
    akoolKey?: string;       // Akool API key — character swap / perf transfer
    sunoKey?: string;        // Suno API key (3rd-party wrapper) — music generation
    comfyEnabled?: boolean;  // enable local ComfyUI generation
    comfyUrl?: string;       // user's own ComfyUI server URL (Directive #68) — e.g. http://my-gpu.tailnet.ts.net:8188
    comfyToken?: string;     // optional bearer token for a remote/public ComfyUI (t_e4209a44) — REQUIRED once comfyUrl is a
                              // public https address (not localhost/*.ts.net); sent as Authorization: Bearer <token>
    /** Saved ComfyUI machines (2026-10-18): your own render box + a rented cloud GPU. comfyUrl/comfyToken above are
     *  ALWAYS the one in use (every render path reads only those); selectComfyMachine swaps a saved one in. */
    comfyMachines?: Partial<Record<ComfyMachineId, ComfyMachine>>;
    /** Which saved machine is in use. Missing = 'local' (older configs). */
    comfyActive?: ComfyMachineId;
    worldlabsKey?: string;   // World Labs Marble API key — 3D world generation for locations
    ltxDirectKey?: string;   // LTX Video direct API key (api.ltx.io) — ltx-2-5-pro/fast I2V, no extend on 2.5
    openrouterKey?: string;  // OpenRouter API key — LLM gateway (Llama, DeepSeek, Qwen, Mistral)
    higgsfieldKey?: string;  // Higgsfield API key — Soul 2 (image), Cinema Studio 4.0 (video), Genjutsu (motion transfer)
    lumaKey?: string;        // Luma Agents API key — Ray 3.2 video_edit (performance reimagination)
    tmdbKey?: string;        // TMDB API key (free) — cinematic movie stills/backdrops for the Look Space reference browser
    pexelsKey?: string;      // Pexels API key (free) — photographic references for the Look Space reference browser
    runpodKey?: string;      // RunPod API key — rent a cloud GPU for LTX (src/lib/cloud-gpu/providers.ts)
    /** Name of the RunPod Secret holding the user's Hugging Face token (default 'hf_token'). Not a key — the token stays at RunPod. */
    runpodHfSecret?: string;
    runpodDiskGb?: number;
    gpuStuckMin?: number;    // GPU activity: "Seems stuck" after this many minutes with no progress (default 5; job-status.ts DEFAULT_STUCK_MIN)   // Cloud GPU rent: container disk in GB (default/min in src/lib/cloud-gpu/providers.ts)
    /** Last-selected Muybridge video provider id — persists the choice across navigation. */
    videoProvider?: string;
    preferredCloud: 'nano-banana' | 'openai' | 'siliconflow' | 'google' | 'kling' | 'replicate';
    /**
     * Tier-aware model fallback: detected tier for the Google key.
     * 'free' = billing-403 was hit, free models in use.
     * 'paid' = preferred model succeeded.
     * undefined = not yet detected.
     * Stored with a timestamp so it self-heals (re-probed after expiry).
     */
    googleKeyTier?: 'free' | 'paid';
    googleKeyTierDetectedAt?: number;  // Date.now() when tier was last detected
    // ── Local Assistant Director (free, no API key) ──
    localAiEnabled?: boolean;   // run the AD on a local Ollama model
    ollamaBaseUrl?: string;     // local Ollama server URL (default http://localhost:11434)
    localAiModel?: string;      // local model tag, e.g. 'hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M'
}

export type ComfyMachineId = 'local' | 'cloud';
export interface ComfyMachine { url?: string; token?: string }
export const COMFY_MACHINE_LABEL: Record<ComfyMachineId, string> = { local: 'Render box', cloud: 'Cloud GPU' };

/** Both saved machines. Older configs only had comfyUrl/comfyToken — that becomes the active machine (normally 'local'). */
export function getComfyMachines(cfg: UserProviderConfig): Record<ComfyMachineId, ComfyMachine> {
    const active = cfg.comfyActive ?? 'local';
    const saved = cfg.comfyMachines ?? {};
    const out: Record<ComfyMachineId, ComfyMachine> = { local: { ...saved.local }, cloud: { ...saved.cloud } };
    if (!saved[active] && (cfg.comfyUrl || cfg.comfyToken)) out[active] = { url: cfg.comfyUrl, token: cfg.comfyToken };
    return out;
}

/** The saved machine (render box or cloud GPU) a link/address belongs to — same origin as its saved url.
 *  Used to put the RIGHT token back on a call after a reload (the token is never saved with project data). Pure. */
export function comfyMachineFor(cfg: UserProviderConfig, url: string): ComfyMachine | undefined {
    const origin = (u?: string) => { try { return u ? new URL(u).origin : ''; } catch { return ''; } };
    const want = origin(url);
    if (!want) return undefined;
    return Object.values(getComfyMachines(cfg)).find(m => origin(m.url) === want);
}

/** Switch to a saved machine: it becomes comfyUrl/comfyToken, which every render path reads. Pure. */
export function selectComfyMachine(cfg: UserProviderConfig, id: ComfyMachineId): UserProviderConfig {
    const machines = getComfyMachines(cfg);
    const m = machines[id];
    return { ...cfg, comfyMachines: machines, comfyActive: id, comfyUrl: m.url || undefined, comfyToken: m.token || undefined };
}

/** Edit one saved machine's address/token. If it's the one in use, the live comfyUrl/comfyToken follow. Pure. */
export function setComfyMachine(cfg: UserProviderConfig, id: ComfyMachineId, patch: ComfyMachine): UserProviderConfig {
    const machines = getComfyMachines(cfg);
    const m: ComfyMachine = { ...machines[id], ...patch };
    if (!m.url) delete m.url;
    if (!m.token) delete m.token;
    const next: UserProviderConfig = { ...cfg, comfyMachines: { ...machines, [id]: m } };
    if ((cfg.comfyActive ?? 'local') === id) { next.comfyUrl = m.url; next.comfyToken = m.token; }
    return next;
}

const DEFAULT_CONFIG: UserProviderConfig = {
    preferredCloud: 'nano-banana',
    comfyEnabled: false,
};

/** KEY-G1d Part A: derived from the ONE provider list (guest-pass-providers.ts) —
 *  provider name (from GET /api/guest-pass's `providers`) → the UserProviderConfig
 *  field getProviderConfig() overlays the guest-pass placeholder onto. ONE place decides this —
 *  every one of the ~63 "do I have a key?" checks elsewhere reads through getProviderConfig(). */
const GUEST_PROVIDER_TO_CONFIG_FIELD: Partial<Record<string, keyof UserProviderConfig>> = Object.fromEntries(
    GUEST_PROVIDERS.map((p) => [p.id, p.field as keyof UserProviderConfig]),
);

export function getProviderConfig(): UserProviderConfig {
    if (typeof window === 'undefined') return DEFAULT_CONFIG;
    let cfg: UserProviderConfig;
    try {
        const raw = localStorage.getItem(scopedKey(STORAGE_KEY_RAW));
        cfg = raw ? { ...DEFAULT_CONFIG, ...JSON.parse(raw) } : { ...DEFAULT_CONFIG };
    } catch {
        cfg = { ...DEFAULT_CONFIG };
    }

    // KEY-G1c B2: a guest must NEVER be told to "add a key" — StoryTown already holds one on
    // their behalf. Overlay the placeholder on each field the guest pass covers; the server
    // (guest-pass.ts resolveKeyBag/resolveLLMKeyBag) ignores whatever the browser sends for a
    // guest anyway, so the placeholder never reaches a real provider call. A non-guest's config
    // is untouched — `providers` is only ever non-empty when `guest` is true.
    const guestStatus = getCachedGuestPassStatus();
    if (guestStatus.guest) {
        for (const name of guestStatus.providers ?? []) {
            const field = GUEST_PROVIDER_TO_CONFIG_FIELD[name];
            if (field) (cfg as unknown as Record<string, unknown>)[field] = GUEST_PASS_PLACEHOLDER;
        }
    }
    return cfg;
}

export function saveProviderConfig(config: UserProviderConfig): void {
    if (typeof window === 'undefined') return;
    // Keys belong to a signed-in account only. Signed out (scope 'anon', e.g. mid sign-out) a save
    // would park someone's keys where the next person could get them — refuse, loudly.
    if (getUserId() === 'anon') {
        console.error('[providerStore] Not saving keys while signed out (they would not belong to anyone).');
        return;
    }
    // KEY-G1c B2: the guest-pass placeholder is an OVERLAY getProviderConfig() re-applies on every
    // read — it must never be persisted (saving it would write a fake "key" that looks real on the
    // next read even after the guest pass is revoked). Strip it from every field before writing.
    const stripped: UserProviderConfig = { ...config };
    for (const field of Object.values(GUEST_PROVIDER_TO_CONFIG_FIELD)) {
        if (!field) continue;
        if ((stripped as unknown as Record<string, unknown>)[field] === GUEST_PASS_PLACEHOLDER) {
            delete (stripped as unknown as Record<string, unknown>)[field];
        }
    }
    try {
        localStorage.setItem(scopedKey(STORAGE_KEY_RAW), JSON.stringify(stripped));
        // Notify same-tab listeners (the native 'storage' event only fires in OTHER tabs)
        window.dispatchEvent(new CustomEvent('provider-keys-changed'));
    } catch { /* quota exceeded */ }
}

/** Mask an API key for display: "sk-proj...BEQA" */
export function maskKey(key: string): string {
    if (!key || key.length < 12) return key ? '••••••••' : '';
    return `${key.slice(0, 7)}...${key.slice(-4)}`;
}

/**
 * BYOK — Resolve the user's API key for a given provider ID.
 * Returns undefined if the user hasn't set a key for this provider.
 * 
 * The returned key should be sent in the POST body to API routes
 * as `userApiKey`. The server uses it for the actual API call,
 * falling back to process.env only if not provided.
 */
export function getUserApiKey(providerId: string | null): string | undefined {
    if (!providerId) return undefined;
    const cfg = getProviderConfig();
    
    const keyMap: Record<string, string | undefined> = {
        'nano-banana':    cfg.googleKey,
        'google':         cfg.googleKey,
        'fal-nano-banana':     cfg.falKey,
        'openai':         cfg.openaiKey,
        'siliconflow':    cfg.siliconflowKey,
        'kling':          cfg.klingKey,
        'replicate':      cfg.replicateKey,
        'wan-replicate':  cfg.replicateKey,
        'flux-kontext':   cfg.bflKey,
        'comfyui':        undefined,  // local — no key needed
        // ── Multi-domain providers ──
        'runway':         cfg.runwayKey,
        'elevenlabs':     cfg.elevenlabsKey,
        'minimax':        cfg.minimaxKey,
        'stability':      cfg.stabilityKey,
        'hedra':          cfg.hedraKey,
        'sync-labs':      cfg.syncLabsKey,
        'akool':          cfg.akoolKey,
        'suno':           cfg.sunoKey,
        'worldlabs':      cfg.worldlabsKey,
        'ltx-direct':     cfg.ltxDirectKey,
        'openrouter-llm': cfg.openrouterKey,
        'openrouter':     cfg.openrouterKey,
        'fal-llm':        cfg.falKey,
        'openrouter-image': cfg.openrouterKey,
        'openrouter-video': cfg.openrouterKey,
        'luma-ray':       cfg.lumaKey,
    };
    
    return keyMap[providerId] || undefined;
}

// ═══════════════════════════════════════════════════════════════
// ▸ TIER MEMORY — Self-healing Google key tier detection
// ═══════════════════════════════════════════════════════════════

/** How long a 'free' tier hint stays valid before re-probing (4 hours). */
const TIER_EXPIRY_MS = 4 * 60 * 60 * 1000;

/** Get the current Google key tier, respecting the expiry window. */
export function getGoogleKeyTier(): 'free' | 'paid' | 'unknown' {
    const cfg = getProviderConfig();
    if (!cfg.googleKeyTier || !cfg.googleKeyTierDetectedAt) return 'unknown';
    // Self-heal: treat 'free' as an expiring hint, not a verdict.
    // A user who enables billing doesn't change the key — so if we
    // cached 'free' permanently, they'd be stuck on free models forever.
    if (cfg.googleKeyTier === 'free') {
        const age = Date.now() - cfg.googleKeyTierDetectedAt;
        if (age > TIER_EXPIRY_MS) return 'unknown';  // expired → re-probe
    }
    return cfg.googleKeyTier;
}

/** Set the detected tier (called by the tier-fallback helper via onTierDetected). */
export function setGoogleKeyTier(tier: 'free' | 'paid'): void {
    const cfg = getProviderConfig();
    cfg.googleKeyTier = tier;
    cfg.googleKeyTierDetectedAt = Date.now();
    saveProviderConfig(cfg);
    window.dispatchEvent(new CustomEvent('google-tier-changed', { detail: { tier } }));
}

/** Force re-probe (called by "I enabled billing — recheck" button). */
export function resetGoogleTier(): void {
    const cfg = getProviderConfig();
    delete cfg.googleKeyTier;
    delete cfg.googleKeyTierDetectedAt;
    saveProviderConfig(cfg);
    window.dispatchEvent(new CustomEvent('google-tier-changed', { detail: { tier: 'unknown' } }));
}
