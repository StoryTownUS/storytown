/* ═══════════════════════════════════════════════════════════════
   Story Town — Supabase Repository
   
   Implements ProjectRepository with Supabase as source of truth
   and IDB as a read-through cache.
   
   WRITE flow:
     project-store → SupabaseRepository.saveProject()
       ├→ IDB (cache — immediate)
       └→ Supabase (truth — debounced/async)
   
   READ flow:
     project-store → SupabaseRepository.loadProject()
       ├→ IDB (cache hit → return)
       └→ Supabase (cache miss → fetch → cache → return)
   
   DELETE flow:
     ├→ Supabase
     ├→ IDB
     └→ media-store blobs
   ═══════════════════════════════════════════════════════════════ */

import { isDevLocalProject } from './dev-local-project';
import type { Project } from '@/lib/schema';
import { PROJECT_SCHEMA_VERSION } from '@/lib/schema';
import { migrateProject } from '@/lib/schema-migrations';
import type { ProjectRepository, RestorePoint } from './repository';
import { IdbRepository } from './idb-repository';
import { getSupabase } from './supabase';
import { isRealProject } from './project-has-work';
import { parseCloudProjectRefusal, cloudProjectRefusalWords } from './plan-limits';

/* ─── Supabase write debounce (prevents hammering on every keystroke) ─── */

const CLOUD_DEBOUNCE_MS = 3000;
const _cloudTimers = new Map<string, ReturnType<typeof setTimeout>>();

function debounceCloudSave(projectId: string, fn: () => Promise<void>): void {
    const existing = _cloudTimers.get(projectId);
    if (existing) clearTimeout(existing);
    _cloudTimers.set(
        projectId,
        setTimeout(() => {
            _cloudTimers.delete(projectId);
            fn().catch(async (e) => {
                console.error('[SupabaseRepo] Cloud save failed:', e);
                try {
                    const { useErrorLogStore } = await import('@/stores/error-log-store');
                    useErrorLogStore.getState().log(
                        'Your project was saved on this computer, but NOT to your account online.',
                        `${e instanceof Error ? e.message : String(e)} — it will retry on your next change.`,
                        'Cloud save',
                    );
                } catch { /* console.error above still records it */ }
            });
        }, CLOUD_DEBOUNCE_MS),
    );
}

/* ─── Repository Implementation ─── */

export class SupabaseRepository implements ProjectRepository {
    private userId: string;
    private idbCache: IdbRepository;

    constructor(userId: string) {
        this.userId = userId;
        this.idbCache = new IdbRepository();
    }

    /* ─── SAVE ─── */

    async saveProject(project: Project): Promise<void> {
        // 1. Write to IDB immediately (fast local cache)
        await this.idbCache.saveProject(project);
        if (isDevLocalProject(project.id)) return;   // dev test film: local only, never synced/counted

        // 2. Debounce the Supabase write
        debounceCloudSave(project.id, async () => {
            const supabase = getSupabase();

            // Strip runtime-only fields before sending to cloud
            const cleanProject = this.stripRuntimeFields(project);

            // Safety valve: check payload size (Supabase free tier times out on very large rows)
            const payload = JSON.stringify(cleanProject);
            const sizeMB = payload.length / (1024 * 1024);
            if (sizeMB > 4) {
                console.warn(`[SupabaseRepo] ⚠️ Payload very large (${sizeMB.toFixed(1)} MB) for "${project.name}". Consider pruning imageHistory or unused bin assets.`);
            }

            // Last edit wins, by the project's own edit clock: a browser holding an older copy must never
            // overwrite newer work saved from another browser on the same account.
            const { data: remote } = await supabase
                .from('projects')
                .select('project_data->updatedAt')
                .eq('id', project.id)
                .eq('user_id', this.userId)
                .maybeSingle();
            const remoteEditedAt = Number((remote as { updatedAt?: number } | null)?.updatedAt ?? 0);
            if (remoteEditedAt > (project.updatedAt ?? 0)) {
                console.warn(`[SupabaseRepo] Not saving ${project.id.slice(0, 8)}… — your account online has newer work (${new Date(remoteEditedAt).toISOString()} > ${new Date(project.updatedAt ?? 0).toISOString()}). Reload to get it.`);
                try {
                    const { useErrorLogStore } = await import('@/stores/error-log-store');
                    useErrorLogStore.getState().log(
                        'Not saved online: your account has newer work from another computer.',
                        'Reload this page to get the latest copy before editing — otherwise this copy would erase it.',
                        'Cloud save',
                    );
                } catch { /* console.warn above still records it */ }
                return;
            }

            const { error } = await supabase
                .from('projects')
                .upsert(
                    {
                        id: project.id,
                        user_id: this.userId,
                        title: project.name || 'Untitled Project',
                        project_data: cleanProject,
                        // Job 51: empty "Untitled" projects never count toward the cloud limit.
                        is_real: isRealProject(project),
                        schema_version: PROJECT_SCHEMA_VERSION,
                        updated_at: new Date().toISOString(),
                    },
                    { onConflict: 'id' },
                );

            if (error) {
                console.error('[SupabaseRepo] Cloud save error:', error.message);
                // Loud (the owner's rule): the project is safe on this computer, but the
                // cloud copy is behind — say so in the bell instead of only the console.
                try {
                    const { useErrorLogStore } = await import('@/stores/error-log-store');
                    // Job 51: the server refused one cloud project too many (009 trigger). The
                    // number is the SERVER's (plan_limits, seeded from plans.ts) — never typed here.
                    const refused = parseCloudProjectRefusal(error.message);
                    if (refused) {
                        const w = cloudProjectRefusalWords(refused.limit);
                        useErrorLogStore.getState().log(w.message, w.detail, 'Cloud save', 'error');
                        return;
                    }
                    useErrorLogStore.getState().log(
                        'Your project was saved on this computer, but NOT to your account online.',
                        `${error.message} — it will retry on your next change.`,
                        'Cloud save',
                    );
                } catch { /* the console.error above still records it */ }
            } else {
                console.log(`[SupabaseRepo] ☁️ Saved: ${project.name} (${project.id.slice(0, 8)}…) [${sizeMB.toFixed(1)} MB]`);
            }
        });
    }

    /* ─── LOAD ─── */

    async loadProject(id: string): Promise<Project | null> {
        // Same account = same files, in every browser. The local copy is a CACHE, never the truth:
        // the cloud is asked every open, and whichever copy was saved last wins. (Before this, a browser
        // that had any local copy never asked the cloud again — two browsers on one account drifted apart.)
        const cached = await this.idbCache.loadProject(id);
        if (isDevLocalProject(id)) return cached;   // dev test film: local only — the cloud never has it, never ask
        const supabase = getSupabase();
        const { data, error } = await supabase
            .from('projects')
            .select('project_data, updated_at')
            .eq('id', id)
            .eq('user_id', this.userId)
            .maybeSingle();   // no row ≠ error (.single() made it "Cannot coerce the result to a single JSON object")

        // No cloud row yet (a new project whose first cloud save is still pending): the local copy IS the
        // project — nothing newer can exist online, so this is not an error and says nothing.
        if (!error && !data && cached) return cached;
        if (error || !data?.project_data) {
            if (cached) {
                // Offline or cloud error: use the local copy, but say so — never a silent stale open.
                console.warn(`[SupabaseRepo] Cloud unreachable — opening local copy of ${id.slice(0, 8)}…:`, error?.message || 'no data');
                try {
                    const { useErrorLogStore } = await import('@/stores/error-log-store');
                    useErrorLogStore.getState().log(
                        'Opened the copy saved on this computer — your account online could not be reached.',
                        `${error?.message || 'no data'} — newer work from another computer may be missing until you reload online.`,
                        'Cloud open',
                    );
                } catch { /* console.warn above still records it */ }
                return cached;
            }
            console.warn('[SupabaseRepo] Cloud load failed:', error?.message || 'no data');
            return null;
        }

        const cloudSavedAt = data.updated_at ? new Date(data.updated_at).getTime() : 0;
        const cloudProject = data.project_data as Project;
        const cloudEditedAt = Math.max(cloudSavedAt, cloudProject.updatedAt ?? 0);
        if (cached && (cached.updatedAt ?? 0) >= cloudEditedAt) {
            console.log(`[SupabaseRepo] Local copy is current: ${id.slice(0, 8)}…`);
            return cached;
        }
        if (cached) console.log(`[SupabaseRepo] Cloud is newer (${new Date(cloudEditedAt).toISOString()} > ${new Date(cached.updatedAt ?? 0).toISOString()}) — taking the cloud copy of ${id.slice(0, 8)}…`);

        let project = cloudProject;

        // Phase 3B: migrate old schema versions before checking
        // Supabase upgrade is lazy — cloud copy stays v1 until next user edit.
        // Migration runs on every cloud-load until then. This is intentional:
        // idempotency makes it safe, and avoiding a load-time cloud write
        // keeps the load path side-effect-free.
        if ((project.version ?? 0) < PROJECT_SCHEMA_VERSION) {
            // Full migration ladder via the single source of truth (v1→v2→v3→…).
            project = migrateProject(project);
        }

        if (project.version !== PROJECT_SCHEMA_VERSION) {
            console.warn(`[SupabaseRepo] Schema mismatch after migration: ${project.version} vs ${PROJECT_SCHEMA_VERSION}`);
            return null;
        }

        // Populate IDB cache for next time (saves migrated version)
        await this.idbCache.saveProject(project);

        return project;
    }

    /* ─── DELETE ─── */

    async deleteProject(id: string): Promise<void> {
        // Cancel any pending cloud save
        const timer = _cloudTimers.get(id);
        if (timer) {
            clearTimeout(timer);
            _cloudTimers.delete(id);
        }

        // 1. Delete from Supabase
        const supabase = getSupabase();
        const { error } = await supabase
            .from('projects')
            .delete()
            .eq('id', id)
            .eq('user_id', this.userId);

        // 2. Delete from IDB cache + media blobs (even if cloud errored —
        //    the local copy must go)
        await this.idbCache.deleteProject(id);

        if (error) {
            console.error('[SupabaseRepo] Cloud delete error:', error.message);
            // Honest failure: callers must not report success when the
            // cloud row survived (it would resurrect on the next list)
            throw new Error(`Cloud delete failed: ${error.message}`);
        }
        console.log(`[SupabaseRepo] ☁️ Deleted: ${id.slice(0, 8)}…`);
    }

    /* ─── LIST ─── */

    async listProjectIds(): Promise<string[]> {
        const supabase = getSupabase();
        const { data, error } = await supabase
            .from('projects')
            .select('id')
            .eq('user_id', this.userId);

        if (error) {
            console.warn('[SupabaseRepo] Failed to list IDs:', error.message);
            // Fallback to IDB
            return this.idbCache.listProjectIds();
        }

        return (data ?? []).map(row => row.id);
    }

    async listProjects(): Promise<Array<{ id: string; name: string; updatedAt: number; shotCount?: number; imageCount?: number }>> {
        const supabase = getSupabase();
        const { data, error } = await supabase
            .from('projects')
            .select('id, title, updated_at, project_data')
            .eq('user_id', this.userId)
            .order('updated_at', { ascending: false });

        if (error) {
            console.warn('[SupabaseRepo] Failed to list projects:', error.message);
            // Fallback to IDB
            return this.idbCache.listProjects();
        }

        return (data ?? []).map(row => {
            const pd = row.project_data as Project | null;
            const shots = pd?.shotRows || [];
            const withImages = shots.filter((s: any) => s.imageUrl || s.media?.imageRef);
            return {
                id: row.id,
                name: row.title || pd?.name || 'Untitled',
                updatedAt: row.updated_at ? new Date(row.updated_at).getTime() : 0,
                shotCount: shots.length,
                imageCount: withImages.length,
            };
        });
    }

    /**
     * Strip runtime-only blob URLs and oversized data URIs before sending to Supabase.
     * media.imageRef keys are fine (they're string keys into IndexedDB).
     * But blob:/data: URLs must NOT be persisted to cloud — they're huge and ephemeral.
     */
    private stripRuntimeFields(project: Project): Project {
        const clone: Project = JSON.parse(JSON.stringify(project));

        const isRuntime = (url?: string) =>
            !!url && (url.startsWith('blob:') || url.startsWith('data:'));

        // ── Shot rows ──
        for (const row of clone.shotRows) {
            // Deprecated runtime blob URLs
            delete row.imageUrl;
            delete row.videoUrl;

            // imageHistory may contain data URIs (generated images before media-store)
            if (row.imageHistory) {
                row.imageHistory = row.imageHistory.filter(h => !isRuntime(h.url));
                if (row.imageHistory.length === 0) delete row.imageHistory;
            }

            // audioHistory — same treatment
            if (row.audioHistory) {
                row.audioHistory = row.audioHistory.filter(h => !isRuntime(h.url));
                if (row.audioHistory.length === 0) delete row.audioHistory;
            }

            // Reference images — runtime blob URLs
            if (row.referenceImageUrls) {
                row.referenceImageUrls = row.referenceImageUrls.filter(u => !isRuntime(u));
                if (row.referenceImageUrls.length === 0) delete row.referenceImageUrls;
            }

            // resolvedRefs contain runtime blob URLs (re-created from mediaKey on boot)
            if (row.resolvedRefs) {
                for (const group of [row.resolvedRefs.characters, row.resolvedRefs.locations, row.resolvedRefs.objects]) {
                    for (const ref of group || []) {
                        if (isRuntime(ref.imageUrl)) ref.imageUrl = '';
                    }
                }
            }
        }

        // ── Bible entities ──
        for (const entity of clone.bibleEntities) {
            // Main image — keep only if it's a media-store key (not blob:/data:)
            if (isRuntime(entity.imageUrl)) {
                delete entity.imageUrl;
            }
            if (isRuntime(entity.wardrobeImageUrl)) {
                delete entity.wardrobeImageUrl;
            }

            // Character looks — strip runtime display URLs
            if (entity.looks) {
                for (const look of entity.looks) {
                    if (isRuntime(look.imageUrl)) {
                        delete look.imageUrl;
                    }
                }
            }

            // Location zones — strip runtime display URLs
            if (entity.zones) {
                for (const zone of entity.zones) {
                    if (isRuntime(zone.imageUrl)) {
                        delete zone.imageUrl;
                    }
                }
            }
        }

        return clone;
    }

    /**
     * Flush all pending cloud saves immediately.
     * Called before logout to prevent data loss.
     */
    async flushPendingSaves(): Promise<void> {
        // Cancel timers — the save will be done immediately
        for (const [projectId, timer] of _cloudTimers.entries()) {
            clearTimeout(timer);
            _cloudTimers.delete(projectId);
            if (isDevLocalProject(projectId)) continue;

            // Load from IDB and save to cloud immediately
            const project = await this.idbCache.loadProject(projectId);
            if (project) {
                const supabase = getSupabase();
                const cleanProject = this.stripRuntimeFields(project);
                const { error } = await supabase
                    .from('projects')
                    .upsert({
                        id: project.id,
                        user_id: this.userId,
                        title: project.name || 'Untitled Project',
                        project_data: cleanProject,
                        is_real: isRealProject(project),
                        schema_version: PROJECT_SCHEMA_VERSION,
                        updated_at: new Date().toISOString(),
                    }, { onConflict: 'id' });
                if (error) {
                    // Never silent: same bell line as saveProject (local copy is safe).
                    console.error('[SupabaseRepo] Flush save error:', error.message);
                    const refused = parseCloudProjectRefusal(error.message);
                    const w = refused
                        ? cloudProjectRefusalWords(refused.limit)
                        : { message: 'Your project was saved on this computer, but NOT to your account online.', detail: error.message };
                    try {
                        const { useErrorLogStore } = await import('@/stores/error-log-store');
                        useErrorLogStore.getState().log(w.message, w.detail, 'Cloud save', 'error');
                    } catch { /* console.error above still records it */ }
                }
            }
        }
    }

    async saveRestorePoint(point: RestorePoint): Promise<void> {
        // 1. Write to IDB immediately (fast local cache)
        await this.idbCache.saveRestorePoint(point);
        if (isDevLocalProject(point.projectId)) return;

        // 2. Write to Supabase (async, no debounce — restore points are important)
        const supabase = getSupabase();
        const { error } = await supabase
            .from('restore_points')
            .insert({
                id: point.id,
                user_id: this.userId,
                project_id: point.projectId,
                point_data: point,
                created_at: new Date(point.createdAt).toISOString(),
            });

        if (error) {
            console.error('[SupabaseRepo] Cloud restore point save failed:', error.message);
            try {
                const { useErrorLogStore } = await import('@/stores/error-log-store');
                useErrorLogStore.getState().log(
                    'Restore point saved on this computer, but NOT to your account online.',
                    `${error.message} — saved locally only.`,
                    'Cloud restore point',
                );
            } catch { /* console.error above still records it */ }
        } else {
            console.log(`[SupabaseRepo] ☁️ Restore point saved: ${point.id.slice(0, 8)}…`);
        }
    }

    async listRestorePoints(projectId: string): Promise<RestorePoint[]> {
        if (isDevLocalProject(projectId)) return this.idbCache.listRestorePoints(projectId);   // never uploaded
        // Try cloud first, fall back to IDB
        const supabase = getSupabase();
        const { data, error } = await supabase
            .from('restore_points')
            .select('point_data')
            .eq('user_id', this.userId)
            .eq('project_id', projectId)
            .order('created_at', { ascending: false });

        if (error || !data) {
            console.warn('[SupabaseRepo] Failed to list restore points from cloud, using IDB:', error?.message);
            return this.idbCache.listRestorePoints(projectId);
        }

        return data.map(row => row.point_data as RestorePoint);
    }

    async loadRestorePoint(projectId: string, pointId: string): Promise<RestorePoint | null> {
        if (isDevLocalProject(projectId)) return this.idbCache.loadRestorePoint(projectId, pointId);   // never uploaded
        // Try cloud first, fall back to IDB
        const supabase = getSupabase();
        const { data, error } = await supabase
            .from('restore_points')
            .select('point_data')
            .eq('user_id', this.userId)
            .eq('id', pointId)
            .eq('project_id', projectId)
            .single();

        if (error || !data?.point_data) {
            console.warn('[SupabaseRepo] Cloud restore point load failed, using IDB:', error?.message);
            return this.idbCache.loadRestorePoint(projectId, pointId);
        }

        return data.point_data as RestorePoint;
    }

    async deleteRestorePoint(projectId: string, pointId: string): Promise<void> {
        // 1. Delete from Supabase
        const supabase = getSupabase();
        const { error } = await supabase
            .from('restore_points')
            .delete()
            .eq('id', pointId)
            .eq('user_id', this.userId)
            .eq('project_id', projectId);

        // 2. Delete from IDB (even if cloud errored)
        await this.idbCache.deleteRestorePoint(projectId, pointId);

        if (error) {
            console.error('[SupabaseRepo] Cloud restore point delete failed:', error.message);
            throw new Error(`Cloud delete failed: ${error.message}`);
        }
        console.log(`[SupabaseRepo] ☁️ Restore point deleted: ${pointId.slice(0, 8)}…`);
    }
}
