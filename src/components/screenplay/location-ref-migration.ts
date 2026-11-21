/* ═══════════════════════════════════════════════════════════════
   Location pictures: Writer's Room → Bible (owner 2026-10-29: "Location References go to the Bible").

   The Story tab no longer has its own "Location References" uploader. Pictures that were attached there
   (they live in ScreenplayEditor's `locationRefImages`, filled by loading a .storytown file) move into the
   matching Bible location's Reference Photos (`referenceImageUrls`, max 5).

   planLocationRefMigration — PURE: match by name (case/space-insensitive), max 5, no duplicates,
     unmatched names returned (never dropped).
   migrateLocationRefsToBible — applies the plan: a data:/blob: picture is stored through putMediaToBin under
     a MediaKey (house law: never a blob/data URL as a saved value), then updateLocation writes the keys.
   ═══════════════════════════════════════════════════════════════ */

import { MediaKey } from '@/lib/schema';

/** Max reference photos per Bible location (same cap as the Bible's own uploader). */
export const MAX_LOCATION_REFS = 5;

/** "INT. Kitchen" vs "int.  KITCHEN" → same key. Case- and whitespace-insensitive. */
export function normLocName(name: string): string {
    return (name || '').toLowerCase().replace(/\s+/g, '');
}

export interface MigrationLocation {
    id: string;
    name: string;
    referenceImageUrls?: string[];
    referenceImageUrl?: string;
}

export interface LocationRefMove {
    /** Name as written in the Writer's Room (key of locationRefImages). */
    name: string;
    /** The picture as held now (data:/blob:/http/MediaKey). */
    source: string;
    /** The value written into the Bible (a MediaKey for data:/blob:, else the source as-is). */
    stored: string;
}

export interface LocationRefUpdate {
    locId: string;
    referenceImageUrls: string[];
    added: LocationRefMove[];
}

export interface LocationRefPlan {
    updates: LocationRefUpdate[];
    /** Writer's Room names with no Bible location — kept in locationRefImages, reported once. */
    unmatched: string[];
    /** Matched but the location already had 5 pictures — kept in locationRefImages, not added. */
    overflow: string[];
    /** Already in the Bible location (same picture / same key) — nothing to add, safe to drop from Write. */
    present: string[];
}

/** A picture that must be stored as a file first (never saved as-is). */
export function needsMediaStore(url: string): boolean {
    return url.startsWith('data:') || url.startsWith('blob:');
}

/** The deterministic MediaKey a moved picture is stored under (same input = same key → re-running adds nothing). */
export function locationRefMediaKey(projectId: string, locId: string, name: string): string {
    const slug = normLocName(name).replace(/[^a-z0-9_-]/g, '_') || 'loc';
    return MediaKey.bibleReference(projectId, `${locId}:locref-${slug}`);
}

export function currentRefs(loc: MigrationLocation): string[] {
    return loc.referenceImageUrls ?? (loc.referenceImageUrl ? [loc.referenceImageUrl] : []);
}

/** PURE. `storedValue(name, source, locId)` = what goes into the Bible for that picture. */
export function planLocationRefMigration(
    locationRefImages: Record<string, string>,
    locations: MigrationLocation[],
    storedValue: (name: string, source: string, locId: string) => string,
): LocationRefPlan {
    const byName = new Map<string, MigrationLocation>();
    for (const l of locations) {
        const k = normLocName(l.name);
        if (k && !byName.has(k)) byName.set(k, l);
    }
    const work = new Map<string, LocationRefUpdate>();
    const unmatched: string[] = [];
    const overflow: string[] = [];
    const present: string[] = [];
    for (const [name, source] of Object.entries(locationRefImages)) {
        if (!source) continue;
        const loc = byName.get(normLocName(name));
        if (!loc) { unmatched.push(name); continue; }
        const upd = work.get(loc.id) ?? { locId: loc.id, referenceImageUrls: [...currentRefs(loc)], added: [] };
        const stored = storedValue(name, source, loc.id);
        if (upd.referenceImageUrls.includes(stored) || upd.referenceImageUrls.includes(source)) { present.push(name); work.set(loc.id, upd); continue; }
        if (upd.referenceImageUrls.length >= MAX_LOCATION_REFS) { overflow.push(name); work.set(loc.id, upd); continue; }
        upd.referenceImageUrls.push(stored);
        upd.added.push({ name, source, stored });
        work.set(loc.id, upd);
    }
    return { updates: [...work.values()].filter((u) => u.added.length > 0), unmatched, overflow, present };
}

export interface MigrateDeps {
    projectId: string;
    locations: MigrationLocation[];
    /** Store bytes durably (putMediaToBin). */
    putMedia: (blob: Blob, meta: { mediaKey: string; type: 'bible'; label: string; entityId: string }) => Promise<unknown>;
    /** Write the Bible location (bibleActions.updateLocation). */
    updateLocation: (locId: string, updates: { referenceImageUrls: string[]; referenceImageUrl?: string }) => void;
    /** Bell (error log) — called at most once per problem kind. */
    bell: (message: string, detail?: string) => void;
    /** data:/blob: → Blob. */
    toBlob?: (url: string) => Promise<Blob>;
}

/** Applies the plan. Returns the plan actually applied (a failed picture is left out and rung loudly). */
export async function migrateLocationRefsToBible(
    locationRefImages: Record<string, string>,
    deps: MigrateDeps,
): Promise<LocationRefPlan> {
    const toBlob = deps.toBlob ?? (async (u: string) => (await fetch(u)).blob());
    const plan = planLocationRefMigration(locationRefImages, deps.locations, (name, source, locId) =>
        needsMediaStore(source) ? locationRefMediaKey(deps.projectId, locId, name) : source);
    const failed: string[] = [];
    for (const upd of plan.updates) {
        const ok: LocationRefMove[] = [];
        for (const mv of upd.added) {
            if (mv.stored === mv.source) { ok.push(mv); continue; }
            try {
                const blob = await toBlob(mv.source);
                await deps.putMedia(blob, { mediaKey: mv.stored, type: 'bible', label: `${mv.name} — reference`, entityId: upd.locId });
                ok.push(mv);
            } catch (err) {
                failed.push(`${mv.name}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        const dropped = new Set(upd.added.filter((m) => !ok.includes(m)).map((m) => m.stored));
        upd.referenceImageUrls = upd.referenceImageUrls.filter((u) => !dropped.has(u));
        upd.added = ok;
        if (ok.length > 0) deps.updateLocation(upd.locId, { referenceImageUrls: upd.referenceImageUrls, referenceImageUrl: upd.referenceImageUrls[0] });
    }
    if (plan.unmatched.length > 0) {
        deps.bell(`${plan.unmatched.length} location picture${plan.unmatched.length === 1 ? '' : 's'} had no Bible location: ${plan.unmatched.join(', ')}`);
    }
    if (plan.overflow.length > 0) {
        deps.bell(`${plan.overflow.length} location picture${plan.overflow.length === 1 ? '' : 's'} not moved — the Bible location already has ${MAX_LOCATION_REFS}: ${plan.overflow.join(', ')}`);
    }
    if (failed.length > 0) deps.bell(`${failed.length} location picture${failed.length === 1 ? '' : 's'} could not be saved to the Bible`, failed.join('\n'));
    return { ...plan, updates: plan.updates.filter((u) => u.added.length > 0) };
}
