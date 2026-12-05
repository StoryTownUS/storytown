/* ═══════════════════════════════════════════════════════════════
   bin-3d-sets (owner 2026-11-29) — a location's 3D set is its OWN kind of Bin item ("3D set").
   One build saves 3 files (location-set-actions, MediaKey.bibleWorldPart = `bible-world:<pid>:<eid>:<part>:<take>`):
   the 360° picture (pano), the walk-in splat (.spz) and the collision shape (.glb). The Bin shows ONE card per
   location set: the pano is the card, the splat + collider are its parts (Info panel / Download), never loose cards.
   Pure helpers — no React, no store. Identity = mediaKey / entityId, never a list position.
   Engine-agnostic: the card's engine word is read from the location's set3d.model (BinAssetCard set3dEngineWord).
   No Studio Bridge import here: project-store runs migrateSet3dAssets on open.
   ═══════════════════════════════════════════════════════════════ */

import type { BinAsset, BibleEntity, Project } from '@/lib/schema';

export type SetPart = 'splat-500k' | 'pano' | 'collider';
export const SET3D_KEY_PREFIX = 'bible-world:';
const PART_ORDER: SetPart[] = ['pano', 'splat-500k', 'collider'];

/** The part a set key holds, or null when it is not a 3D set file. Read from the END (`…:<part>:<take>`). */
export function setPartOf(mediaKey: string): SetPart | null {
    if (!mediaKey?.startsWith(SET3D_KEY_PREFIX)) return null;
    const bits = mediaKey.split(':');
    const part = bits[bits.length - 2] as SetPart;
    return PART_ORDER.includes(part) ? part : null;
}

/** `<pid>:<eid>:<take>` — the ONE build the file belongs to (its 3 parts share it). */
function buildOf(mediaKey: string): string {
    const bits = mediaKey.split(':');
    return [bits[1], bits[2], bits[bits.length - 1]].join(':');
}
/** The location id written inside a set key. */
function entityOfKey(mediaKey: string): string | undefined {
    return mediaKey.split(':')[2] || undefined;
}

/** The display-cache key of a ref's thumb. bin-3d-sets-followups: a 3D set's 360° picture has its OWN key (`@slice`) —
 *  its thumb is a straight slice (bin-set3d-thumb), and the old squashed thumb saved under `thumb:<ref>` on a
 *  device must never be shown again. ponytail: pano keys are one per take (never rewritten), so media-store's
 *  `thumb:<key>` delete-on-write needn't know `@slice`. */
export function thumbKeyOf(ref: string): string {
    return setPartOf(ref) === 'pano' ? `thumb:${ref}@slice` : `thumb:${ref}`;
}

export const isSet3dFile = (a: Pick<BinAsset, 'mediaKey'>): boolean => setPartOf(a.mediaKey) !== null;
/** The splat / collider: parts of the set card, hidden from the grid (the pano IS the card). */
export const isHiddenSetPart = (a: Pick<BinAsset, 'mediaKey'>): boolean => {
    const p = setPartOf(a.mediaKey);
    return p !== null && p !== 'pano';
};
/** The card itself (the pano of a set). */
export const isSet3dCard = (a: Pick<BinAsset, 'mediaKey' | 'type'>): boolean => a.type === 'set3d' && setPartOf(a.mediaKey) === 'pano';
/** A picture TAKEN inside a 3D set (set viewer Take picture, MediaKey.bibleSetPicture). Stays a picture. */
export const isSetPicture = (a: Pick<BinAsset, 'mediaKey'> & { tags?: string[] }): boolean =>
    a.mediaKey.startsWith('bible-set-img:') || !!a.tags?.includes('set-picture');

export const SET_PART_WORDS: Record<SetPart, string> = {
    pano: '360° picture', 'splat-500k': 'walk-in set', collider: 'collision shape',
};

/** The Bin name of each file. The pano carries the card title "<Location> — 3D set". */
export function set3dLabel(locationName: string, part: SetPart): string {
    return part === 'pano' ? `${locationName} — 3D set` : `${locationName} — 3D set — ${SET_PART_WORDS[part]}`;
}

/** A plain download file name: "Rosie's Diner 3D set.spz", "Rosie's Diner 3D set 360.jpg", "… collision.glb". */
export function set3dDownloadName(locationName: string, part: SetPart): string {
    const base = `${locationName.replace(/[\\/:*?"<>|]+/g, ' ').trim()} 3D set`;
    return part === 'pano' ? `${base} 360.jpg` : part === 'collider' ? `${base} collision.glb` : `${base}.spz`;
}

/** Every file of the SAME build as `asset` (pano first). */
export function set3dPartsOf(all: readonly BinAsset[], asset: Pick<BinAsset, 'mediaKey'>): BinAsset[] {
    if (!isSet3dFile(asset)) return [];
    const build = buildOf(asset.mediaKey);
    return all.filter((a) => isSet3dFile(a) && buildOf(a.mediaKey) === build)
        .sort((a, b) => PART_ORDER.indexOf(setPartOf(a.mediaKey)!) - PART_ORDER.indexOf(setPartOf(b.mediaKey)!));
}

/** Every Bin file of a location's 3D set(s), every build. */
export function set3dFilesOfLocation(all: readonly BinAsset[], locationId: string): BinAsset[] {
    return all.filter((a) => isSet3dFile(a) && (a.entityId ?? entityOfKey(a.mediaKey)) === locationId);
}

export function formatMB(bytes: number): string {
    return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** Total bytes of a 3D set's files (same build), read from the media vault. null = not read / unreadable.
 *  The ONE size reader: the Bin card's line AND the AD's listBin row (bin-store listBinAssets). */
export async function set3dBytes(mediaKeys: string[]): Promise<number | null> {
    const { getMedia } = await import('@/lib/media-store');
    let sum = 0;
    for (const k of mediaKeys) {
        const b = await getMedia(k).catch(() => null);
        if (!b) return null;
        sum += b.size;
    }
    return sum;
}

/** The card's small line: "360 + walk-in · World Labs Marble 1.1 · 42 MB" (missing bits are left out). */
export function set3dCardLine(engineWord: string, bytes: number | null): string {
    return ['360 + walk-in', engineWord, bytes ? formatMB(bytes) : ''].filter(Boolean).join(' · ');
}

/** Old projects (saved as type 'bible', mixed into the location's pictures): ONE-time move to type 'set3d' + the plain
 *  names. Idempotent — an asset already 'set3d' is never touched again (a later rename by the director stays).
 *  Returns the SAME project object when nothing changed (no store write, no undo step). */
export function migrateSet3dAssets(project: Project): Project {
    const assets = project.binAssets;
    if (!assets?.some((a) => a.type !== 'set3d' && isSet3dFile(a))) return project;
    const names = new Map((project.bibleEntities ?? []).map((e: BibleEntity) => [e.id, e.name]));
    return {
        ...project,
        binAssets: assets.map((a) => {
            if (a.type === 'set3d' || !isSet3dFile(a)) return a;
            const entityId = a.entityId ?? entityOfKey(a.mediaKey);
            const name = entityId ? names.get(entityId) : undefined;
            return {
                ...a, type: 'set3d' as const,
                ...(entityId ? { entityId } : {}),
                ...(name ? { label: set3dLabel(name, setPartOf(a.mediaKey)!) } : {}),
            };
        }),
    };
}
