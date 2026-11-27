/* ═══════════════════════════════════════════════════════════════
   Story Town — Local Repository (localStorage)
   
   Implements ProjectRepository using browser localStorage.
   All methods wrap synchronous localStorage calls in
   Promise.resolve() to match the async interface.
   
   This is the default repository for development and
   single-user deployments. Studio users will use ApiRepository.
   ═══════════════════════════════════════════════════════════════ */

import type { Project, SequenceMode } from '@/lib/schema';
import { PROJECT_SCHEMA_VERSION } from '@/lib/schema';
import { migrateProject as runSchemaMigrations } from '@/lib/schema-migrations';
import { durableJSON, type ProjectRepository, type RestorePoint } from './repository';

const STORAGE_PREFIX = 'storytown:project:';

/**
 * Migrate legacy projects in-place.
 * Called on load — ensures all projects conform to current schema.
 */
function migrateProject(project: Project): Project {
    const raw = project as unknown as Record<string, unknown>;

    // 1. sequenceMode — map legacy storyMode → sequenceMode
    if (!project.sequenceMode) {
        if (raw.storyMode === 'montage') {
            project.sequenceMode = 'freeform' as SequenceMode;
        } else {
            project.sequenceMode = 'narrative' as SequenceMode;
        }
        delete raw.storyMode;
    }

    // 2. Run the FULL schema-migration ladder (v1→v2→v3→…) — single source of truth.
    //    (A partial ladder that stopped at v2 silently rejected every v3 project.)
    project = runSchemaMigrations(project);

    return project;
}

export class LocalRepository implements ProjectRepository {
    async loadProject(id: string): Promise<Project | null> {
        try {
            const raw = localStorage.getItem(STORAGE_PREFIX + id);
            if (!raw) return null;
            
            const project = JSON.parse(raw) as Project;
            
            // Run migration
            const migrated = migrateProject(project);
            
            // Version check (after migration)
            if (migrated.version !== PROJECT_SCHEMA_VERSION) {
                console.warn(
                    `[LocalRepository] Version mismatch: ${migrated.version} vs ${PROJECT_SCHEMA_VERSION}`
                );
                return null;
            }
            
            return migrated;
        } catch {
            return null;
        }
    }

    async saveProject(project: Project): Promise<void> {
        try {
            const key = STORAGE_PREFIX + project.id;
            localStorage.setItem(key, durableJSON(project));
        } catch (e) {
            console.warn('[LocalRepository] Failed to persist:', e);
        }
    }

    async deleteProject(id: string): Promise<void> {
        try {
            localStorage.removeItem(STORAGE_PREFIX + id);
        } catch (e) {
            console.warn('[LocalRepository] Failed to delete:', e);
        }
    }

    async listProjectIds(): Promise<string[]> {
        const ids: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key?.startsWith(STORAGE_PREFIX)) {
                ids.push(key.slice(STORAGE_PREFIX.length));
            }
        }
        return ids;
    }

    async listProjects(): Promise<Array<{ id: string; name: string; updatedAt: number }>> {
        const ids = await this.listProjectIds();
        const summaries: Array<{ id: string; name: string; updatedAt: number }> = [];
        
        for (const id of ids) {
            try {
                const raw = localStorage.getItem(STORAGE_PREFIX + id);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                summaries.push({
                    id,
                    name: parsed.name || 'Untitled',
                    updatedAt: parsed.updatedAt || 0,
                });
            } catch {
                // Skip corrupted entries
            }
        }
        
        // Sort by most recently updated
        summaries.sort((a, b) => b.updatedAt - a.updatedAt);
        return summaries;
    }

    async saveRestorePoint(point: RestorePoint): Promise<void> {
        try {
            const key = `${STORAGE_PREFIX}${point.projectId}:restore:${point.id}`;
            localStorage.setItem(key, JSON.stringify(point));
        } catch (e) {
            console.warn('[LocalRepository] Failed to save restore point:', e);
        }
    }

    async listRestorePoints(projectId: string): Promise<RestorePoint[]> {
        const points: RestorePoint[] = [];
        const prefix = `${STORAGE_PREFIX}${projectId}:restore:`;
        
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key?.startsWith(prefix)) {
                try {
                    const raw = localStorage.getItem(key);
                    if (!raw) continue;
                    const point = JSON.parse(raw) as RestorePoint;
                    points.push(point);
                } catch {
                    // Skip corrupted entries
                }
            }
        }
        
        // Sort by createdAt descending (newest first)
        points.sort((a, b) => b.createdAt - a.createdAt);
        return points;
    }

    async loadRestorePoint(projectId: string, pointId: string): Promise<RestorePoint | null> {
        try {
            const key = `${STORAGE_PREFIX}${projectId}:restore:${pointId}`;
            const raw = localStorage.getItem(key);
            if (!raw) return null;
            return JSON.parse(raw) as RestorePoint;
        } catch {
            return null;
        }
    }

    async deleteRestorePoint(projectId: string, pointId: string): Promise<void> {
        try {
            const key = `${STORAGE_PREFIX}${projectId}:restore:${pointId}`;
            localStorage.removeItem(key);
        } catch (e) {
            console.warn('[LocalRepository] Failed to delete restore point:', e);
        }
    }
}
