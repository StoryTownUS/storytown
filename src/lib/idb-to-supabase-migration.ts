/* ═══════════════════════════════════════════════════════════════
   Story Town — IDB → Supabase One-Time Migration
   
   Runs once after a user's first login. Copies all projects from
   the local IDB cache to Supabase so they persist across devices.
   
   Non-blocking — runs in the background after auth resolves.
   ═══════════════════════════════════════════════════════════════ */

import { IdbRepository } from './idb-repository';
import { getSupabase } from './supabase';
import { PROJECT_SCHEMA_VERSION } from './schema';
import type { Project } from './schema';
import { scopedKey } from './user-storage';

const MIGRATION_FLAG = 'supabase-migrated';

/**
 * One-time migration: push all IDB projects to Supabase.
 * Call once after auth resolves with a valid user.
 * 
 * Safe to call multiple times — checks a localStorage flag.
 * Non-blocking — logs results but never throws.
 */
export async function migrateIdbToSupabase(userId: string): Promise<void> {
    // Already done?
    const key = scopedKey(MIGRATION_FLAG);
    if (typeof localStorage !== 'undefined' && localStorage.getItem(key)) {
        return;
    }

    console.log('[migration] Starting IDB → Supabase migration…');

    try {
        const idb = new IdbRepository();
        const projectIds = await idb.listProjectIds();

        if (projectIds.length === 0) {
            console.log('[migration] No local projects to migrate.');
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(key, new Date().toISOString());
            }
            return;
        }

        const supabase = getSupabase();
        let migrated = 0;
        let skipped = 0;

        for (const id of projectIds) {
            try {
                const project = await idb.loadProject(id);
                if (!project) {
                    skipped++;
                    continue;
                }

                // Strip runtime blob URLs before pushing to cloud
                const clean = stripRuntimeFields(project);

                const { error } = await supabase
                    .from('projects')
                    .upsert(
                        {
                            id: project.id,
                            user_id: userId,
                            title: project.name || 'Untitled Project',
                            project_data: clean,
                            schema_version: PROJECT_SCHEMA_VERSION,
                            updated_at: new Date(project.updatedAt).toISOString(),
                        },
                        { onConflict: 'id' },
                    );

                if (error) {
                    console.warn(`[migration] Failed to push "${project.name}": ${error.message}`);
                    skipped++;
                } else {
                    migrated++;
                }
            } catch (e) {
                console.warn(`[migration] Error migrating project ${id}:`, e);
                skipped++;
            }
        }

        // Mark as done
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(key, new Date().toISOString());
        }

        console.log(`[migration] ✅ Complete — ${migrated} migrated, ${skipped} skipped.`);
    } catch (e) {
        console.error('[migration] Fatal error (will retry on next load):', e);
        // Don't set the flag — retry next time
    }
}

/* ─── Helper: strip runtime blob URLs ─── */

function stripRuntimeFields(project: Project): Project {
    const clone: Project = JSON.parse(JSON.stringify(project));
    for (const row of clone.shotRows) {
        delete row.imageUrl;
        delete row.videoUrl;
    }
    for (const entity of clone.bibleEntities) {
        if (entity.imageUrl?.startsWith('blob:') || entity.imageUrl?.startsWith('data:')) {
            delete entity.imageUrl;
        }
        if (entity.wardrobeImageUrl?.startsWith('blob:') || entity.wardrobeImageUrl?.startsWith('data:')) {
            delete entity.wardrobeImageUrl;
        }
    }
    return clone;
}
