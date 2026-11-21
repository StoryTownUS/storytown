/* Settings window (Job 48) — the PURE rules behind the redesigned Settings.
   ───────────────────────────────────────────────────────────────
   No React, no stores. The UI (`components/settings/*`) calls these so the
   rules are tested on their own (`__tests__/settings-ui.test.ts`).

   What lives here:
   - plain capability words for a provider line ("Pictures · Video · Writing")
   - the key line's status (Not added / Added / Working / Didn't work)
   - the last key CHECK per key field — a small separate record, never the key
     itself (BYOK: the key bag is unchanged; we only remember "the key ending
     BEQA passed its check at 14:02")
   - key line order (added first, then the registry's order)
   - the remembered window size (drag the corner)
   - the local Assistant Director model list + "best fit for you" */

// ─── Plain capability words ───

/** Capability id → the plain word a filmmaker reads. Order of PLAIN_ORDER is the display order. */
const CAP_WORD: Record<string, string> = {
    'text-to-image': 'Pictures', 'image-edit': 'Pictures', 'character-composite': 'Pictures',
    'character-angle': 'Pictures', inpaint: 'Pictures', outpaint: 'Pictures', relight: 'Pictures',
    'instruct-edit': 'Pictures', 'remove-background': 'Pictures',
    upscale: 'Upscale',
    'text-to-video': 'Video', 'image-to-video': 'Video', 'video-to-video': 'Video',
    'video-conditioning': 'Video', 'extend-video': 'Video', 'motion-control': 'Video',
    'keyframed-start-end': 'Video', 'keyframed-multi': 'Video', 'audio-to-video': 'Video',
    'text-to-speech': 'Voice', 'voice-clone': 'Voice',
    'sound-effects': 'Sound', 'music-generation': 'Music',
    lipsync: 'Lip-sync', 'performance-transfer': 'Lip-sync',
    '3d-world': '3D World',
    'llm-chat': 'Writing', 'llm-vision': 'Writing',
    'reference-search': 'Reference',
};
const PLAIN_ORDER = ['Pictures', 'Video', 'Writing', 'Voice', 'Sound', 'Music', 'Lip-sync', 'Upscale', '3D World', 'Reference'];

/** Deduped plain words for a set of capability ids, in a fixed order. Unknown ids are skipped (never shown raw). */
export function plainCapabilities(caps: Iterable<string>): string[] {
    const words = new Set<string>();
    for (const c of caps) { const w = CAP_WORD[c]; if (w) words.add(w); }
    return PLAIN_ORDER.filter(w => words.has(w));
}

/** Coverage category → the overview word (Access tab's one line). */
export const OVERVIEW_WORD: Record<string, string> = {
    image: 'Image', video: 'Video', audio: 'Audio', lipsync: 'Lip-sync', '3d': '3D World', llm: 'Writing', reference: 'Reference',
};

/** The overview line's "Image 20 · Video 28 …" items: only categories that are covered, in coverage order. */
export function overviewItems(coverage: ReadonlyArray<{ category: string; available: boolean; providers: ReadonlyArray<string> }>): { label: string; count: number }[] {
    return coverage
        .filter(c => c.available && c.providers.length > 0)
        .map(c => ({ label: OVERVIEW_WORD[c.category] ?? c.category, count: c.providers.length }));
}

// ─── Key checks ───

export const KEY_CHECKS_STORAGE = 'storytown_key_checks_v1';

/** The last check of one key field. `tail` = last 4 characters of the key that was checked (NOT a secret). */
export interface KeyCheck { ok: boolean; reason?: string; tail: string; at: number }
export type KeyChecks = Record<string, KeyCheck>;

export function keyTail(key: string | undefined): string {
    const k = (key ?? '').trim();
    return k.length >= 8 ? k.slice(-4) : '';
}

export function parseKeyChecks(raw: string | null | undefined): KeyChecks {
    if (!raw) return {};
    try {
        const v = JSON.parse(raw);
        if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
        const out: KeyChecks = {};
        for (const [field, c] of Object.entries(v as Record<string, unknown>)) {
            const x = c as Partial<KeyCheck>;
            if (x && typeof x.ok === 'boolean' && typeof x.tail === 'string' && typeof x.at === 'number') {
                out[field] = { ok: x.ok, tail: x.tail, at: x.at, ...(typeof x.reason === 'string' ? { reason: x.reason } : {}) };
            }
        }
        return out;
    } catch {
        return {};
    }
}

export function loadKeyChecks(): KeyChecks {
    if (typeof localStorage === 'undefined') return {};
    return parseKeyChecks(localStorage.getItem(KEY_CHECKS_STORAGE));
}

/** Remember one check. Returns the new record. Never stores the key — only its last 4. */
export function recordKeyCheck(checks: KeyChecks, field: string, key: string, ok: boolean, reason?: string, now = Date.now()): KeyChecks {
    const next: KeyChecks = { ...checks, [field]: { ok, tail: keyTail(key), at: now, ...(reason ? { reason } : {}) } };
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY_CHECKS_STORAGE, JSON.stringify(next));
    return next;
}

export type KeyStatusKind = 'none' | 'added' | 'checking' | 'working' | 'failed' | 'unchecked';
export interface KeyStatus { kind: KeyStatusKind; text: string }

/** The check never reached the provider (offline, or the provider blocks checks from a browser) — that says NOTHING about the key. */
export function isNetworkReason(reason: string | undefined): boolean {
    return !!reason && /failed to fetch|networkerror|load failed|network request failed|cors|timed? ?out|aborted/i.test(reason);
}

/**
 * What one key line says. Honest: "Working" ONLY when THIS key (same last 4) passed a check.
 * A saved key that was never checked says "Added" — never a made-up "Working".
 * A check that couldn't reach the provider says so — never "Didn't work" for a key we never tested.
 */
export function keyStatus(key: string | undefined, check: KeyCheck | undefined, checking = false): KeyStatus {
    const k = (key ?? '').trim();
    if (!k) return { kind: 'none', text: 'Not added' };
    const tail = keyTail(k);
    const dots = tail ? ` · ••••${tail}` : '';
    if (checking) return { kind: 'checking', text: 'Checking…' };
    if (check && check.tail === tail) {
        if (check.ok) return { kind: 'working', text: `Working${dots}` };
        if (isNetworkReason(check.reason)) return { kind: 'unchecked', text: `Added${dots} · couldn't check from here` };
        return { kind: 'failed', text: `Didn't work${check.reason ? ` — ${check.reason}` : ''}` };
    }
    return { kind: 'added', text: `Added${dots}` };
}

/** Added keys first; otherwise keep the incoming (registry) order. Stable. */
export function sortAddedFirst<T>(rows: readonly T[], hasKey: (row: T) => boolean): T[] {
    return rows.map((r, i) => ({ r, i, k: hasKey(r) ? 0 : 1 }))
        .sort((a, b) => a.k - b.k || a.i - b.i)
        .map(x => x.r);
}

// ─── Window size ───

// v2 (owner 2026-11-06): default = the owner's picked size 760x600; the key bump drops old small saved sizes once.
export const WINDOW_SIZE_STORAGE = 'storytown_settings_window_size_v2';
export const WINDOW_MIN = { width: 560, height: 420 } as const;
export const WINDOW_DEFAULT = { width: 760, height: 600 } as const;
export interface WindowSize { width: number; height: number }

/** Keep the window between its minimum and the screen (minus a margin). */
export function clampWindowSize(size: WindowSize, viewport: WindowSize, margin = 24): WindowSize {
    const maxW = Math.max(WINDOW_MIN.width, viewport.width - margin * 2);
    const maxH = Math.max(WINDOW_MIN.height, viewport.height - margin * 2);
    return {
        width: Math.round(Math.min(maxW, Math.max(WINDOW_MIN.width, size.width))),
        height: Math.round(Math.min(maxH, Math.max(WINDOW_MIN.height, size.height))),
    };
}

/** Where the window sits: centred ONCE when it opens, then pinned by its top-left corner, so dragging the
 *  bottom-right corner grows it right/down under the pointer (a centred window grows both ways, so its corner
 *  ran at half the pointer speed and the release landed outside, closing Settings). Max size = to the screen
 *  edge from where it sits. */
export function windowPlacement(size: WindowSize, viewport: WindowSize, margin = 24) {
    const left = Math.max(margin, Math.round((viewport.width - size.width) / 2));
    const top = Math.max(margin, Math.round((viewport.height - size.height) / 2));
    return {
        left,
        top,
        maxWidth: Math.max(WINDOW_MIN.width, viewport.width - left - margin),
        maxHeight: Math.max(WINDOW_MIN.height, viewport.height - top - margin),
    };
}

/** Keep a moved window on screen: at least `keep` px of its top bar stays reachable on every side. */
export function clampWindowPosition(pos: { left: number; top: number }, size: WindowSize, viewport: WindowSize, keep = 80) {
    return {
        left: Math.round(Math.min(viewport.width - keep, Math.max(keep - size.width, pos.left))),
        top: Math.round(Math.min(viewport.height - 40, Math.max(0, pos.top))),
    };
}

export function parseWindowSize(raw: string | null | undefined): WindowSize | null {
    if (!raw) return null;
    try {
        const v = JSON.parse(raw);
        if (v && Number.isFinite(v.width) && Number.isFinite(v.height) && v.width > 0 && v.height > 0) {
            return { width: Number(v.width), height: Number(v.height) };
        }
    } catch { /* fall through */ }
    return null;
}

export function loadWindowSize(): WindowSize | null {
    if (typeof localStorage === 'undefined') return null;
    return parseWindowSize(localStorage.getItem(WINDOW_SIZE_STORAGE));
}

export function saveWindowSize(size: WindowSize): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(WINDOW_SIZE_STORAGE, JSON.stringify({ width: Math.round(size.width), height: Math.round(size.height) }));
}

// ─── Local Assistant Director models ───

/** One model the AD can think with on this computer. `needsMemoryGb` = the computer memory it wants. */
export interface LocalAdModel { id: string; label: string; note: string; sizeGb: number; needsMemoryGb: number }

/**
 * The list shown under "Assistant Director on this computer". Public models users can actually
 * download (Muse is not published yet — see `local-ai-config.ts`). Biggest first.
 * The one-click installer is a SEPARATE later job; this is the list + explanation only.
 */
export const LOCAL_AD_MODELS: readonly LocalAdModel[] = [
    { id: 'hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M', label: 'Hermes 4 14B', note: 'strong, needs a good computer', sizeGb: 9, needsMemoryGb: 16 },
    { id: 'qwen3:4b', label: 'Qwen3 4B', note: 'older laptops', sizeGb: 3, needsMemoryGb: 8 },
];

/**
 * Which model fits this computer best: the biggest one it can hold, else the smallest.
 * Browsers cap navigator.deviceMemory at 8, so "8" means "8 or more": we only pick the big
 * model when we ALSO see a real graphics card. `memoryGb` null = we couldn't tell → smallest, safe pick.
 */
export function bestFitModel(models: readonly LocalAdModel[], memoryGb: number | null, dedicatedGpu = false): LocalAdModel | null {
    if (models.length === 0) return null;
    const bySize = [...models].sort((a, b) => b.needsMemoryGb - a.needsMemoryGb);
    const smallest = bySize[bySize.length - 1];
    if (memoryGb === null) return smallest;
    const effective = memoryGb >= 8 && dedicatedGpu ? Number.POSITIVE_INFINITY : memoryGb;
    return bySize.find(m => effective >= m.needsMemoryGb) ?? smallest;
}

/** A graphics card of its own (not the one built into the processor). */
export function isDedicatedGpu(name: string | null | undefined): boolean {
    return !!name && /nvidia|geforce|quadro|\brtx\b|radeon (rx|pro)|\barc a\d/i.test(name);
}

/**
 * "Your computer: 8+ GB memory · NVIDIA GeForce RTX 3090". Browsers cap navigator.deviceMemory at 8,
 * so 8 reads "8+ GB" — never a made-up bigger number. Parts we can't read are left out.
 */
export function describeComputer(deviceMemoryGb: number | undefined | null, gpuName: string | undefined | null): string {
    const parts: string[] = [];
    if (typeof deviceMemoryGb === 'number' && deviceMemoryGb > 0) parts.push(deviceMemoryGb >= 8 ? '8+ GB memory' : `${deviceMemoryGb} GB memory`);
    if (gpuName) parts.push(gpuName);
    return parts.length ? parts.join(' · ') : "We can't read this computer's memory from the browser";
}

/** Strip the WebGL renderer noise: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3090 Direct3D11 vs_5_0 ps_5_0, D3D11)" → "NVIDIA GeForce RTX 3090". */
export function cleanGpuName(renderer: string | undefined | null): string | null {
    if (!renderer) return null;
    let s = renderer.trim();
    const angle = /^ANGLE \((.*)\)$/.exec(s);
    if (angle) {
        const bits = angle[1].split(',').map(b => b.trim());
        s = bits.length >= 2 ? bits[1] : bits[0];
    }
    s = s.replace(/\s*(Direct3D\S*|vs_\S+|ps_\S+|OpenGL.*|\(0x[0-9a-f]+\)|\/PCIe\/SSE2)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
    return s || null;
}
