'use client';

import { useState, useEffect } from 'react';
import { resolveMediaUrl, resolveMediaUrls, resolveThumbUrl } from '@/lib/media-url-cache';

/**
 * Resolve a single media ref (IDB key) to a blob: URL.
 * Returns null while loading, or the resolved URL.
 */
export function useMediaUrl(ref: string | undefined | null): string | null {
    const [url, setUrl] = useState<string | null>(null);

    useEffect(() => {
        if (!ref) { setUrl(null); return; }

        let cancelled = false;
        resolveMediaUrl(ref).then(resolved => {
            if (!cancelled) setUrl(resolved);
        });

        return () => { cancelled = true; };
    }, [ref]);

    return url;
}

/**
 * Resolve a media ref to a small thumbnail URL — for cards, canvas
 * nodes, and any UI that displays media below ~320px. Falls back to
 * the full-res URL for videos or when thumbnailing isn't possible.
 * DISPLAY ONLY — never feed thumb URLs to generation APIs or exports.
 */
export function useThumbUrl(ref: string | undefined | null): string | null {
    const [url, setUrl] = useState<string | null>(null);

    useEffect(() => {
        if (!ref) { setUrl(null); return; }

        let cancelled = false;
        resolveThumbUrl(ref).then(resolved => {
            if (!cancelled) setUrl(resolved);
        });

        return () => { cancelled = true; };
    }, [ref]);

    return url;
}

/**
 * Resolve multiple media refs in parallel.
 * Returns a Map<ref, blobUrl>. Re-resolves when refs change.
 */
export function useMediaUrls(refs: string[]): Map<string, string> {
    const [urlMap, setUrlMap] = useState<Map<string, string>>(new Map());

    useEffect(() => {
        if (refs.length === 0) { setUrlMap(new Map()); return; }

        let cancelled = false;
        resolveMediaUrls(refs).then(resolved => {
            if (!cancelled) setUrlMap(resolved);
        });

        return () => { cancelled = true; };
    }, [refs.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

    return urlMap;
}
