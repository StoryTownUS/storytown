/* ═══════════════════════════════════════════════════════════════
   reports/capture — a picture of the screen for "Report a bug".
   Library: modern-screenshot 4.7.0 (MIT), loaded ONLY by dynamic import() so it
   never ships in a page bundle until someone asks for a picture.
   NOT html2canvas: it fails on our CSS ("unsupported color function lab").
   Every failure throws plain words ("Couldn't take a picture of the screen: …").
   Speed notes (what we tried and why) live in ./MAP.md.
   ═══════════════════════════════════════════════════════════════ */

import { REPORT_LIMITS } from './contract';

/** Longest side of the picture, in pixels. */
export const CAPTURE_MAX_SIDE = 1600;
/** Remote images that take longer than this are drawn as an empty box instead of waiting. */
const CAPTURE_FETCH_TIMEOUT_MS = 4000;
const QUALITY_STEPS = [0.7, 0.6, 0.5, 0.4, 0.3, 0.2] as const;

/** Bytes a base64 data: URL decodes to (no decode needed). */
export function dataUrlBytes(dataUrl: string): number {
    const comma = dataUrl.indexOf(',');
    const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
    const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    return Math.floor((b64.length * 3) / 4) - pad;
}

/** Scale that brings (w × h) down so the longest side ≤ maxSide (never up). */
export function fitScale(w: number, h: number, maxSide = CAPTURE_MAX_SIDE): number {
    const longest = Math.max(w, h, 1);
    return Math.min(1, maxSide / longest);
}

/** Encode a canvas as JPEG, lowering quality (then size) until it fits REPORT_LIMITS.screenshotBytes. */
function canvasToLimitedJpeg(canvas: HTMLCanvasElement): string {
    let src = canvas;
    for (let shrink = 0; shrink < 4; shrink++) {
        for (const q of QUALITY_STEPS) {
            const url = src.toDataURL('image/jpeg', q);
            if (!url.startsWith('data:image/jpeg')) throw new Error('this browser could not make a JPEG');
            if (dataUrlBytes(url) <= REPORT_LIMITS.screenshotBytes) return url;
        }
        // Still too big at the lowest quality: halve the pixels and try again.
        const half = document.createElement('canvas');
        half.width = Math.max(1, Math.round(src.width * 0.7));
        half.height = Math.max(1, Math.round(src.height * 0.7));
        const ctx = half.getContext('2d');
        if (!ctx) throw new Error('the browser has no 2D canvas');
        ctx.drawImage(src, 0, 0, half.width, half.height);
        src = half;
    }
    throw new Error('the picture stayed too big to send even at the lowest quality');
}

/** Skip what can't or shouldn't be drawn: the report dialog itself (data-report-skip), iframes,
 *  and absolutely/fixed positioned elements that sit fully off the screen (canvas cards far away —
 *  removing them can't shift what IS on screen, because they're out of the normal flow). */
function keepNode(node: Node): boolean {
    if (!(node instanceof Element)) return true;
    if (node.hasAttribute('data-report-skip')) return false;
    const tag = node.tagName;
    if (tag === 'IFRAME' || tag === 'NOSCRIPT' || tag === 'SCRIPT') return false;
    if (node instanceof HTMLElement) {
        // Inline style / class only — no getComputedStyle per node (that is what made capture slow).
        const pos = node.style.position || '';
        const isOut = pos === 'absolute' || pos === 'fixed' || node.classList.contains('react-flow__node');
        if (isOut) {
            const r = node.getBoundingClientRect();
            if (r.right < 0 || r.bottom < 0 || r.left > window.innerWidth || r.top > window.innerHeight) return false;
        }
    }
    return true;
}

/** A picture of what's on the screen now, as data:image/jpeg (≤ REPORT_LIMITS.screenshotBytes). */
export async function captureScreen(): Promise<string> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        throw new Error("Couldn't take a picture of the screen: there is no screen here.");
    }
    try {
        const { domToCanvas } = await import('modern-screenshot');
        const w = window.innerWidth;
        const h = window.innerHeight;
        const canvas = await domToCanvas(document.body, {
            // Only the visible window, not the whole scroll height.
            width: w,
            height: h,
            scale: fitScale(w, h),
            backgroundColor: getComputedStyle(document.body).backgroundColor || '#0b0b0f',
            // Fonts: embedding every web font was the single slowest step; system fallback is fine for a bug picture.
            font: false,
            filter: keepNode,
            timeout: CAPTURE_FETCH_TIMEOUT_MS,
            fetch: { requestInit: { cache: 'force-cache' } },
            drawImageInterval: 0,
            features: { copyScrollbar: false, restoreScrollPosition: false },
        });
        // Render ONCE, then re-encode from the same canvas — never re-draw the page to shrink.
        return canvasToLimitedJpeg(canvas);
    } catch (e) {
        const why = e instanceof Error && e.message ? e.message : String(e || 'unknown error');
        throw new Error(`Couldn't take a picture of the screen: ${why}`);
    }
}

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('the file could not be read as a picture'));
        img.src = src;
    });
}

/** "Attach a picture": a JPEG/PNG file → data:image/jpeg shrunk to the same limit as captureScreen. */
export async function fileToScreenshot(file: File): Promise<string> {
    if (file.type !== 'image/jpeg' && file.type !== 'image/png') {
        throw new Error(`Couldn't attach that picture: only JPEG or PNG files can be attached (this one is ${file.type || 'an unknown type'}).`);
    }
    const url = URL.createObjectURL(file);
    try {
        const img = await loadImage(url);
        const scale = fitScale(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('the browser has no 2D canvas');
        // JPEG has no transparency — paint white under PNG alpha so it doesn't turn black.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvasToLimitedJpeg(canvas);
    } catch (e) {
        const why = e instanceof Error && e.message ? e.message : String(e || 'unknown error');
        throw new Error(`Couldn't attach that picture: ${why}`);
    } finally {
        // Temporary read only — the durable copy is the data: URL that gets sent.
        URL.revokeObjectURL(url);
    }
}
