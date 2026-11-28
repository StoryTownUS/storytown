/* ═══════════════════════════════════════════════════════════════
   Performance actions — ONE function per job (2026-10-18). the owner: "we should not have two doors".
   Lip-sync and Performance transfer were done three ways (the shot panel, the canvas Performance node and the AD,
   each with its own request). Now every door calls these. Keys come from the user's key bag only (BYOK),
   errors are loud, the caller decides how to keep the result (a take, the Bin, the canvas).
   ═══════════════════════════════════════════════════════════════ */
import { getProviderConfig } from '@/lib/providerStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

/** Every key the routes may use, from the user's key bag (the routes pick the provider). */
function keyBag(): Record<string, string> {
    const cfg = getProviderConfig() as unknown as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(cfg)) if (typeof v === 'string' && v) out[k] = v;
    if (cfg.comfyEnabled) out.comfyEnabled = 'true';
    return out;
}

export interface PerfResult { videoUrl: string; provider: string; raw: Record<string, unknown>;
    /** The SAME model ran on another door than the card's — the plain line to say ("Replicate is out of credits — …"). */
    doorLine?: string;
    /** GPU lip-sync: what REALLY ran (maker-readback) — settings + the words the encoder read. */
    madeWith?: import('@/lib/maker-readback').MadeWith }

/** Where GPU lip-sync's maker-setting choices live (maker-choices runId): one per shot, by the shot's id. */
export const lipsyncRunId = (shotId: string) => `lipsync:${shotId}`;

/** Max bytes we will inline as base64 before shipping a clip to the API route (next.config bodySizeLimit 50mb). */
export const MAX_INLINE_BYTES = 50_000_000;

/** H-RUN-96: the bytes of a browser-local source (blob: / MediaKey), or null when it is hosted / unreadable. The card
 *  checks this BEFORE the click: a source over MAX_INLINE_BYTES can't be sent (said on the card, nothing spent). */
export async function localMediaBytes(src: string | undefined): Promise<number | null> {
    const raw = (src || '').trim();
    if (!raw || /^https?:\/\//i.test(raw)) return null;
    try {
        if (raw.startsWith('data:')) return Math.floor((raw.length - raw.indexOf(',') - 1) * 3 / 4);
        if (raw.startsWith('blob:')) return (await (await fetch(raw)).blob()).size;
        const { getMedia } = await import('@/lib/media-store');
        return (await getMedia(raw))?.size ?? null;
    } catch { return null; }
}

/** The send-limit refusal for a source, or null when it fits. */
export async function tooLargeToSend(src: string | undefined, kind: 'video' | 'image' | 'audio'): Promise<string | null> {
    const n = await localMediaBytes(src);
    return n != null && n > MAX_INLINE_BYTES ? `This ${kind} is ${(n / 1e6).toFixed(0)} MB — StoryTown can send up to ${MAX_INLINE_BYTES / 1e6} MB from this browser. Nothing was spent.` : null;
}

/** H-RUN-95: the real pixels of the picture / clip a lip-sync goes onto (the card says the size it makes), or undefined. */
export async function measureSourcePixels(url: string | undefined, kind: 'video' | 'image'): Promise<{ w: number; h: number } | undefined> {
    if (!url || typeof document === 'undefined') return undefined;
    try {
        const { probeMedia } = await import('@/components/vpb/ltx/clip-ai');
        const p = await probeMedia(url, kind);
        return p.width && p.height ? { w: p.width, h: p.height } : undefined;
    } catch { return undefined; }
}

/**
 * t_6b699641: a Bin clip / reference image reaches us as a public URL, a data:
 * URI, a browser `blob:` URL, or a bare MediaKey. The SERVER cannot read the
 * last two (blob: is page-local; a MediaKey lives in this browser's IndexedDB),
 * so read the bytes HERE and return a data: URI. Public URLs and data: URIs
 * pass straight through.
 */
async function toReadableMedia(src: string | undefined, kind: 'video' | 'image' | 'audio'): Promise<string | undefined> {
    const raw = (src || '').trim();
    if (!raw) return src;
    if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;

    // blob: URL (or a MediaKey string) → read bytes in-page.
    let blob: Blob;
    if (raw.startsWith('blob:')) {
        blob = await (await fetch(raw)).blob();
    } else {
        // Bare MediaKey — resolve from the local media store (IDB + cloud).
        const { getMedia } = await import('@/lib/media-store');
        const fromIdb = await getMedia(raw);
        if (!fromIdb) {
            throw new Error(
                `Could not read this ${kind} from the Bin (key "${raw}"). ` +
                `Open the clip once so it loads, or re-save it, then try again.`,
            );
        }
        blob = fromIdb;
    }
    if (blob.size > MAX_INLINE_BYTES) {
        throw new Error(`This ${kind} is too large to send (>50MB). Use a hosted (cdn-backed) ${kind}.`);
    }
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error(`Could not read this ${kind}'s bytes.`));
        reader.readAsDataURL(blob);
    });
}

async function post(route: string, body: Record<string, unknown>, what: string): Promise<PerfResult> {
    const res = await fetch(route, { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ ...body, providerKeys: keyBag() }) });
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (!res.ok) throw new Error((data.friendly as string) || (data.error as string) || `${what} failed (HTTP ${res.status}).`);
    const videoUrl = data.videoUrl as string | undefined;
    if (!videoUrl) throw new Error(`${what} returned no video.`);
    try { (await import('@/lib/fetchAI')).recordUsageFromResponse(data); } catch { /* ledger is best-effort */ }
    return { videoUrl, provider: (data.provider as string) || what, raw: data };
}

/** The REAL length of a voice clip in seconds (decoded in this browser), or null when it can't be read. Lip-sync bills
 *  per second of the voice — never an assumed 10 s. */
export async function measureAudioSeconds(url: string): Promise<number | null> {
    try {
        const Ctx = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
        if (!Ctx) return null;
        const src = /^https?:\/\//i.test(url) ? `/api/proxy-media?url=${encodeURIComponent(url)}` : url;
        const res = await fetch(src);
        if (!res.ok) return null;
        const ctx = new Ctx();
        try { const d = (await ctx.decodeAudioData(await res.arrayBuffer())).duration; return Number.isFinite(d) && d > 0 ? d : null; }
        finally { void ctx.close(); }
    } catch (err) {
        console.warn('[lip-sync] could not measure the voice length', err);
        return null;
    }
}

/** Lip-sync: make a portrait picture (or an existing video) speak an audio clip. URLs may be data: or https:.
 *  SOUND-GRID: the sound decider picks the cell (`engine` = the card's cell id / engine words; empty = best
 *  available) from the voice's REAL length (`seconds`, else measured here), the size and what it goes onto. The
 *  server re-decides and runs exactly that cell through the Studio Bridge, or refuses loudly. */
type LipSyncAsk = { audioUrl: string; imageUrl?: string; videoUrl?: string; resolution?: string; task?: string; engine?: string; seconds?: number; source?: { w: number; h: number };
    /** GPU lip-sync: whose maker-setting choices run (maker-choices runId, e.g. lipsyncRunId(shot.id)). */
    choicesRunId?: string };

/** GRID-GAPS: the lip-sync card's question BEFORE the run — the decided cell for this voice (its REAL length), this
 *  size and what it goes onto, plus every engine with its ready answer (the shot panel's engine menu). The run
 *  (`lipSync`) asks the same thing with the same inputs, so the card's words and price are the run's. */
export async function decideLipSync(o: LipSyncAsk) {
    if (!o.audioUrl) throw new Error('Lip-sync needs the voice audio first.');
    if (!o.imageUrl && !o.videoUrl) throw new Error('Lip-sync needs a portrait picture or a video.');
    const seconds = o.seconds ?? (await measureAudioSeconds(o.audioUrl)) ?? undefined;
    const resolution = o.resolution || '720p';
    const [{ soundCell }, { browserTruthContextNow }] = await Promise.all([import('@/lib/studio-bridge/sound-cell'), import('@/lib/studio-bridge/browser-truth')]);
    const source = o.source ?? await measureSourcePixels(o.videoUrl || o.imageUrl, o.videoUrl ? 'video' : 'image');
    const tooBig = (await tooLargeToSend(o.videoUrl, 'video')) ?? (await tooLargeToSend(o.imageUrl, 'image')) ?? (await tooLargeToSend(o.audioUrl, 'audio'));
    const cell = tooBig ? { error: tooBig, options: [] }
        : soundCell('lipsync', o.engine, { seconds, resolution, onto: o.videoUrl ? 'video' : 'image', ...(source ? { source } : {}) }, await browserTruthContextNow());
    return { cell, seconds, resolution };
}

export async function lipSync(o: LipSyncAsk): Promise<PerfResult> {
    const { cell, resolution } = await decideLipSync(o);
    if ('error' in cell) throw new Error(cell.error);
    const { assertRanSoundCell } = await import('@/lib/studio-bridge/sound-cell');
    // H-RUN-93 (live 2026-11-11: Sync Lipsync 2.0 failed — "Shot 1 is stored locally"): a browser-only source
    // (blob: / MediaKey) is read into bytes HERE, the same as performance transfer; the server hosts it on the
    // engine's own CDN (fal: manifests/lipsync.ts) before the run. A blob: URL never reaches the server.
    const [audioUrl, imageUrl, videoUrl] = await Promise.all([
        toReadableMedia(o.audioUrl, 'audio'), toReadableMedia(o.imageUrl, 'image'), toReadableMedia(o.videoUrl, 'video'),
    ]);
    // GPU lip-sync (owner rule 2026-11-14): the door's maker-setting choices for the cell's recipe run with it.
    const recipe = cell.send.local ? cell.cellId.split('|')[1] : null;
    const makerSettings = recipe && o.choicesRunId ? (await import('@/lib/maker-choices')).choicesFor({ runId: o.choicesRunId }, recipe) : undefined;
    const out = await post('/api/route-lipsync', {
        capability: o.videoUrl ? 'video-lipsync' : 'audio-to-lipsync',
        audioUrl, imageUrl: imageUrl || undefined, videoUrl: videoUrl || undefined,
        resolution, duration: cell.send.seconds, cellId: cell.cellId, task: o.task,
        ...(makerSettings && Object.keys(makerSettings).length ? { makerSettings } : {}),
    }, cell.words);
    assertRanSoundCell(cell, out.raw);
    const madeWith = out.raw.madeWith as PerfResult['madeWith'];
    return madeWith ? { ...out, madeWith } : out;
}

/** Performance transfer: a driving video's performance onto a character picture (or reimagined by words).
 *  VIDEO-GRID: `cell` = THE video decider's answer (videoCell, job 'video-to-video', ability 'performance-transfer')
 *  — the engine the card showed. Its cell id + exact send (seconds, size) ride the body; the server re-decides with
 *  its key bag, runs ONLY that cell through the Studio Bridge, and refuses anything else loudly. An answer from
 *  another provider is refused here (ranAnotherCell). `extra` carries the canvas node's fine controls (strength,
 *  pose/depth…, keyframes, HDR). */
export async function transferPerformance(o: {
    cell: import('@/components/vpb/ltx/video-cell').VideoCell;
    drivingVideoUrl: string; characterImageUrl?: string; referenceImageUrls?: string[]; prompt?: string;
    task?: string; extra?: Record<string, unknown>;
}): Promise<PerfResult> {
    if (!o.drivingVideoUrl) throw new Error('Performance transfer needs the performance video first.');
    if (!o.cell?.pick) throw new Error('Performance transfer needs the engine the card showed. Nothing was spent.');

    // t_6b699641: read any browser-local source (blob:/MediaKey) into bytes HERE so
    // the server (and ultimately the maker) can read it. Already-public/data: pass through.
    const drivingVideoUrl = await toReadableMedia(o.drivingVideoUrl, 'video') || o.drivingVideoUrl;
    const characterImageUrl = o.characterImageUrl ? await toReadableMedia(o.characterImageUrl, 'image') : undefined;
    const referenceImageUrls = o.referenceImageUrls?.length
        ? await Promise.all(o.referenceImageUrls.map(r => toReadableMedia(r, 'image')))
        : o.referenceImageUrls;

    const out = await post('/api/route-perf-transfer', {
        ...(o.extra ?? {}),
        cell: o.cell.pick,
        drivingVideoUrl, characterImageUrl: characterImageUrl || '',
        referenceImageUrls, prompt: o.prompt,
        duration: o.cell.send.seconds, resolution: o.cell.send.resolution, task: o.task,
    }, o.cell.words);
    const { ranAnotherCell } = await import('@/components/vpb/ltx/video-cell');
    // same-model-doors-tools: the SAME model on its other door (no key / no credits / maker down) comes back with its
    // plain line (`doorLine`) — kept, and the line rides the result. Any other cell is still refused.
    const { sameModelCells } = await import('@/lib/studio-bridge/same-model-doors');
    const ranCell = typeof out.raw.cell === 'string' ? out.raw.cell : '';
    const sameModel = ranCell !== o.cell.pick && typeof out.raw.doorLine === 'string' && sameModelCells(o.cell.pick).includes(ranCell);
    const swap = sameModel ? '' : ranAnotherCell(o.cell, typeof out.raw.providerId === 'string' ? out.raw.providerId : undefined);
    if (swap) throw new Error(swap);
    if (sameModel) {
        (await import('@/stores/error-log-store')).bell(out.raw.doorLine as string, 'warning', undefined, 'perf-transfer'); // every door (panel, node, AD) says it
        return { ...out, doorLine: out.raw.doorLine as string };
    }
    if (out.raw.cell !== o.cell.pick) throw new Error(`The clip came back from ${String(out.raw.cell || 'an unnamed engine')}, not ${o.cell.words} as shown on the card, so it was not kept. That provider may still have charged for it — check Settings → Usage.`);
    return out;
}
