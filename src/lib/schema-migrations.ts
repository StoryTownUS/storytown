/* ═══════════════════════════════════════════════════════════════
   Story Town — Schema Migrations

   Pure functions that transform a Project blob from one schema
   version to the next. Called by all repository implementations
   on load (IDB, Supabase, LocalStorage).

   Rules:
     - Idempotent: running twice produces the same result.
     - Non-destructive: copy old fields into new fields, never delete.
       Old fields are removed in Phase 3D (type contraction).
     - Repository-agnostic: takes a Project in, returns a Project out.
       Doesn't care where the blob came from.

   Supabase upgrade is lazy: cloud copy stays v1 until next user edit.
   Migration runs on every load until then. This is intentional —
   idempotency makes it safe, and avoiding a load-time cloud write
   keeps the load path side-effect-free.
   ═══════════════════════════════════════════════════════════════ */

import type { Project, ShotMedia, BinAsset } from '@/lib/schema';

/**
 * Media-store key pattern: `shot-img:projectId:shotId` (and variants with `:take-x` suffix).
 * Anything matching this pattern is a recoverable IndexedDB key.
 * blob: and data: URLs are ephemeral and die on reload — skip them.
 */
function isMediaStoreKey(url: string): boolean {
    return url.startsWith('shot-img:') || url.startsWith('shot-audio:') || url.startsWith('shot-video:');
}

/** Single version entry for deduplication */
interface VersionEntry {
    ref: string;
    generatedAt: number;
    provider?: string;
    label?: string;
}

/**
 * Migrate a v1 project to v2.
 *
 * Consolidates image version data from three possible old shapes
 * into the canonical `media.imageVersions[]` field:
 *   1. `shotRow.imageHistory[]` — extract refs that are media-store keys (skip blob: URLs)
 *   2. `shotRow.media?.versions[]` — Phase 3A old field name
 *   3. `shotRow.media?.imageVersions[]` — Phase 3A.5 canonical (may already exist)
 *
 * Audio fields intentionally not migrated — see audio architecture phase.
 */
export function migrateV1ToV2(project: Project): Project {
    let totalVersions = 0;
    let migratedShots = 0;
    let skippedBlobUrls = 0;

    for (const shot of project.shotRows) {
        // ── Collect all version entries from all sources ──
        const entryMap = new Map<string, VersionEntry>();

        // Source 1: imageHistory (oldest data shape — mostly blob URLs)
        if (shot.imageHistory && shot.imageHistory.length > 0) {
            for (const entry of shot.imageHistory) {
                if (isMediaStoreKey(entry.url)) {
                    if (!entryMap.has(entry.url)) {
                        entryMap.set(entry.url, {
                            ref: entry.url,
                            generatedAt: entry.generatedAt || 0,
                            provider: entry.provider,
                            label: undefined, // imageHistory doesn't have labels
                        });
                    }
                } else {
                    skippedBlobUrls++;
                }
            }
        }

        // Source 2: media.versions (Phase 3A old field name)
        const media = shot.media;
        if (media?.versions && media.versions.length > 0) {
            for (let i = 0; i < media.versions.length; i++) {
                const ref = media.versions[i];
                if (!entryMap.has(ref)) {
                    // Try to find matching meta from the old versionMeta array
                    const meta = media.versionMeta?.[i];
                    entryMap.set(ref, {
                        ref,
                        generatedAt: meta?.generatedAt || 0,
                        provider: meta?.provider,
                        label: meta?.label,
                    });
                }
            }
        }

        // Source 3: media.imageVersions (Phase 3A.5 canonical — already correct)
        if (media?.imageVersions && media.imageVersions.length > 0) {
            for (let i = 0; i < media.imageVersions.length; i++) {
                const ref = media.imageVersions[i];
                if (!entryMap.has(ref)) {
                    const meta = media.imageVersionMeta?.[i];
                    entryMap.set(ref, {
                        ref,
                        generatedAt: meta?.generatedAt || 0,
                        provider: meta?.provider,
                        label: meta?.label,
                    });
                }
            }
        }

        // ── Deduplicate and sort by generatedAt ──
        if (entryMap.size === 0) continue;

        const sorted = Array.from(entryMap.values()).sort((a, b) => a.generatedAt - b.generatedAt);

        // ── Write canonical fields ──
        if (!shot.media) {
            shot.media = {} as ShotMedia;
        }
        shot.media.imageVersions = sorted.map(e => e.ref);
        shot.media.imageVersionMeta = sorted.map((e, i) => ({
            ref: e.ref,
            generatedAt: e.generatedAt,
            provider: e.provider,
            label: e.label || `Take ${String.fromCharCode(65 + i)}`,
        }));

        totalVersions += sorted.length;
        migratedShots++;
    }

    // Stamp version
    project.version = 2;

    if (migratedShots > 0 || skippedBlobUrls > 0) {
        console.log(
            `[schema-migration] v1→v2: migrated ${migratedShots} shots, ` +
            `${totalVersions} image versions recovered, ` +
            `${skippedBlobUrls} imageHistory entries skipped (ephemeral blob URLs)`
        );
    }

    return project;
}

/**
 * Migrate a v2 project to v3.
 *
 * Indexes existing media (shot images/videos, transition clips, bible entity images)
 * as BinAsset entries on `project.binAssets[]`. This makes every existing piece of
 * media discoverable in the Bin without changing any blob storage.
 *
 * Idempotent: skips if `binAssets` is already populated with entries.
 */
export function migrateV2ToV3(project: Project): Project {
    // Skip if already populated (migration already ran)
    if (project.binAssets && project.binAssets.length > 0) {
        project.version = 3;
        return project;
    }

    // Lazy import to avoid circular dependency at module init
    const { indexExistingMedia } = require('@/lib/bin-store');
    const newAssets: BinAsset[] = indexExistingMedia(project);

    project.binAssets = [...(project.binAssets || []), ...newAssets];
    if (!project.binFolders) project.binFolders = [];
    project.version = 3;

    if (newAssets.length > 0) {
        console.log(
            `[schema-migration] v2→v3: indexed ${newAssets.length} existing media as BinAsset entries`
        );
    }

    return project;
}

/**
 * Run all pending migrations on a project blob.
 * Idempotent — each step checks version before running.
 */
export function migrateProject(project: Project): Project {
    let p = project;
    if (!p.version || p.version < 2) {
        p = migrateV1ToV2(p);
    }
    if (p.version < 3) {
        p = migrateV2ToV3(p);
    }
    return p;
}
