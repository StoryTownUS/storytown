/* ═══════════════════════════════════════════════════════════════
   Story Town — IndexedDB Repository
   
   Implements ProjectRepository using IndexedDB instead of
   localStorage. No size limits. Async-native.
   
   Migration:
     On first use, automatically copies any projects from
     localStorage (LocalRepository format) into IndexedDB,
     then removes the localStorage entries.
   ═══════════════════════════════════════════════════════════════ */

import type { Project } from '@/lib/schema';
import { PROJECT_SCHEMA_VERSION } from '@/lib/schema';
import { migrateProject } from '@/lib/schema-migrations';
import { durableJSON, type ProjectRepository, type RestorePoint } from './repository';
import { scopedIdbName } from './user-storage';

const DB_NAME_RAW = 'storytown-projects';
const DB_VERSION = 2;
const STORE_NAME = 'projects';
const RESTORE_POINTS_STORE = 'restorePoints';
const LS_PREFIX = 'storytown:project:';
const MIGRATION_FLAG = 'storytown:idb-migrated';

/* ─── Open DB ─── */

function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(scopedIdbName(DB_NAME_RAW), DB_VERSION);
        request.onupgradeneeded = (event) => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
            // Create restore points store (v2)
            if (event.oldVersion < 2 && !db.objectStoreNames.contains(RESTORE_POINTS_STORE)) {
                const rpStore = db.createObjectStore(RESTORE_POINTS_STORE, { keyPath: 'id' });
                rpStore.createIndex('projectId', 'projectId', { unique: false });
                rpStore.createIndex('projectId_createdAt', 'projectId', { unique: false });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/* ─── One-time migration from localStorage ─── */

async function migrateFromLocalStorage(db: IDBDatabase): Promise<void> {
    // Only run once
    if (typeof localStorage === 'undefined') return;
    if (localStorage.getItem(MIGRATION_FLAG)) return;

    const keysToMigrate: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(LS_PREFIX)) {
            keysToMigrate.push(key);
        }
    }

    if (keysToMigrate.length === 0) {
        localStorage.setItem(MIGRATION_FLAG, 'true');
        return;
    }

    console.log(`[idb-repository] Migrating ${keysToMigrate.length} project(s) from localStorage to IndexedDB...`);

    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    for (const key of keysToMigrate) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) continue;
            const project = JSON.parse(raw) as Project;
            store.put(raw, project.id); // store as JSON string for consistency
        } catch {
            console.warn(`[idb-repository] Failed to migrate key: ${key}`);
        }
    }

    await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });

    // Remove localStorage entries after successful migration
    for (const key of keysToMigrate) {
        try { localStorage.removeItem(key); } catch { /* ignore */ }
    }

    localStorage.setItem(MIGRATION_FLAG, 'true');
    console.log(`[idb-repository] ✅ Migration complete — ${keysToMigrate.length} project(s) moved to IndexedDB`);
}

/* ─── Repository Implementation ─── */

export class IdbRepository implements ProjectRepository {
    private _migrated = false;

    private async ensureMigrated(): Promise<IDBDatabase> {
        const db = await openDB();
        if (!this._migrated) {
            try {
                await migrateFromLocalStorage(db);
            } catch (e) {
                console.warn('[idb-repository] Migration failed (non-fatal):', e);
            }
            this._migrated = true;
        }
        return db;
    }

    async loadProject(id: string): Promise<Project | null> {
        try {
            const db = await this.ensureMigrated();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).get(id);
                req.onsuccess = () => {
                    db.close();
                    if (!req.result) { resolve(null); return; }
                    try {
                        let project = typeof req.result === 'string'
                            ? JSON.parse(req.result) as Project
                            : req.result as Project;
                        
                        // Phase 3B: migrate old schema versions before checking
                        if ((project.version ?? 0) < PROJECT_SCHEMA_VERSION) {
                            // Run the FULL migration ladder (v1→v2→v3→…) via the single
                            // source of truth — not a hand-rolled partial ladder. (A partial
                            // ladder that stopped at v2 silently rejected every v3 project.)
                            project = migrateProject(project);
                            // Re-save migrated project so migration only runs once
                            this.saveProject(project).catch(e =>
                                console.warn('[IdbRepository] Failed to persist migrated project:', e)
                            );
                        }

                        if (project.version !== PROJECT_SCHEMA_VERSION) {
                            console.warn(`[IdbRepository] Version mismatch after migration: ${project.version} vs ${PROJECT_SCHEMA_VERSION} — skipping project ${project.id}`);
                            resolve(null);
                            return;
                        }
                        console.log('[IdbRepository] ✅ Loaded:', project.id, project.name);
                        resolve(project);
                    } catch {
                        resolve(null);
                    }
                };
                req.onerror = () => { db.close(); reject(req.error); };
            });
        } catch {
            return null;
        }
    }

    async saveProject(project: Project): Promise<void> {
        try {
            const db = await openDB();
            console.log('[IdbRepository] Saving project:', project.id, project.name, 'version:', project.version);
            return new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(durableJSON(project), project.id);
                tx.oncomplete = () => { db.close(); console.log('[IdbRepository] ✅ Save complete:', project.id); resolve(); };
                tx.onerror = () => { db.close(); console.error('[IdbRepository] ❌ Save error:', tx.error); reject(tx.error); };
            });
        } catch (e) {
            console.error('[IdbRepository] Failed to persist:', e);
            throw e; // loud: the caller rings the bell (never a silent failed save)
        }
    }

    async deleteProject(id: string): Promise<void> {
        try {
            const db = await openDB();
            await new Promise<void>((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).delete(id);
                tx.oncomplete = () => { db.close(); resolve(); };
                tx.onerror = () => { db.close(); reject(tx.error); };
            });
            
            // Clean up all media blobs for this project from IndexedDB + cloud.
            // Was a hardcoded list of 4 type prefixes — missed output-video,
            // transition-video, import-*, mod-*, etc., and cloud deletion only
            // covered keys this browser's IDB knew about (orphan bug).
            // purgeProjectMedia matches every local type AND lists the cloud
            // bucket server-side.
            try {
                const { purgeProjectMedia } = await import('@/lib/media-store');
                await purgeProjectMedia(id);
            } catch { /* non-fatal */ }
        } catch (e) {
            console.warn('[IdbRepository] Failed to delete:', e);
        }
    }

    async listProjectIds(): Promise<string[]> {
        try {
            const db = await this.ensureMigrated();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).getAllKeys();
                req.onsuccess = () => {
                    db.close();
                    resolve((req.result as string[]).filter(k => typeof k === 'string'));
                };
                req.onerror = () => { db.close(); reject(req.error); };
            });
        } catch {
            return [];
        }
    }

    async listProjects(): Promise<Array<{ id: string; name: string; updatedAt: number; shotCount?: number; imageCount?: number }>> {
        try {
            const db = await this.ensureMigrated();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).getAll();
                req.onsuccess = () => {
                    db.close();
                    const summaries: Array<{ id: string; name: string; updatedAt: number; shotCount?: number; imageCount?: number }> = [];
                    for (const raw of req.result) {
                        try {
                            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                            // Count shots with images (either legacy imageUrl or media.imageRef)
                            const shots = parsed.shotRows || parsed.shots || [];
                            const withImages = shots.filter((s: any) => s.imageUrl || s.media?.imageRef);
                            summaries.push({
                                id: parsed.id,
                                name: parsed.name || 'Untitled',
                                updatedAt: parsed.updatedAt || 0,
                                shotCount: shots.length,
                                imageCount: withImages.length,
                            });
                        } catch { /* skip corrupted */ }
                    }
                    summaries.sort((a, b) => b.updatedAt - a.updatedAt);
                    resolve(summaries);
                };
                req.onerror = () => { db.close(); reject(req.error); }
            });
        } catch {
            return [];
        }
    }

    async saveRestorePoint(point: RestorePoint): Promise<void> {
        try {
            const db = await openDB();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(RESTORE_POINTS_STORE, 'readwrite');
                // TRAP: this store has keyPath 'id' — pass the RECORD (id inside), never (string, key): that throws DataError.
                tx.objectStore(RESTORE_POINTS_STORE).put(JSON.parse(durableJSON(point)));
                tx.oncomplete = () => { db.close(); resolve(); };
                tx.onerror = () => { db.close(); reject(tx.error); };
            });
        } catch (e) {
            console.error('[IdbRepository] Failed to save restore point:', e);
            throw e;
        }
    }

    async listRestorePoints(projectId: string): Promise<RestorePoint[]> {
        try {
            const db = await openDB();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(RESTORE_POINTS_STORE, 'readonly');
                const index = tx.objectStore(RESTORE_POINTS_STORE).index('projectId');
                const req = index.getAll(IDBKeyRange.only(projectId));
                req.onsuccess = () => {
                    db.close();
                    const points: RestorePoint[] = [];
                    for (const raw of req.result) {
                        try {
                            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                            points.push(parsed as RestorePoint);
                        } catch { /* skip corrupted */ }
                    }
                    // Sort by createdAt descending (newest first)
                    points.sort((a, b) => b.createdAt - a.createdAt);
                    resolve(points);
                };
                req.onerror = () => { db.close(); reject(req.error); };
            });
        } catch {
            return [];
        }
    }

    async loadRestorePoint(projectId: string, pointId: string): Promise<RestorePoint | null> {
        try {
            const db = await openDB();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(RESTORE_POINTS_STORE, 'readonly');
                const req = tx.objectStore(RESTORE_POINTS_STORE).get(pointId);
                req.onsuccess = () => {
                    db.close();
                    if (!req.result) { resolve(null); return; }
                    try {
                        const parsed = typeof req.result === 'string' ? JSON.parse(req.result) : req.result;
                        const point = parsed as RestorePoint;
                        // Verify it belongs to the requested project
                        if (point.projectId !== projectId) {
                            console.warn('[IdbRepository] Restore point projectId mismatch');
                            resolve(null);
                            return;
                        }
                        resolve(point);
                    } catch {
                        resolve(null);
                    }
                };
                req.onerror = () => { db.close(); reject(req.error); };
            });
        } catch {
            return null;
        }
    }

    async deleteRestorePoint(_projectId: string, pointId: string): Promise<void> {
        try {
            const db = await openDB();
            await new Promise<void>((resolve, reject) => {
                const tx = db.transaction(RESTORE_POINTS_STORE, 'readwrite');
                tx.objectStore(RESTORE_POINTS_STORE).delete(pointId);
                tx.oncomplete = () => { db.close(); resolve(); };
                tx.onerror = () => { db.close(); reject(tx.error); };
            });
        } catch (e) {
            console.warn('[IdbRepository] Failed to delete restore point:', e);
        }
    }
}
