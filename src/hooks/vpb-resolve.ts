/**
 * Utilities for resolving image URLs (data URIs, blob URLs, HTTP URLs)
 * to base64 or data-URI format for backend transit.
 */

/** Resolve any image source to raw base64 string. Returns '' if unresolvable. */
export async function resolveToBase64(imageUrl: string): Promise<string> {
    if (!imageUrl) return '';
    if (imageUrl.startsWith('data:')) {
        return imageUrl.split(',')[1] || '';
    }
    try {
        const res = await fetch(imageUrl);
        const blob = await res.blob();
        return new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve((reader.result as string).split(',')[1] || '');
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
        });
    } catch {
        console.warn('[VPB] Failed to resolve image URL to base64:', imageUrl.slice(0, 80));
        return '';
    }
}

/** Like resolveToBase64 but returns a full data:... URI (for providers that parse the data URI). */
export async function resolveToBase64AsDataUri(imageUrl: string): Promise<string> {
    if (!imageUrl) return '';
    if (imageUrl.startsWith('data:')) return imageUrl;
    try {
        const res = await fetch(imageUrl);
        const blob = await res.blob();
        return new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
        });
    } catch {
        return '';
    }
}

/**
 * Resolve a blob: URL to a proper data URI with auto-detected MIME type.
 * Pass-through for non-blob URLs.
 */
export async function resolveToDataUrl(url: string): Promise<string> {
    // Already a data URI — pass through
    if (url.startsWith('data:')) return url;

    // blob: or http(s): — fetch and convert to base64 data URI
    if (url.startsWith('blob:') || url.startsWith('http://') || url.startsWith('https://')) {
        try {
            const r = await fetch(url);
            if (!r.ok) {
                console.warn(`[resolveToDataUrl] Fetch failed (${r.status}) for: ${url.slice(0, 80)}`);
                // Dead blob or unreachable URL — return '' so downstream
                // knows the ref is gone (NOT the raw URL, which is useless server-side).
                return '';
            }
            const b = await r.blob();
            return new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.onload = () => {
                    let result = reader.result as string;
                    // Fix lost MIME types: detect actual image format from base64 magic bytes
                    if (result && !result.startsWith('data:image/')) {
                        const b64Start = result.indexOf(',');
                        if (b64Start > -1) {
                            const b64Prefix = result.slice(b64Start + 1, b64Start + 9);
                            let detectedMime = 'image/png'; // safe default
                            if (b64Prefix.startsWith('/9j/'))  detectedMime = 'image/jpeg';
                            else if (b64Prefix.startsWith('iVBOR')) detectedMime = 'image/png';
                            else if (b64Prefix.startsWith('UklGR')) detectedMime = 'image/webp';
                            else if (b64Prefix.startsWith('R0lGO')) detectedMime = 'image/gif';
                            result = `data:${detectedMime};base64,${result.slice(b64Start + 1)}`;
                            console.log('[resolveToDataUrl] Auto-fixed MIME type →', detectedMime);
                        }
                    }
                    resolve(result);
                };
                reader.onerror = () => {
                    console.warn('[resolveToDataUrl] FileReader error for:', url.slice(0, 80));
                    resolve(url);
                };
                reader.readAsDataURL(b);
            });
        } catch (err) {
            console.warn('[resolveToDataUrl] Failed to convert URL to data URI:', url.slice(0, 80), err);
            return ''; // Return '' — the ref is unresolvable
        }
    }

    // Unknown scheme — return as-is
    return url;
}

/**
 * Compress a data URI image to max `maxDim` px (longest edge) as JPEG.
 * Returns a much smaller data URI suitable for API transit.
 * Falls back to the original if compression fails (e.g. SSR/no Canvas).
 */
export async function compressDataUri(
    dataUri: string,
    maxDim = 2048,
    quality = 0.80,
): Promise<string> {
    if (!dataUri || !dataUri.startsWith('data:image/')) return dataUri;
    if (typeof document === 'undefined') return dataUri; // SSR guard

    return new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
            try {
                let w = img.naturalWidth;
                let h = img.naturalHeight;

                // Only downscale — never upscale
                if (w > maxDim || h > maxDim) {
                    const ratio = Math.min(maxDim / w, maxDim / h);
                    w = Math.round(w * ratio);
                    h = Math.round(h * ratio);
                }

                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (!ctx) { resolve(dataUri); return; }

                ctx.drawImage(img, 0, 0, w, h);
                const compressed = canvas.toDataURL('image/jpeg', quality);
                const savings = Math.round((1 - compressed.length / dataUri.length) * 100);
                console.log(`[compressDataUri] ${dataUri.length} → ${compressed.length} chars (${savings}% smaller, ${w}x${h}px)`);
                resolve(compressed);
            } catch {
                resolve(dataUri);
            }
        };
        img.onerror = () => resolve(dataUri);
        img.src = dataUri;
    });
}

/**
 * Resolve a URL to a compressed data URI ready for API transit.
 * Combines resolveToDataUrl + compressDataUri in one call.
 */
export async function resolveAndCompress(url: string, maxDim = 2048): Promise<string> {
    const dataUri = await resolveToDataUrl(url);
    if (!dataUri) return '';
    return compressDataUri(dataUri, maxDim);
}
