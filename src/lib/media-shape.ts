/* ═══════════════════════════════════════════════════════════════
   MEDIA SHAPE IS DATA (owner 2026-11-13: "a card already has its aspect ratio and resolution the
   moment it is made — how can the zoomed-out one differ?").

   Every picture / video's real W×H is saved on the project, by its MediaKey (`project.mediaShapes`),
   the moment it lands: `putMedia` (media-store — the ONE write door every generation, import,
   upscale/grade output and frame export goes through) awaits `rememberMediaShape` BEFORE it returns,
   so a card made after the save already has its shape before it is ever drawn.
   Older media: `backfillMediaShapes(keys)` reads each missing one ONCE from the vault and saves it.
   Cards (StCard full + light) and Arrange read this first; DOM measuring is the last resort and
   then saves what it saw (`saveMediaShape`).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';

export type Px = { w: number; h: number };

const good = (w: unknown, h: unknown): Px | null => {
    const W = Number(w), H = Number(h);
    return Number.isFinite(W) && Number.isFinite(H) && W > 0 && H > 0 ? { w: Math.round(W), h: Math.round(H) } : null;
};

/** Thumbs are display caches of another key (same shape) — never recorded on their own. */
const recordable = (key: string) => !!key && !key.startsWith('thumb:');

/** A picture's / video's real W×H read from its bytes; null for sound or anything that won't decode (no DOM). */
export async function readMediaShape(blob: Blob): Promise<Px | null> {
    const type = blob.type || '';
    if (type.startsWith('image/') && typeof createImageBitmap === 'function') {
        const bmp = await createImageBitmap(blob);
        try { return good(bmp.width, bmp.height); } finally { bmp.close?.(); }
    }
    if (type.startsWith('video/') && typeof document !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const url = URL.createObjectURL(blob);
        try {
            return await new Promise<Px | null>((resolve) => {
                const v = document.createElement('video');
                const t = setTimeout(() => resolve(null), 10_000);   // ponytail: metadata that never arrives = unknown, not a hang
                v.preload = 'metadata'; v.muted = true;
                v.onloadedmetadata = () => { clearTimeout(t); resolve(good(v.videoWidth, v.videoHeight)); };
                v.onerror = () => { clearTimeout(t); resolve(null); };
                v.src = url;
            });
        } finally { URL.revokeObjectURL(url); }
    }
    return null;
}

/** Save shapes on the open project, in ONE store write. Unchanged entries skipped. */
export function saveMediaShapes(entries: ReadonlyArray<[string, Px]>): void {
    const st = useProjectStore.getState();
    const have = st.project?.mediaShapes ?? {};
    const fresh = entries.filter(([k, p]) => recordable(k) && good(p.w, p.h) && !(have[k]?.[0] === p.w && have[k]?.[1] === p.h));
    if (fresh.length) st.setMediaShapes(fresh.map(([k, p]) => [k, [p.w, p.h]]));
}
export const saveMediaShape = (key: string, px: Px) => saveMediaShapes([[key, px]]);

/** The write door's half (media-store `putMedia`): read the landed bytes' W×H and save it on the record. A read
 *  that fails is said in the console (never blocks the save — the card then measures and saves later). */
export async function rememberMediaShape(key: string, blob: Blob): Promise<void> {
    if (!recordable(key)) return;
    try {
        const px = await readMediaShape(blob);
        if (px) saveMediaShape(key, px);
    } catch (e) {
        console.warn(`[media-shape] couldn't read the size of ${key} — the card will measure it:`, e);
    }
}

/** The known shape of a key as CSS "W / H" (undefined = not on the record yet). */
export function shapeOfKey(key: string | null | undefined): string | undefined {
    const p = key ? useProjectStore.getState().project?.mediaShapes?.[key] : undefined;
    return p ? `${p[0]} / ${p[1]}` : undefined;
}
export function useShapeOfKey(key: string | null | undefined): string | undefined {
    const p = useProjectStore(s => (key ? s.project?.mediaShapes?.[key] : undefined));
    return p ? `${p[0]} / ${p[1]}` : undefined;
}

/** One-time backfill: every listed key without a shape is read ONCE from the vault and saved. Serial (one file at
 *  a time), saved in batches. ponytail: reads the whole blob (IDB, cloud if not local); a 1000-card film costs one
 *  read per card ONCE — later opens skip every key already on the record. */
const tried = new Set<string>();
export async function backfillMediaShapes(keys: Iterable<string>, read: (key: string) => Promise<Blob | null> = defaultRead): Promise<number> {
    const missing = [...new Set(keys)].filter(k => recordable(k) && !shapeOfKey(k) && !tried.has(k));
    missing.forEach(k => tried.add(k));   // once per session: a file that can't be read isn't retried on every change
    let got: Array<[string, Px]> = [];
    let saved = 0;
    for (const k of missing) {
        try {
            const blob = await read(k);
            const px = blob ? await readMediaShape(blob) : null;
            if (px) got.push([k, px]);
        } catch (e) {
            console.warn(`[media-shape] backfill: couldn't read ${k}:`, e);
        }
        if (got.length >= 25) { saveMediaShapes(got); saved += got.length; got = []; }
    }
    if (got.length) { saveMediaShapes(got); saved += got.length; }
    return saved;
}
async function defaultRead(key: string): Promise<Blob | null> {
    const { getMedia } = await import('./media-store');
    return getMedia(key);
}
