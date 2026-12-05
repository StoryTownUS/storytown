'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — run a ComfyUI workflow FROM THE BROWSER.

   Why the browser and not an API route: ComfyUI sits on the user's own
   machine at a Tailscale address. Vercel is not on that tailnet, so a
   server-driven render can't connect from the deployed site at all, and
   even locally a Hobby function dies at 300s against a ~17-minute render.
   The browser is on the tailnet — it's the same machine — so it has both
   the reach and no time limit.

   Requires ComfyUI started with --enable-cors-header.
   ═══════════════════════════════════════════════════════════════ */
import { runWorkflowGraph, type ComfyOutput } from './comfyui-run';
import type { WorkflowManifest } from './comfyui-loader';
import { checkChoices, choicesFromInputs, readMadeWith, type MadeWith } from '@/lib/maker-readback';
import { getProviderConfig, comfyMachineFor } from '@/lib/providerStore';
import { assertComfyAuthorized, comfyAuthHeaders, COMFY_KEY_HEADER, encodeComfyKey } from '@/lib/studio-bridge/comfy-auth';

/** The box's address — THE USER'S OWN, from Settings → Run Locally.
 *
 *  Every filmmaker has their own GPU at their own address. Baking one into the build
 *  would ship the owner's box to everybody, which is both useless to them and wrong.
 *  So the user's setting wins; the env var is only a default for a machine that has
 *  one (a dev box, a single-user install).
 *
 *  Same shape as the BYOK rule and for the same reason: what reaches the render comes
 *  from the user, not from the server. COMFYUI_URL is the one env value allowed here
 *  because it's a local endpoint the user configures, our infrastructure, never a
 *  provider API secret — and no provider key is or ever should be exposed this way. */
export function comfyUrl(): string | null {
    const url = (getProviderConfig().comfyUrl?.trim() || process.env.NEXT_PUBLIC_COMFYUI_URL?.trim());
    return url?.length ? url.replace(/\/$/, '') : null;
}

/** The user's optional access token for a remote/public ComfyUI (t_e4209a44). */
export function comfyToken(): string | undefined {
    const tok = getProviderConfig().comfyToken?.trim();
    return tok && tok.length > 0 ? tok : undefined;
}

/** GPU-APP-FIXES: header for a server route that must reach the user's GPU (status check, Look training,
 *  Look recipes). `forUrl` given → the saved machine that link belongs to (proxy-media of a /view result,
 *  a reattach after reload); else the machine in use. No machine → no header (the route answers honestly). */
export function comfyKeyHeaders(forUrl?: string): Record<string, string> {
    const cfg = getProviderConfig();
    const m = forUrl ? comfyMachineFor(cfg, forUrl) : { url: comfyUrl() ?? undefined, token: comfyToken() };
    return m?.url ? { [COMFY_KEY_HEADER]: encodeComfyKey(m.url, m.token) } : {};
}

/** Download a finished result. `fetchUrl` is what the caller built (a /api/proxy-media link, a data: URI…);
 *  `raw` is the maker's own link. A /view link on one of the user's saved GPUs goes through proxy-media with
 *  that machine's address + token in the header (the server fetches from that machine only) and WITHOUT the
 *  `access_token` copy in the query (a query string gets logged). Anything else: a plain fetch. */
export function fetchResult(fetchUrl: string, raw: string): Promise<Response> {
    if (!fetchUrl.startsWith('/api/proxy-media')) return fetch(fetchUrl);
    const headers = comfyKeyHeaders(raw);
    if (!headers[COMFY_KEY_HEADER]) return fetch(fetchUrl);
    const clean = new URL(raw);
    clean.searchParams.delete('access_token');
    return fetch(`/api/proxy-media?url=${encodeURIComponent(clean.href)}`, { headers });
}

/** A made result that could not be downloaded. `gone` = the maker's link itself is dead (expired / deleted). */
export class ResultDownloadError extends Error {
    // A plain field: the headless AD server runs this file in plain Node, which can't read `readonly` in a constructor.
    gone: boolean;
    constructor(message: string, gone: boolean) { super(message); this.name = 'ResultDownloadError'; this.gone = gone; }
}

const DOWNLOAD_TRIES = 3;
const DOWNLOAD_TIMEOUT_MS = 180_000;

/** THE download of a paid result: the maker's link directly, then our proxy (`fetchResult`), up to 3 rounds with a
 *  wait between. Throws ResultDownloadError in plain words. Never logs the link (it can be signed) — only its host. */
export async function downloadResult(raw: string): Promise<Blob> {
    const remote = /^https?:/i.test(raw);
    const host = remote ? new URL(raw).hostname : 'this browser';
    // 2026-12-02: bare fal.media has no DNS address (v3.fal.media does, and serves the same paths), so neither the
    // browser nor the proxy can reach it. The second door uses the host that answers.
    const reachable = host === 'fal.media' ? raw.replace('://fal.media', '://v3.fal.media') : raw;
    const doors: Array<() => Promise<Response>> = [() => fetch(raw)];
    // A link carrying a key never goes into our query string (the proxy refuses it too).
    if (remote && !new URL(raw).searchParams.has('key')) {
        doors.push(() => fetchResult(`/api/proxy-media?url=${encodeURIComponent(reachable)}`, reachable));
    }
    let reason = '';
    let gone = false;
    for (let attempt = 0; attempt < DOWNLOAD_TRIES; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, attempt * 1000));
        gone = false;
        for (const [i, open] of doors.entries()) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                return await Promise.race([
                    open().then(async (res) => {
                        if (!res.ok) {
                            // 403 from the maker = an expired signed link; from our proxy it can also be our own refusal.
                            if (res.status === 404 || res.status === 410 || (res.status === 403 && i === 0)) gone = true;
                            throw new Error(`${host} answered ${res.status}`);
                        }
                        const blob = await res.blob();
                        if (!blob.size) throw new Error(`${host} sent an empty file`);
                        return blob;
                    }),
                    new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`${host} took too long`)), DOWNLOAD_TIMEOUT_MS); }),
                ]);
            } catch (err) {
                reason = err instanceof TypeError ? `could not reach ${host}` : err instanceof Error ? err.message : String(err);
                console.warn(`[download-result] ${host}: ${i === 0 ? 'direct' : 'proxy'} download failed (try ${attempt + 1} of ${DOWNLOAD_TRIES}): ${reason}`);
            } finally {
                clearTimeout(timer);
            }
        }
    }
    throw new ResultDownloadError(reason, gone);
}

export class ComfyUnreachableError extends Error {}

/** A page served over https cannot fetch an http:// endpoint — the browser blocks it as
 *  mixed content before any request goes out, and no CORS header on ComfyUI's side can
 *  change that. Only bites on the deployed site; localhost dev is http, so it's fine.
 *  The fix is an https ComfyUI URL, which `tailscale serve` provides with a real cert. */
function mixedContentBlocked(url: string): boolean {
    return typeof window !== 'undefined'
        && window.location.protocol === 'https:'
        && url.startsWith('http://');
}

/** Reachability of a SPECIFIC url, checked from THIS browser. Used by the Settings
 *  "Test connection" (the address may not be saved yet). The box sits on the user's
 *  tailnet, which the Vercel server can't reach — so the check must run browser-side,
 *  the same place the actual render calls run. */
export async function comfyReachableAt(rawUrl: string, timeoutMs = 8000, token?: string): Promise<boolean> {
    const url = rawUrl?.trim().replace(/\/$/, '');
    if (!url || mixedContentBlocked(url)) return false;
    try {
        return (await fetch(`${url}/system_stats`, { headers: comfyAuthHeaders(token), signal: AbortSignal.timeout(timeoutMs) })).ok;
    } catch (e) {
        // The UI only shows "Unreachable" — without this the real cause (CORS / PNA /
        // cert / timeout) is invisible. First cross-tailnet hit can take >3s, so the
        // timeout is 8s. ponytail: one log line beats a silent false.
        console.warn(`[comfy] ${url} unreachable:`, e);
        return false;
    }
}

/** Is the configured box up and reachable from THIS browser? */
export async function comfyReachable(timeoutMs = 8000): Promise<boolean> {
    const url = comfyUrl();
    return url ? comfyReachableAt(url, timeoutMs, comfyToken()) : false;
}

/** Run a registered workflow. The manifest and graph come from the server (it
 *  owns the workflows/ directory); every ComfyUI call after that is browser →
 *  box, direct. */
export async function runWorkflow(
    workflowId: string,
    inputs: Record<string, string | number | boolean>,
    opts: {
        transformWorkflow?: (workflow: Record<string, unknown>) => void;
        onTick?: (elapsedMs: number) => void;
        onSubmit?: (promptId: string) => void;
        /** The job-list id (src/stores/job-status-store.ts) this run reports its place in line / steps to. */
        jobId?: string;
    } = {},
): Promise<ComfyOutput[]> {
    return (await runWorkflowRead(workflowId, inputs, opts)).outputs;
}

/** runWorkflow + the maker read-back (maker-readback.ts): which settings RAN and the words that reached the model, read
 *  from the GPU's own /history entry after the run. A choice the recipe refuses throws before anything is sent. */
export async function runWorkflowRead(
    workflowId: string,
    inputs: Record<string, string | number | boolean>,
    opts: Parameters<typeof runWorkflow>[2] = {},
): Promise<{ outputs: ComfyOutput[]; madeWith: MadeWith }> {
    const url = comfyUrl();
    if (!url) {
        throw new ComfyUnreachableError(
            'No ComfyUI address set. Open Settings \u2192 Run Locally and enter your GPU\u2019s address.',
        );
    }

    if (mixedContentBlocked(url)) {
        throw new ComfyUnreachableError(
            `This page is on https, so the browser will not let it call ${url} over plain http. `
            + 'Serve ComfyUI over https on the tailnet (`tailscale serve --bg 8188`) and point '
            + 'NEXT_PUBLIC_COMFYUI_URL at that https address.',
        );
    }

    const token = comfyToken();
    assertComfyAuthorized(url, token); // loud refusal before any browser→box call on a public, unauthenticated address

    const res = await fetch(`/api/look/workflows?graph=${encodeURIComponent(workflowId)}`);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `Could not load workflow '${workflowId}'`);

    const { manifest, workflow } = body as { manifest: WorkflowManifest; workflow: Record<string, unknown> };
    // Honest job progress: read-only watch of the GPU's line (+ live steps on a GPU with no token).
    const jobId = opts.jobId;
    if (jobId) {
        const watch = await import('@/lib/job-status/comfy-watch');
        watch.watchComfyJob(jobId, url, token, true);
        (await import('./comfyui-run')).setComfyClientId(watch.WATCH_CLIENT_ID); // P2: its node events reach the watch socket
    }
    const onSubmit = jobId
        ? (pid: string) => { void import('@/stores/job-status-store').then((m) => m.reportJob(jobId, { promptId: pid })); opts.onSubmit?.(pid); }
        : opts.onSubmit;
    checkChoices(manifest, choicesFromInputs(inputs)); // loud, before the GPU sees anything
    try {
        const { promptId, outputs } = await runWorkflowGraph(
            url, manifest, workflow as Record<string, any>, inputs, opts.transformWorkflow, opts.onTick, onSubmit, token,
        );
        return { outputs, madeWith: await readMadeWith(url, promptId, manifest, token) };
    } catch (e) {
        // A blocked or refused browser→box request surfaces as a bare "Failed to fetch".
        // Say what it actually means, because there are only two causes.
        if (e instanceof TypeError) {
            throw new ComfyUnreachableError(
                `Can't reach ComfyUI at ${url}. Either the box isn't running, or it was started `
                + 'without --enable-cors-header (the browser talks to it directly now).',
            );
        }
        throw e;
    }
}

/** The LoRAs actually installed on the user's box, straight from ComfyUI's own
 *  node schema (`/object_info/LoraLoaderModelOnly` → the `lora_name` enum).
 *
 *  Asking the box beats shipping a hardcoded list: every filmmaker installs their
 *  own, and a name we invent is a name the render fails on. Cached per session —
 *  the set only changes when the user drops a file on the render machine.
 *
 *  We ship no LoRAs and download none: the picker offers exactly what is on the
 *  filmmaker's own box (#72, owner decision — local only, no fal, no marketplace).
 *
 *  `ltxLoras()` below is the real entry point; this returns the raw list. */
let _loraCache: string[] | null = null;
export async function listLoras(folder?: string): Promise<string[]> {
    const url = comfyUrl();
    if (!url || mixedContentBlocked(url)) return [];
    if (!_loraCache) {
        try {
            const res = await fetch(`${url}/object_info/LoraLoaderModelOnly`, { headers: comfyAuthHeaders(comfyToken()), signal: AbortSignal.timeout(8000) });
            if (!res.ok) return [];
            const info = await res.json();
            const enumerated = info?.LoraLoaderModelOnly?.input?.required?.lora_name?.[0];
            _loraCache = Array.isArray(enumerated) ? enumerated as string[] : [];
        } catch {
            return []; // box down → the picker just stays empty, never a crash
        }
    }
    const all = _loraCache.filter(n => n !== BLANK_LORA);
    if (!folder) return all;
    const f = folder.toLowerCase().replace(/[\\/]+$/, '');
    return all.filter(n => {
        const norm = n.replace(/\\/g, '/').toLowerCase();
        return norm.startsWith(`${f}/`);
    });
}

/** An LTX LoRA on the box, split by what it actually does.
 *
 *  Both live on the same machine and load through the same node, but they are not
 *  the same tool and must never sit in one undifferentiated list: a **style** LoRA
 *  is a look (palette, grain, grade); an **IC-LoRA** is structural control (depth,
 *  pose, motion, deblur) and picking one expecting a grade gives you a confusing
 *  render, not a style.
 *
 *  Convention (#72 A3): styles live in `models/loras/LTX/`; the IC-LoRAs Lightricks
 *  ships sit at the loras root and self-identify with `ic-lora` in the filename.
 *  Anything Flux is excluded outright — loading one into an LTX graph fails. */
export interface LtxLora { file: string; kind: 'style' | 'control' }

export async function ltxLoras(): Promise<LtxLora[]> {
    const all = await listLoras();
    return all.flatMap<LtxLora>(file => {
        const norm = file.replace(/\\/g, '/').toLowerCase();
        if (norm.startsWith('flux/') || norm.includes('flux')) return [];
        if (norm.startsWith('ltx/')) return [{ file, kind: 'style' }];
        if (norm.includes('ltx')) return [{ file, kind: norm.includes('ic-lora') ? 'control' : 'style' }];
        return [];
    });
}

/** The box's no-op LoRA. Selecting "None" still needs a VALID filename for the
 *  graph's enum, so we point at this and set strength 0 rather than rewiring. */
export const BLANK_LORA = 'lora_blank.safetensors';

/** Forget the cached list (call after the user installs LoRAs mid-session). */
export function refreshLoras(): void { _loraCache = null; }
