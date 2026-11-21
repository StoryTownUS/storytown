/* VIDEO REFS — pure helpers the manifests share to put reference pictures on the wire.
   Imports types only (manifests import this; it must never import the registry — cycle). */
import type { VideoGenerationRequest, VideoReferenceImage } from './types';

/** The request's reference pictures, refusing loudly over the maker's cap (never a silent drop). */
export function refsOf(req: VideoGenerationRequest, engine: string, max?: number): VideoReferenceImage[] {
    const refs = (req.referenceImages ?? []).filter(r => r && typeof r.url === 'string' && r.url);
    if (max !== undefined && refs.length > max) {
        throw new Error(`${engine} takes at most ${max} reference picture${max === 1 ? '' : 's'} (got ${refs.length}). Nothing was sent.`);
    }
    return refs;
}

/** One group per Story Bible entry, first-seen order — the entry's picture first, then its wardrobe. */
export function refsByEntity(refs: readonly VideoReferenceImage[]): Array<{ label: string; urls: string[] }> {
    const groups = new Map<string, { label: string; urls: string[] }>();
    for (const r of refs) {
        const g = groups.get(r.entityId);
        if (g) g.urls.push(r.url);
        else groups.set(r.entityId, { label: r.role === 'wardrobe' ? r.label.replace(/\s+—\s+wardrobe$/, '') : r.label, urls: [r.url] });
    }
    return [...groups.values()];
}
