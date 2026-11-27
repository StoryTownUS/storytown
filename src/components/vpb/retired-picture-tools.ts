/* The on-open sweep of retired picture tool cards (2026-10-17 Crop + Variation → the Image editor;
   2026-11-10 also every `reframe-recook-*` card a Bin take's Recook used to build).
   Pure: says which cards go and which RESULT pictures must stay as normal picture cards — never lose a picture. */

import { editResultName } from '@/lib/bin-naming';

type CardLike = { id: string; type?: string; position: { x: number; y: number }; data?: Record<string, unknown> };
type CableLike = { source: string; target: string; targetHandle?: string | null };

const RETIRED = new Set(['crop', 'variation']);

/** A retired card: a Crop / Variation tool card, a legacy crop-only card (crop data, no tool key), or a Recook-built card.
 *  ONLY these — every modifier tool shares the reframeNode shell (and many carry modifierKind 'reframe' + crop data). */
export function isRetiredPictureTool(n: CardLike): boolean {
    if (n.type !== 'reframeNode') return false;
    const d = n.data ?? {};
    // A Recook-built card goes ONLY when it is a crop (no tool key, a retired key, or crop data) — a Recooked
    // Upscale / Grade / Edit card is a real tool card with the director's settings and stays (Axon review 2026-11-10).
    if (n.id.startsWith('reframe-recook-')) return !d.toolKey || RETIRED.has(String(d.toolKey)) || !!d.crop;
    if (RETIRED.has(String(d.toolKey ?? ''))) return true;
    return !d.toolKey && !!d.crop;
}

/** Cards to remove + picture cards to ADD for a retired card's own result (`croppedMediaKey`) that no card on the
 *  canvas shows yet. Results already on the canvas (wired child cards) simply stay. Identity by id / mediaKey. */
export function sweepRetiredPictureTools(nodes: CardLike[], edges: CableLike[]): { gone: string[]; keep: CardLike[] } {
    const goneCards = nodes.filter(isRetiredPictureTool);
    const shown = new Set(nodes.map(n => n.data?.mediaKey).filter((k): k is string => typeof k === 'string'));
    const keep: CardLike[] = [];
    for (const c of goneCards) {
        const key = c.data?.croppedMediaKey;
        if (typeof key !== 'string' || !key || shown.has(key)) continue;
        shown.add(key);
        const inId = edges.find(e => e.target === c.id && (!e.targetHandle || e.targetHandle === 'image-in'))?.source;
        const src = nodes.find(n => n.id === inId)?.data;
        const srcName = (src?.label as string | undefined) || (src?.slateName as string | undefined);
        keep.push({
            id: `import-${c.id}`,
            type: 'importNode',
            position: { ...c.position },
            data: { label: editResultName(srcName, { tool: 'crop' }), mediaKey: key, imageUrl: null, mediaType: 'image' },
        });
    }
    return { gone: goneCards.map(c => c.id), keep };
}
