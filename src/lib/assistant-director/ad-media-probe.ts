/* ═══════════════════════════════════════════════════════════════
   AD media probe (honesty stack #1, deep result check, 2026-10-25)

   The result check used to confirm only that a file EXISTS (size + type).
   This opens it the way the app plays it: a picture must decode, a video/sound
   must load and have a length, and one sample frame is measured for brightness
   (all-black catch). Width/height feed the frame-shape check.

   Browser only. A probe that can't run here (no codec in this browser, timed
   out) returns null = "not checked", never a fake pass or a fake failure.
   The temporary object URL lives only for the probe and is revoked — it is
   never stored (house law: no blob: URL as a durable value).
   ═══════════════════════════════════════════════════════════════ */
import { lumaStats, type MediaProbe } from './ad-landing-check';

type Kind = 'image' | 'video' | 'audio';
type LumaFacts = { meanLuma: number; litShare: number };
const TIMEOUT_MS = 8000;
// Frame is measured at 256 px on the long side: enough to see a small subject on black (hole #44) —
// a figure filling 0.7% of 2752×1536 still lights ~250 sample pixels. Black = isBlackFrame (shared rule).
const SAMPLE = 256;

function lumaOf(src: CanvasImageSource, w: number, h: number): LumaFacts | undefined {
    try {
        const c = document.createElement('canvas');
        // Long side = SAMPLE; area-averaged ('high') so a small subject is shrunk, never skipped over.
        const k = SAMPLE / Math.max(1, w, h);
        c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        const g = c.getContext('2d', { willReadFrequently: true });
        if (!g) return undefined;
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        g.drawImage(src, 0, 0, c.width, c.height);
        return lumaStats(g.getImageData(0, 0, c.width, c.height).data);
    } catch {
        return undefined; // tainted / unreadable canvas: brightness simply isn't measured
    }
}

function withTimeout<T>(p: Promise<T>, onTimeout: () => void): Promise<T | null> {
    return new Promise((resolve) => {
        const t = setTimeout(() => { onTimeout(); resolve(null); }, TIMEOUT_MS);
        p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
    });
}

async function probeImage(b: Blob): Promise<MediaProbe> {
    try {
        const bmp = await createImageBitmap(b);
        const out: MediaProbe = { opens: true, width: bmp.width, height: bmp.height, ...lumaOf(bmp, bmp.width, bmp.height) };
        bmp.close();
        return out;
    } catch {
        return { opens: false, why: 'the picture data is damaged or not a picture' };
    }
}

function probeTimed(b: Blob, kind: 'video' | 'audio'): Promise<MediaProbe | null> {
    const el = document.createElement(kind);
    const type = b.type || (kind === 'video' ? 'video/mp4' : 'audio/mpeg');
    // This browser can't play the format at all → we can't judge the file here. Not a failure.
    if (!el.canPlayType(type)) return Promise.resolve(null);
    const url = URL.createObjectURL(b);
    const done = () => { el.removeAttribute('src'); el.load(); URL.revokeObjectURL(url); };
    // matte-to-timeline (live: a VEED WebM "not opened (timed out)"): a file that OPENED but whose frame seek never
    // landed still reports what was read (opens, size, length) — only its brightness is unmeasured.
    let opened: MediaProbe | null = null;
    const run = new Promise<MediaProbe>((resolve) => {
        el.preload = 'auto';
        el.muted = true;
        el.onerror = () => resolve({ opens: false, why: 'it does not play' });
        el.onloadedmetadata = () => {
            const durationS = Number.isFinite(el.duration) ? el.duration : undefined;
            if (kind === 'audio') { resolve({ opens: true, durationS }); return; }
            const v = el as HTMLVideoElement;
            const base: MediaProbe = { opens: true, width: v.videoWidth, height: v.videoHeight, durationS };
            opened = base;
            if (!durationS || !v.videoWidth) { resolve(base); return; }
            // Measure the middle of the shot (skips fade-ins), then the 1/4 point; the brighter one counts,
            // so a shot is only called black when it really is black.
            const marks = [durationS / 2, durationS / 4];
            let best: LumaFacts | undefined;
            const next = () => {
                const t = marks.shift();
                if (t === undefined) { resolve({ ...base, ...best }); return; }
                v.onseeked = () => {
                    const l = lumaOf(v, v.videoWidth, v.videoHeight);
                    if (l) best = { meanLuma: Math.max(best?.meanLuma ?? 0, l.meanLuma), litShare: Math.max(best?.litShare ?? 0, l.litShare) };
                    next();
                };
                v.currentTime = t;
            };
            next();
        };
        el.src = url;
    });
    return withTimeout(run, done).then((r) => { done(); return r ?? opened; });
}

/** Open a saved file for real. null = could not be checked in this browser (not a pass, not a fail). */
export async function probeMediaKey(mediaKey: string, kind: Kind): Promise<MediaProbe | null> {
    if (typeof window === 'undefined' || typeof document === 'undefined') return null;
    const { getMedia } = await import('@/lib/media-store');
    const b = await getMedia(mediaKey);
    if (!b) return null; // "no file" is already reported by the shallow check
    if (kind === 'image') return withTimeout(probeImage(b), () => {});
    return probeTimed(b, kind);
}
