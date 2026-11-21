/**
 * Image Data URI Utilities
 * 
 * Handles conversion between blob URLs, raw base64, and data URIs.
 * Used by ImageEditLightbox and any component that sends images to the API.
 */

/**
 * Ensures a base64 string has a proper data URI prefix.
 * If already prefixed, returns as-is.
 * Auto-detects MIME from magic bytes when possible.
 */
export function ensureDataUrl(input: string, fallbackMime = 'image/jpeg'): string {
    if (input.startsWith('data:image/')) return input;
    if (input.startsWith('data:')) {
        // Has prefix but wrong MIME — detect from magic bytes
        const commaIdx = input.indexOf(',');
        if (commaIdx < 0) return input;
        const b64 = input.slice(commaIdx + 1);
        const mime = detectMimeFromBase64(b64) || fallbackMime;
        return `data:${mime};base64,${b64}`;
    }
    // Raw base64 — add prefix
    const mime = detectMimeFromBase64(input) || fallbackMime;
    return `data:${mime};base64,${input}`;
}

/**
 * Detect MIME type from the first few base64 characters (magic bytes).
 */
function detectMimeFromBase64(b64: string): string | null {
    if (b64.startsWith('/9j/')) return 'image/jpeg';
    if (b64.startsWith('iVBOR')) return 'image/png';
    if (b64.startsWith('UklGR')) return 'image/webp';
    if (b64.startsWith('R0lGO')) return 'image/gif';
    return null;
}

/**
 * Convert a blob URL to a data URI.
 * Handles revoked blob URLs gracefully.
 * 
 * @throws if the blob URL is revoked or unreachable
 */
export async function blobUrlToDataUrl(blobUrl: string): Promise<string> {
    const res = await fetch(blobUrl);
    if (!res.ok) throw new Error(`Blob fetch failed: ${res.status}`);
    const blob = await res.blob();
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const result = reader.result as string;
            if (!result || result.length < 100) {
                reject(new Error('Blob conversion produced empty result'));
                return;
            }
            resolve(result); // readAsDataURL already includes data:mime;base64, prefix
        };
        reader.onerror = () => reject(new Error('FileReader failed'));
        reader.readAsDataURL(blob);
    });
}

/**
 * Convert any image URL (blob, data URI, or external) to a data URI.
 * Returns the data URI or throws with a user-friendly message.
 */
export async function imageUrlToDataUrl(imageUrl: string): Promise<string> {
    if (imageUrl.startsWith('data:')) return imageUrl;

    try {
        return await blobUrlToDataUrl(imageUrl);
    } catch (err) {
        console.error('[imageUrlToDataUrl] Conversion failed:', err, 'url:', imageUrl.slice(0, 60));
        throw new Error(
            'Could not read the image for editing. The image may have expired — try re-rolling it first.'
        );
    }
}

/**
 * Convert any image URL to a data URI, downscaling if either dimension
 * exceeds maxPx. This prevents base64 payloads from blowing past the
 * API route's body-size limit (a 5604×3072 image is ~10MB base64).
 *
 * AI models cap input at 3072px anyway — there's zero quality loss.
 * Output MIME is always JPEG (much smaller than PNG for photo content).
 */
const MAX_API_PX = 3072;

export async function imageUrlToDataUrlForApi(
    imageUrl: string,
    maxPx: number = MAX_API_PX,
    quality: number = 0.92,
): Promise<string> {
    // Get the raw data URI first
    const dataUri = await imageUrlToDataUrl(imageUrl);

    // Load into an Image to check dimensions
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('Failed to decode image for downscale'));
        im.src = dataUri;
    });

    // If within limits, return as-is
    if (img.naturalWidth <= maxPx && img.naturalHeight <= maxPx) {
        return dataUri;
    }

    // Downscale preserving aspect ratio
    const scale = Math.min(maxPx / img.naturalWidth, maxPx / img.naturalHeight);
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);

    const result = canvas.toDataURL('image/jpeg', quality);
    console.log(`[downscaleForApi] ${img.naturalWidth}×${img.naturalHeight} → ${w}×${h} (${(result.length / 1024).toFixed(0)} KB)`);
    return result;
}

/**
 * Convert any image Blob to a high-quality JPEG Blob.
 * Use at the storage boundary to shrink PNGs (5-15 MB) to JPEGs (~300 KB-1.5 MB).
 * Skips conversion if the blob is already JPEG or is very small (<50 KB, likely an icon).
 *
 * @param blob  The source image blob (PNG, WebP, etc.)
 * @param quality  JPEG quality 0-1. Default 0.92 (high quality, still ~5-10x smaller than PNG).
 * @returns A JPEG blob (or the original if already JPEG / too small to bother).
 */
export async function toJpegBlob(blob: Blob, quality = 0.92): Promise<Blob> {
    // Already JPEG — no-op
    if (blob.type === 'image/jpeg' || blob.type === 'image/jpg') return blob;
    // Too small to bother (icons, placeholders)
    if (blob.size < 50_000) return blob;

    const bitmapUrl = URL.createObjectURL(blob);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const im = new Image();
            im.onload = () => resolve(im);
            im.onerror = () => reject(new Error('JPEG conversion: failed to load image'));
            im.src = bitmapUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        // White background — JPEG has no alpha, so transparent areas become white instead of black
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        const jpegBlob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
                (b) => b ? resolve(b) : reject(new Error('toBlob returned null')),
                'image/jpeg',
                quality,
            );
        });
        const ratio = ((1 - jpegBlob.size / blob.size) * 100).toFixed(0);
        console.log(`[toJpegBlob] ${blob.type} ${(blob.size / 1024).toFixed(0)} KB → JPEG ${(jpegBlob.size / 1024).toFixed(0)} KB (${ratio}% smaller)`);
        return jpegBlob;
    } finally {
        URL.revokeObjectURL(bitmapUrl);
    }
}

/**
 * Convert any image URL to a high-quality JPEG data URI.
 * Unlike imageUrlToDataUrl (which preserves the original format),
 * this always produces JPEG — ideal for storage and API payloads.
 */
export async function imageUrlToJpegDataUrl(imageUrl: string, quality = 0.92): Promise<string> {
    const dataUri = await imageUrlToDataUrl(imageUrl);
    // Already JPEG — return as-is
    if (dataUri.startsWith('data:image/jpeg')) return dataUri;

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('JPEG conversion failed'));
        im.src = dataUri;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/jpeg', quality);
}
