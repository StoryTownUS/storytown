/* ═══════════════════════════════════════════════════════════════
   DFR — "LTX 2.5 · Fidelity (DFR) · your GPU" (owner 2026-11-12: an ENGINE on the shot card, not a tool card).
   Lightricks' Diffusion Fidelity Rendering runs on the rented pod behind its own gate door (lab/ltx
   gpu-pod/gate/dfr_api.py — THE truth for every rule below; `dfrCheck` is a copy of its `check`):
     POST /gate/dfr {prompt,width,height,frames,temporal?,spatial?,seed?,fps?,image?:{name,url}} → 201 {jobId}
       · 400 {error} · 409 busy (DFR or training) · 503 no LTX-2 pipelines (profile render) · 404 gate older than DFR
     GET /gate/dfr/<id> {phase queued|downloading|rendering|done|failed|stopped, elapsed_s, error, log}
     GET /gate/dfr/<id>/file → the mp4 (done only)
   Pure rules + the browser client (fetch straight to the gate, Bearer token — the same way the GPU tools reach
   ComfyUI). Used by: cell-truth (grayed reason), video-cell (the exact send), use-segment-runner (the run — the
   Generate button AND the AD's generateVideo), ad-budget (always ask). Lock: src/__tests__/dfr-engine-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */

export const DFR_MODEL_ID = 'ltx-2.5-dfr';
export const DFR_PICK = `comfyui|${DFR_MODEL_ID}`;
export const isDfrModel = (modelId: string | undefined): boolean => modelId === DFR_MODEL_ID;

export type DfrTemporal = 0 | 1 | 2;
export type DfrSpatial = 1 | 2;
/** Playback frame rates the card offers: 24 × 2^temporal (same seconds, smoother motion, slower to make). */
export const DFR_FPS = [24, 48, 96] as const;
export const temporalOfFps = (fps: number | undefined): DfrTemporal => (fps === 96 ? 2 : fps === 48 ? 1 : 0);

export interface DfrBody {
    prompt: string; width: number; height: number; frames: number;
    temporal?: DfrTemporal; spatial?: DfrSpatial; seed?: number; fps?: number;
    image?: { name: string; url: string };
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** dfr_api.check, line for line: the request's problem in plain words, or null. */
export function dfrCheck(body: unknown): string | null {
    const allowed = new Set(['prompt', 'width', 'height', 'frames', 'temporal', 'spatial', 'seed', 'fps', 'image']);
    const b = body as Record<string, unknown>;
    if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some((k) => !allowed.has(k))
        || !['prompt', 'width', 'height', 'frames'].every((k) => k in b)) {
        return 'body is {prompt, width, height, frames, temporal?, spatial?, seed?, fps?, image?}';
    }
    if (typeof b.prompt !== 'string' || b.prompt.length < 1 || b.prompt.length > 4000) return 'prompt: 1–4000 characters';
    const spatial = b.spatial ?? 1, temporal = b.temporal ?? 0;
    if (spatial !== 1 && spatial !== 2) return 'spatial: 1 or 2';
    if (temporal !== 0 && temporal !== 1 && temporal !== 2) return 'temporal: 0, 1 or 2 (each doubles the playback frame rate)';
    const { width: w, height: h, frames: f } = b;
    const grid = spatial === 2 ? 128 : 64;
    if (!isInt(w) || !isInt(h) || w % grid || h % grid || w < 256 || w > 3840 || h < 256 || h > 3840 || w * h > 3840 * 2176) {
        return `width/height: multiples of ${grid}, 256–3840, at most 3840×2176 (4K is 3840×2176, not 2160)`;
    }
    if (!isInt(f) || (f - 1) % 8 || f < 9 || f > 257) return 'frames: 8n+1 between 9 and 257 (121 ≈ 5 s at 24 fps)';
    if ('seed' in b && !(isInt(b.seed) && b.seed >= 0 && b.seed <= 2147483647)) return 'seed: integer 0–2147483647';
    if ('fps' in b && !(typeof b.fps === 'number' && b.fps >= 8 && b.fps <= 60)) return 'fps: 8–60 (temporal rounds double it on playback)';
    const img = b.image as Record<string, unknown> | undefined | null;
    if (img != null && !(typeof img === 'object' && Object.keys(img).sort().join() === 'name,url' && NAME.test(String(img.name))
        && /\.(png|jpe?g)$/i.test(String(img.name)) && typeof img.url === 'string')) {
        return 'image: {name (plain .png/.jpg), url}';
    }
    return null;
}

/** The asked W×H → the pod's grid: each side the nearest multiple of 64 (128 on the save-memory path), 256–3840,
 *  shrunk to fit 3840×2176. 1920×1080 → 1920×1088, 3840×2160 → 3840×2176. The card says these BEFORE the click. */
export function dfrSize(width: number, height: number, spatial: DfrSpatial = 1): { width: number; height: number } {
    const g = spatial === 2 ? 128 : 64, cap = 3840 * 2176;
    // Shape first: scale into the pod's box (sides ≤ 3840, area ≤ 3840×2176), then snap each side to the grid.
    const k = Math.min(1, 3840 / width, 3840 / height, Math.sqrt(cap / (width * height)));
    let w = Math.min(3840, Math.max(256, Math.round((width * k) / g) * g)), h = Math.min(3840, Math.max(256, Math.round((height * k) / g) * g));
    if (w * h > cap) { w = Math.max(256, Math.floor((width * k) / g) * g); h = Math.max(256, Math.floor((height * k) / g) * g); }
    return { width: w, height: h };
}

/** Shot seconds → the stage-1 frame count (8n+1 at 24 fps, 9–257): 5 s → 121. */
export const dfrFrames = (seconds: number): number => Math.min(257, Math.max(9, 8 * Math.round((Math.max(0, seconds) * 24) / 8) + 1));
/** The seconds those frames last (121 → 5 s) — what the card and the take say. */
export const dfrSeconds = (frames: number): number => (frames - 1) / 24;
/** Frames the finished file holds: temporal rounds double the frame count, same seconds. */
export const dfrOutFrames = (frames: number, temporal: DfrTemporal): number => (frames - 1) * 2 ** temporal + 1;

/* ─── The gate's answers in plain words (the grayed row, the AD, the toast) ─── */

export const DFR_OLD_POD = 'this GPU was set up before Fidelity (DFR) existed — rent a new one with profile both';
export const DFR_NO_PIPELINES = 'this GPU has no LTX-2 pipelines (it was rented with profile render) — rent a new one with profile both';

export type DfrErrorKind = 'bad-params' | 'tool-unavailable' | 'network' | 'output-invalid' | 'tool-failed';
export class DfrError extends Error {
    readonly kind: DfrErrorKind;
    constructor(kind: DfrErrorKind, message: string) { super(message); this.kind = kind; this.name = 'DfrError'; }
}

const auth = (token: string | undefined, extra: Record<string, string> = {}) =>
    token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
const errorOf = async (r: Response): Promise<string> => {
    const j = await r.json().catch(() => null) as { error?: unknown } | null;
    return typeof j?.error === 'string' ? j.error : `HTTP ${r.status}`;
};

/** Why the gate refuses a DFR start right now, or null when it would take one. Status → words (shared by the
 *  probe and the real start, so the grayed row and a refused run say the same thing). */
async function refusal(r: Response): Promise<{ kind: DfrErrorKind; why: string }> {
    if (r.status === 404) return { kind: 'tool-unavailable', why: DFR_OLD_POD };
    if (r.status === 503) return { kind: 'tool-unavailable', why: DFR_NO_PIPELINES };
    if (r.status === 409) return { kind: 'tool-unavailable', why: `your GPU is busy: ${await errorOf(r)}` };
    if (r.status === 401) return { kind: 'tool-unavailable', why: 'your GPU refused the Cloud GPU token — check it in Settings' };
    if (r.status === 400) return { kind: 'bad-params', why: `your GPU refused these settings: ${await errorOf(r)}` };
    return { kind: 'tool-failed', why: `your GPU answered HTTP ${r.status}: ${await errorOf(r)}` };
}

/** Ask the door NOW, starting nothing: POST an empty body. The gate checks pipelines (503), then busy (409), then the
 *  body — so 400 means "ready and idle" and no job was made. A gate older than DFR answers 404. → null = ready. */
export async function dfrDoorBlocked(url: string, token: string | undefined, timeoutMs = 8000): Promise<string | null> {
    try {
        const r = await fetch(`${url.replace(/\/$/, '')}/gate/dfr`, { method: 'POST', headers: auth(token, { 'Content-Type': 'application/json' }),
            body: '{}', signal: AbortSignal.timeout(timeoutMs) });
        return r.status === 400 ? null : (await refusal(r)).why;
    } catch {
        return 'your GPU’s Fidelity (DFR) door did not answer';
    }
}

/* Cache for the menus (synchronous reads; a fresh ask every 10 s at most) — the comfy-reachability pattern. */
const DOOR_TTL_MS = 10_000;
let door: { url: string; at: number; blocked: string | null } | null = null;
let doorInFlight: Promise<string | null> | null = null;
/** The last answer for this address (undefined = never asked), and a fresh ask started when it is stale. */
export function dfrDoorCached(url: string, token: string | undefined): string | null | undefined {
    if (!doorInFlight && (door?.url !== url || Date.now() - door.at > DOOR_TTL_MS)) void dfrDoorNow(url, token);
    return door?.url === url ? door.blocked : undefined;
}
/** Ask now and wait (a run asks right before it starts). */
export function dfrDoorNow(url: string, token: string | undefined): Promise<string | null> {
    doorInFlight ??= dfrDoorBlocked(url, token).then((blocked) => { door = { url, at: Date.now(), blocked }; return blocked; })
        .finally(() => { doorInFlight = null; });
    return doorInFlight;
}
export const _resetDfrDoorForTests = () => { door = null; doorInFlight = null; };

/* ─── The run ─── */

const sleepMs = (ms: number) => new Promise((res) => setTimeout(res, ms));

export interface DfrRun {
    url: string; token?: string; body: Omit<DfrBody, 'image'>;
    /** The shot's first frame. Uploaded to the pod's own ComfyUI input folder through the gate, then handed to the
     *  DFR door as that gate's /view link with the token as `access_token` — the same self-fetch the training door
     *  did live on 2026-11-12 (gpu-run trainSmoke: the pod's aiohttp read its own /view links through the proxy). */
    picture?: Blob | null;
    /** Each poll's words ("rendering · 4m 10s on the GPU") — and loud words when the GPU can't be read. */
    onStatus?: (line: string) => void;
    /** The gate's raw phase each poll (queued | downloading | rendering | done) — the job list maps it. */
    onPhase?: (phase: string) => void;
    pollMs?: number; maxMs?: number; sleep?: (ms: number) => Promise<void>;
}
export interface DfrDone { blob: Blob; jobId: string; elapsedS: number }

/** THE DFR run: (picture upload) → start → poll → download. Every refusal / failure throws a typed DfrError; the
 *  bytes are returned unsaved (the caller saves them durably and reads the saved file back). */
export async function runDfr(o: DfrRun): Promise<DfrDone> {
    const base = o.url.replace(/\/$/, '');
    const sleep = o.sleep ?? sleepMs, pollMs = o.pollMs ?? 15_000, maxMs = o.maxMs ?? 4 * 3600_000;
    const body: DfrBody = { ...o.body };
    if (o.picture) {
        const { withComfyAccessTokenParam } = await import('@/lib/studio-bridge/comfy-auth');
        const jpg = /jpe?g/i.test(o.picture.type);
        // ComfyUI's own /upload/image (as comfyui-run uploadToComfyUI does), through the same gate + token.
        let name: string, sub = '';
        try {
            const form = new FormData();
            form.append('image', o.picture, `storytown_dfr_first_frame_${Date.now()}.${jpg ? 'jpg' : 'png'}`);
            form.append('overwrite', 'true');
            const r = await fetch(`${base}/upload/image`, { method: 'POST', headers: auth(o.token), body: form });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const up = (await r.json()) as { name?: unknown; subfolder?: unknown };
            name = String(up.name ?? ''); sub = String(up.subfolder ?? '');
            if (!name) throw new Error('no file name came back');
        } catch (e) { throw new DfrError('network', `the shot's picture could not be sent to your GPU (${e instanceof Error ? e.message : String(e)}) — nothing was started`); }
        // ponytail: the pod saves the bytes under this name; Lightricks' loader reads the picture's content, not its extension.
        body.image = { name: jpg ? 'first-frame.jpg' : 'first-frame.png',
            url: withComfyAccessTokenParam(`${base}/view?filename=${encodeURIComponent(name)}&type=input${sub ? `&subfolder=${encodeURIComponent(sub)}` : ''}`, o.token) };
    }
    const problem = dfrCheck(body);
    if (problem) throw new DfrError('bad-params', `these settings break the GPU's rules (${problem}) — nothing was sent`);

    let start: Response;
    try {
        start = await fetch(`${base}/gate/dfr`, { method: 'POST', headers: auth(o.token, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
    } catch (e) { throw new DfrError('network', `your GPU did not answer (${e instanceof Error ? e.message : String(e)}) — nothing was started`); }
    if (start.status !== 201) { const r = await refusal(start); throw new DfrError(r.kind, `${r.why} — nothing was started`); }
    const jobId = String(((await start.json().catch(() => ({}))) as { jobId?: unknown }).jobId ?? '');
    if (!jobId) throw new DfrError('tool-failed', 'your GPU started a Fidelity job but sent no job id');

    const t0 = Date.now();
    let misses = 0;
    for (;;) {
        await sleep(pollMs);
        let s: { phase?: string; elapsed_s?: number; error?: string | null; log?: string } | null = null;
        try {
            const r = await fetch(`${base}/gate/dfr/${jobId}`, { headers: auth(o.token) });
            if (r.ok) s = await r.json();
            else o.onStatus?.(`can't read your GPU (HTTP ${r.status}) — trying again`);
        } catch (e) { o.onStatus?.(`can't read your GPU (${e instanceof Error ? e.message : String(e)}) — trying again`); }
        if (!s) {
            if (++misses >= 4) throw new DfrError('network', `your GPU could not be read for ${Math.round((misses * pollMs) / 1000)} s — Fidelity job ${jobId} may still be running on it`);
            continue;
        }
        misses = 0;
        const el = Math.round(Number(s.elapsed_s) || 0);
        if (s.phase) o.onPhase?.(s.phase);
        o.onStatus?.(`${s.phase} · ${el >= 60 ? `${Math.floor(el / 60)}m ${String(el % 60).padStart(2, '0')}s` : `${el}s`} on the GPU`);
        if (s.phase === 'done') {
            const f = await fetch(`${base}/gate/dfr/${jobId}/file`, { headers: auth(o.token) }).catch(() => null);
            if (!f?.ok) throw new DfrError('network', `Fidelity job ${jobId} finished, but its file did not download (${f ? `HTTP ${f.status}` : 'no answer'}) — it is still on the GPU`);
            const blob = new Blob([await f.arrayBuffer()], { type: 'video/mp4' });
            return { blob, jobId, elapsedS: el };
        }
        if (s.phase === 'failed' || s.phase === 'stopped') {
            const tail = String(s.log ?? '').trim().split('\n').slice(-3).join(' ').slice(-400);
            throw new DfrError('tool-failed', `Fidelity job ${jobId} ${s.phase}: ${s.error ?? 'no reason given'}${tail ? ` (GPU log: ${tail})` : ''}`);
        }
        if (Date.now() - t0 > maxMs) throw new DfrError('network', `Fidelity job ${jobId} is still ${s.phase} after ${Math.round(maxMs / 60000)} min — it may still finish on the GPU`);
    }
}

/* ─── Result check (HONESTY step 3): read the SAVED file's own MP4 boxes ─── */

export interface Mp4Facts { width: number; height: number; frames: number; fps: number; sound: boolean;
    /** bin-labels: the video sample entry's four letters ('avc1', 'apch' …) and the track's own length. */
    codec?: string; seconds?: number }

/** Video W×H (sample entry), frame count (stsz), fps (frames ÷ the track's own duration) and a sound track — from the
 *  file's bytes (moov → trak → mdia → hdlr/mdhd/minf/stbl). null = not an MP4 with a video track. */
export function mp4Facts(b: Uint8Array): Mp4Facts | null {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const type = (i: number) => String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    const boxes = (from: number, to: number) => {
        const out: Array<{ type: string; body: number; end: number }> = [];
        for (let i = from; i + 8 <= to;) {
            let size = dv.getUint32(i), head = 8;
            if (size === 1) { size = Number(dv.getBigUint64(i + 8)); head = 16; } else if (size === 0) size = to - i;
            if (size < head || i + size > to) break;
            out.push({ type: type(i), body: i + head, end: i + size });
            i += size;
        }
        return out;
    };
    const child = (p: { body: number; end: number }, t: string) => boxes(p.body, p.end).find((x) => x.type === t);
    const moov = boxes(0, b.length).find((x) => x.type === 'moov');
    if (!moov) return null;
    let video: Mp4Facts | null = null, sound = false;
    for (const trak of boxes(moov.body, moov.end).filter((x) => x.type === 'trak')) {
        const mdia = child(trak, 'mdia'), hdlr = mdia && child(mdia, 'hdlr'), mdhd = mdia && child(mdia, 'mdhd');
        const handler = hdlr ? String.fromCharCode(...b.subarray(hdlr.body + 8, hdlr.body + 12)) : '';
        if (handler === 'soun') sound = true;
        if (handler !== 'vide' || !mdhd || video) continue;
        const v1 = b[mdhd.body] === 1;
        const scale = dv.getUint32(mdhd.body + (v1 ? 20 : 12));
        const dur = v1 ? Number(dv.getBigUint64(mdhd.body + 24)) : dv.getUint32(mdhd.body + 16);
        const minf = child(mdia!, 'minf'), stbl = minf && child(minf, 'stbl');
        const stsz = stbl && child(stbl, 'stsz'), stsd = stbl && child(stbl, 'stsd');
        if (!stsz || !stsd || !scale || !dur) continue;
        const frames = dv.getUint32(stsz.body + 8);
        video = { width: dv.getUint16(stsd.body + 40), height: dv.getUint16(stsd.body + 42), frames, fps: frames / (dur / scale), sound: false,
            codec: String.fromCharCode(...b.subarray(stsd.body + 12, stsd.body + 16)), seconds: dur / scale };
    }
    return video && { ...video, sound };
}

/** What the run promised vs. what the saved file holds — [] = it matches. W×H exact; frames
 *  (frames−1)×2^temporal+1 (±1); fps 24×2^temporal (±0.5); a sound track. */
export function dfrResultProblems(bytes: Uint8Array | null, want: { width: number; height: number; frames: number; temporal: DfrTemporal }): string[] {
    const f = bytes ? mp4Facts(bytes) : null;
    if (!f) return ['the saved file does not open as an MP4 video'];
    const frames = dfrOutFrames(want.frames, want.temporal), fps = 24 * 2 ** want.temporal;
    return [
        (f.width !== want.width || f.height !== want.height) && `it is ${f.width}×${f.height}, asked ${want.width}×${want.height}`,
        Math.abs(f.frames - frames) > 1 && `it has ${f.frames} frames, asked ${frames}`,
        Math.abs(f.fps - fps) > 0.5 && `it plays at ${+f.fps.toFixed(2)} fps, asked ${fps}`,
        !f.sound && 'it has no sound track',
    ].filter((x): x is string => !!x);
}
