/* ═══════════════════════════════════════════════════════════════
   browser-truth — the TruthContext of THIS browser, NOW (GRID-HONEST).
   keyBag = the key fields this browser holds (Settings → Keys, localStorage;
   presence only — never a value, never logged). gpuReachable = the existing
   ComfyUI health check (comfy-reachability, the same probe as Settings →
   "Test connection"): the last answer, default NOT connected. Every caller
   (the AD's listModels, the menus, the run gate) builds its context here so
   they read the SAME keys and the SAME GPU answer the Models page shows.
   ═══════════════════════════════════════════════════════════════ */

import { getProviderConfig } from '@/lib/providerStore';
import { buildKeyBag, resolveKey } from '@/lib/ai/key-bag';
import { getCachedComfyReachable, kickoffComfyReachabilityProbe, probeComfyReachableSoon } from './comfy-reachability';
import type { TruthContext } from './cell-truth';
import { parseComfyKey } from './comfy-auth';
import { dfrDoorCached, dfrDoorNow } from '@/lib/dfr-engine';

export const todayIso = (): string => new Date().toISOString().slice(0, 10);

/** Key fields with a non-empty value in a provider config (presence only). */
export function heldKeyFields(cfg: Record<string, unknown>): ReadonlySet<string> {
    const out = new Set<string>();
    for (const [k, v] of Object.entries(cfg)) if (typeof v === 'string' && v.trim()) out.add(k);
    return out;
}

/** The ComfyUI key-bag value for this browser (base URL [+ token]); undefined without a ComfyUI address. */
export function browserComfyKey(cfg: Record<string, unknown>): string | undefined {
    if (typeof cfg.comfyUrl !== 'string' || !cfg.comfyUrl.trim()) return undefined;
    return resolveKey(buildKeyBag(cfg as Record<string, string | undefined>), 'COMFYUI_URL');
}

/** The ComfyUI health check's answer for this browser's GPU address: the last answer (default
 *  NOT connected), and a fresh probe started so the next read is current. THE GPU answer every
 *  menu / AD / run-gate key set carries (capability-keys `userKeySet` reads it). */
export function browserGpuAnswers(cfg: Record<string, unknown>): boolean {
    const comfy = browserComfyKey(cfg);
    if (!comfy) return false;
    kickoffComfyReachabilityProbe(comfy);
    return getCachedComfyReachable(comfy);
}

/** THIS browser's context. Server side (no window): no keys, GPU not connected — never a false yes. */
export function browserTruthContext(today: string = todayIso()): TruthContext {
    if (typeof window === 'undefined') return { keyBag: new Set(), gpuReachable: false, today };
    const cfg = { ...getProviderConfig() } as Record<string, unknown>;
    const gpuReachable = browserGpuAnswers(cfg);
    const comfy = gpuReachable ? parseComfyKey(browserComfyKey(cfg)!) : null;
    return { keyBag: heldKeyFields(cfg), gpuReachable, today, ...(comfy ? { dfrBlocked: dfrDoorCached(comfy.baseUrl, comfy.token) } : {}) };
}

/** THIS browser's context with a FRESH GPU answer (the ComfyUI health check when a GPU address is set) — what a run
 *  asks right before it starts, so "GPU connected" means "answers now". KR-8 (owner: never wait on the GPU): the probe is
 *  cached ~10 s, shared, and waited on ≤ 2 s (probeComfyReachableSoon); `gpu: false` = the job's engine is not a GPU
 *  engine (a fal / cloud speech) → no probe at all, gpuReachable false. */
export async function browserTruthContextNow(today: string = todayIso(), opts: { gpu?: boolean } = {}): Promise<TruthContext> {
    if (typeof window === 'undefined') return { keyBag: new Set(), gpuReachable: false, today };
    const cfg = { ...getProviderConfig() } as Record<string, unknown>;
    const comfy = opts.gpu === false ? undefined : browserComfyKey(cfg);
    const gpuReachable = comfy ? await probeComfyReachableSoon(comfy) : false;
    // DFR: the Fidelity door asked through the gate too (POST {} — starts nothing), so a run reads a fresh answer.
    const at = gpuReachable ? parseComfyKey(comfy!) : null;
    return { keyBag: heldKeyFields(cfg), gpuReachable, today, ...(at ? { dfrBlocked: await dfrDoorNow(at.baseUrl, at.token) } : {}) };
}
