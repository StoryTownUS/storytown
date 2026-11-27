/* ═══════════════════════════════════════════════════════════════
   Story Town — Project Repository Interface
   
   Abstract persistence layer. The project-store delegates
   all load/save/list operations through this interface.
   
   Implementations:
     - IdbRepository       — IndexedDB (offline / anonymous fallback)
     - SupabaseRepository  — Cloud source of truth (authenticated)
     - LocalRepository     — localStorage (legacy / private browsing)
   ═══════════════════════════════════════════════════════════════ */

import type { Project } from '@/lib/schema';

const isBlob = (v: unknown) => typeof v === 'string' && v.startsWith('blob:');
/** DURABLE MEDIA (house law, owner 2026-11-13): a saved project never holds a `blob:` URL — it dies with the tab.
 *  Every local save serializes through here: a blob: string becomes '' (a list drops it). The mediaKey next to it
 *  stays; readers resolve it from the media store (shot-ref-resolver `refImageUrl`). */
export function durableJSON(value: unknown): string {
    return JSON.stringify(value, (_k, v) => (Array.isArray(v) ? v.filter((x) => !isBlob(x)) : isBlob(v) ? '' : v));
}

/**
 * A restore point: a snapshot of a project at a point in time.
 * Media is NOT copied (stored once by hash), so it's small.
 */
export interface RestorePoint {
    /** Unique ID for this restore point */
    id: string;
    /** Project ID this restore point belongs to */
    projectId: string;
    /** The full project record at this point in time */
    projectData: Project;
    /** When this restore point was created */
    createdAt: number;
}

/**
 * Abstract persistence layer for Projects.
 * 
 * All methods return promises — IDB and Supabase are both async.
 */
export interface ProjectRepository {
    /** Load a project by ID. Returns null if not found. */
    loadProject(id: string): Promise<Project | null>;
    
    /** Save a project (create or update). */
    saveProject(project: Project): Promise<void>;
    
    /** Delete a project by ID. */
    deleteProject(id: string): Promise<void>;
    
    /** List all saved project IDs. */
    listProjectIds(): Promise<string[]>;
    
    /** List all saved projects with basic metadata (for project picker). */
    listProjects(): Promise<Array<{ id: string; name: string; updatedAt: number }>>;
    
    /** Save a restore point for a project. */
    saveRestorePoint(point: RestorePoint): Promise<void>;
    
    /** List restore points for a project, sorted by createdAt descending (newest first). */
    listRestorePoints(projectId: string): Promise<RestorePoint[]>;
    
    /** Load a specific restore point by ID. Returns null if not found. */
    loadRestorePoint(projectId: string, pointId: string): Promise<RestorePoint | null>;
    
    /** Delete a restore point by ID. */
    deleteRestorePoint(projectId: string, pointId: string): Promise<void>;
}

/* ─── Repository Singleton ─── */

import { IdbRepository } from './idb-repository';
import { LocalRepository } from './local-repository';
import { getUserId } from './user-storage';
import { isPersonalMode } from './personal-mode';

let _repo: ProjectRepository | null = null;

/**
 * Get the active ProjectRepository.
 * 
 * - Authenticated user → SupabaseRepository (cloud truth + IDB cache)
 * - Anonymous / dev bypass → IdbRepository (local only)
 * - IndexedDB unavailable → LocalRepository (localStorage fallback)
 * 
 * The repository is reset on auth state change via resetRepository().
 */
export function getRepository(): ProjectRepository {
    if (!_repo) {
        const userId = getUserId();
        // Personal mode: projects live on this computer (IndexedDB) — no cloud repository.
        const isAuthenticated = userId !== 'anon' && !isPersonalMode();

        if (isAuthenticated) {
            try {
                // Lazy import to avoid loading Supabase SDK for anonymous users
                const { SupabaseRepository } = require('./supabase-repository');
                _repo = new SupabaseRepository(userId);
                console.log(`[repository] Using SupabaseRepository (user: ${userId.slice(0, 8)}…)`);
            } catch (e) {
                console.warn('[repository] SupabaseRepository failed, falling back to IDB:', e);
                _repo = new IdbRepository();
            }
        } else {
            try {
                _repo = new IdbRepository();
            } catch {
                console.warn('[repository] IndexedDB unavailable — falling back to localStorage');
                _repo = new LocalRepository();
            }
        }
    }
    return _repo!;
}

/**
 * Reset the repository singleton.
 * Call this on auth state change (login/logout) so the next
 * getRepository() call creates the correct implementation.
 */
export function resetRepository(): void {
    _repo = null;
}

/**
 * Override the repository implementation.
 * @deprecated Use resetRepository() — the singleton auto-detects auth state.
 */
export function setRepository(repo: ProjectRepository): void {
    _repo = repo;
}
