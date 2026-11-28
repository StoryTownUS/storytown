/* ═══════════════════════════════════════════════════════════════
   Story Town — Media Cloud (Supabase Storage)
   
   Cloud persistence layer for generated media (images, videos, audio).
   Works alongside media-store.ts (IDB) in a write-through pattern:
   
     putMedia() → IDB (instant) + Cloud (background)
     getMediaUrl() → IDB (fast path) → Cloud fallback (self-healing)
   
   Upload queue:
     Failed uploads are persisted in IDB and retried on:
     - Next putMedia() call
     - App startup (drain queue)
     - Network reconnect (navigator.onLine)
   
   Path convention:
     {userId}/{mediaKey}
     e.g. "abc123/shot-img:proj1:scene1-shot3"
   
   Bucket: 'media' (private, RLS per userId prefix)
   ═══════════════════════════════════════════════════════════════ */

import { scopedIdbName, getUserId } from './user-storage';
import { isPersonalMode } from './personal-mode';
import {
    OverQuotaError, isOverQuotaError, wouldExceed, overQuotaWords, type MediaQuota,
    CLOUD_FILE_LIMIT_BYTES, TooBigForCloudError, isTooBigForCloudError, isTooBigServerError, cloudFileName, tooBigWords,
} from './plan-limits';

const BUCKET = 'media';
const QUEUE_DB_NAME = 'storytown-upload-queue';
const QUEUE_STORE = 'pending';
const QUEUE_DB_VERSION = 1;
const MAX_RETRIES = 5;

/* ─── Upload Queue Types ─── */

interface PendingUpload {
    key: string;        // media key (same as IDB key)
    userId: string;
    retryCount: number;
    createdAt: number;
}

/* ─── Singleton State ─── */

let _draining = false;
let _listeners: Array<(state: CloudSyncState) => void> = [];

export type CloudSyncState = 'idle' | 'uploading' | 'retrying' | 'error';
let _syncState: CloudSyncState = 'idle';

/* ─── Sync State Observable ─── */

function setSyncState(state: CloudSyncState) {
    _syncState = state;
    _listeners.forEach(fn => fn(state));
}

export function getSyncState(): CloudSyncState {
    return _syncState;
}

export function onSyncStateChange(fn: (state: CloudSyncState) => void): () => void {
    _listeners.push(fn);
    return () => {
        _listeners = _listeners.filter(l => l !== fn);
    };
}

/* ─── Queue DB ─── */

function openQueueDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(scopedIdbName(QUEUE_DB_NAME), QUEUE_DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(QUEUE_STORE)) {
                db.createObjectStore(QUEUE_STORE, { keyPath: 'key' });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function addToQueue(item: PendingUpload): Promise<void> {
    const db = await openQueueDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE, 'readwrite');
        tx.objectStore(QUEUE_STORE).put(item);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

async function removeFromQueue(key: string): Promise<void> {
    const db = await openQueueDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE, 'readwrite');
        tx.objectStore(QUEUE_STORE).delete(key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

async function getAllPending(): Promise<PendingUpload[]> {
    const db = await openQueueDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE, 'readonly');
        const req = tx.objectStore(QUEUE_STORE).getAll();
        req.onsuccess = () => { db.close(); resolve(req.result ?? []); };
        req.onerror = () => { db.close(); reject(req.error); };
    });
}

async function getPendingCount(): Promise<number> {
    const db = await openQueueDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(QUEUE_STORE, 'readonly');
        const req = tx.objectStore(QUEUE_STORE).count();
        req.onsuccess = () => { db.close(); resolve(req.result); };
        req.onerror = () => { db.close(); reject(req.error); };
    });
}

/* ─── Cloud Path ─── */

/** Convert a media key to a Supabase Storage path: {userId}/{key} */
export function getCloudPath(userId: string, key: string): string {
    // Replace colons with slashes for cleaner folder structure
    // "shot-img:proj123:scene1-shot3" → "shot-img/proj123/scene1-shot3"
    const safePath = key
        .replace(/:/g, '/')
        // A2: Sanitize characters that Supabase Storage rejects in object keys.
        // Only the cloud path is sanitized — the entity ID (local identity) is untouched.
        // Strips apostrophes, collapses runs of dashes, removes anything not alphanumeric/dash/underscore/slash/dot.
        .replace(/'/g, '')
        .replace(/[^a-zA-Z0-9\-_\/\.]/g, '-')
        .replace(/-{2,}/g, '-');
    return `${userId}/${safePath}`;
}

/* ─── Plan quota (Job 51) ─── */

/** media_quota() (009_plan_limits.sql), cached briefly so a burst of frames is one round-trip. */
let _quota: { q: MediaQuota; at: number } | null = null;
const QUOTA_TTL_MS = 15_000;

export async function readMediaQuota(): Promise<MediaQuota | null> {
    if (isPersonalMode()) return null; // no cloud quota on this computer
    if (_quota && Date.now() - _quota.at < QUOTA_TTL_MS) return _quota.q;
    const { getSupabase } = await import('./supabase');
    const { data, error } = await getSupabase().rpc('media_quota');
    if (error) {
        // RPC missing (009 not applied) / offline: the server policy still guards; say so in the console.
        console.warn('[media-cloud] media_quota unavailable — uploading without the plan pre-check:', error.message);
        return null;
    }
    const row = (Array.isArray(data) ? data[0] : data) as { used?: number | string; limit?: number | string | null } | undefined;
    if (!row) return null;
    const q: MediaQuota = { used: Number(row.used ?? 0), limit: row.limit == null ? null : Number(row.limit) };
    _quota = { q, at: Date.now() };
    return q;
}

/** Forget the cached quota (after "Free up" in Settings, so queued files retry at once). */
export function invalidateMediaQuota(): void { _quota = null; }

let _lastQuotaBell = 0;
/** ONE loud bell line per minute for a run of refused files — loud, not a flood. */
async function bellOverQuota(q: MediaQuota): Promise<void> {
    setSyncState('error');
    if (Date.now() - _lastQuotaBell < 60_000) return;
    _lastQuotaBell = Date.now();
    try {
        const { useErrorLogStore } = await import('@/stores/error-log-store');
        const w = overQuotaWords(q);
        useErrorLogStore.getState().log(w.message, w.detail, 'Cloud storage', 'error');
    } catch { /* console.error in uploadToCloud still records it */ }
}

/** A Matte (Alpha Gen) ProRes pro file — its "stays on this computer" line lives on the Matte card. */
export const isMatteProFile = (key: string, type: string) => /^finishing:video-matte:/.test(key) && (type === 'video/quicktime' || /:prores4444$/.test(key));

/** Keys already told about this session — the bell says it ONCE per file, never a loop. */
const _toldTooBig = new Set<string>();
/** A file over the per-file limit: out of the queue (never retried), one warn + one bell line. The local copy
 *  (media-store IDB) is untouched — the file stays on this computer. */
async function keepLocalTooBig(err: TooBigForCloudError, type: string): Promise<void> {
    await removeFromQueue(err.key).catch(() => {});
    if (_toldTooBig.has(err.key)) return;
    _toldTooBig.add(err.key);
    console.warn(err.message);
    // G7 (rehearsal 2): a Matte cut-out's ProRes pro file is said ONCE on its card (matte-alpha proFileNote), never a Bell.
    if (isMatteProFile(err.key, type)) return;
    try {
        const { bell } = await import('@/stores/error-log-store');
        bell(tooBigWords(cloudFileName(err.key, type), err.size, err.limit), 'warning', `Media key: ${err.key}`, 'Cloud storage');
    } catch { /* the console.warn above still records it */ }
}

/* ─── Core Cloud Operations ─── */

/** Upload a blob to Supabase Storage. Throws on failure; throws OverQuotaError (nothing uploaded,
 *  nothing deleted) when the file would take the account past its plan's cloud storage. */
export async function uploadToCloud(userId: string, key: string, blob: Blob): Promise<void> {
    if (isPersonalMode()) return; // ponytail: every cloud door short-circuits here, so media-store's callers need no change
    const { getSupabase } = await import('./supabase');
    const supabase = getSupabase();
    const path = getCloudPath(userId, key);

    // Per-file limit first: an over-size file is never sent (owner 2026-11-13).
    if (blob.size > CLOUD_FILE_LIMIT_BYTES) throw new TooBigForCloudError(key, blob.size, CLOUD_FILE_LIMIT_BYTES);

    const quota = await readMediaQuota();
    if (quota && wouldExceed(quota, blob.size)) {
        const err = new OverQuotaError(key, blob.size, quota);
        console.error(err.message);
        throw err;
    }

    const { error } = await supabase.storage
        .from(BUCKET)
        .upload(path, blob, {
            upsert: true,
            contentType: blob.type || 'application/octet-stream',
        });

    if (error) {
        // The server's per-file refusal (limit changed on the dashboard): same as the pre-check — no retry.
        if (isTooBigServerError(error as { message?: string; statusCode?: unknown; status?: unknown })) {
            throw new TooBigForCloudError(key, blob.size, null);
        }
        // DIAG (Task #13): surface the FULL Supabase error, not just .message.
        // The 400s on bible-img uploads need status + body to diagnose (invalid key
        // vs RLS vs duplicate vs content-type). .message alone was swallowing this.
        const e = error as any;
        console.error(
            `[media-cloud] Upload FAILED for key="${key}" -> path="${path}"`,
            { name: e?.name, status: e?.status, statusCode: e?.statusCode, message: e?.message, error: e?.error, full: JSON.stringify(e) },
        );
        throw new Error(`[media-cloud] Upload failed for ${key} (path=${path}, status=${e?.status ?? e?.statusCode ?? '?'}): ${error.message}`);
    }

    if (_quota) _quota.q = { ..._quota.q, used: _quota.q.used + blob.size };
    console.log(`[media-cloud] Uploaded: ${key} (${(blob.size / 1024).toFixed(0)}KB)`);
}

/** Download a blob from Supabase Storage. Returns null if not found. */
export async function downloadFromCloud(userId: string, key: string): Promise<Blob | null> {
    if (isPersonalMode()) return null;
    const { getSupabase } = await import('./supabase');
    const supabase = getSupabase();
    const path = getCloudPath(userId, key);

    const { data, error } = await supabase.storage
        .from(BUCKET)
        .download(path);

    if (error) {
        // Not found is expected for old/unmigrated media
        if (error.message?.includes('not found') || error.message?.includes('Object not found')) {
            return null;
        }
        // DIAG (Task #13): surface full error (status + body) for non-404 failures.
        const e = error as any;
        console.warn(
            `[media-cloud] Download FAILED for key="${key}" -> path="${path}"`,
            { name: e?.name, status: e?.status, statusCode: e?.statusCode, message: e?.message, full: JSON.stringify(e) },
        );
        return null;
    }

    console.log(`[media-cloud] Downloaded: ${key} (${(data.size / 1024).toFixed(0)}KB)`);
    return data;
}

/** Delete a blob from Supabase Storage. */
export async function deleteFromCloud(userId: string, key: string): Promise<void> {
    if (isPersonalMode()) return;
    try {
        const { getSupabase } = await import('./supabase');
        const supabase = getSupabase();
        const path = getCloudPath(userId, key);

        await supabase.storage
            .from(BUCKET)
            .remove([path]);

        console.log(`[media-cloud] Deleted: ${key}`);
    } catch (err) {
        console.warn(`[media-cloud] Delete failed for ${key}:`, err);
    }
}

/**
 * Delete ALL cloud files for a project by listing the bucket server-side.
 * Fixes the orphan bug: cloud cleanup used to depend on local IDB keys,
 * so deletes from another device/browser (or after clearing site data)
 * left every cloud file behind forever.
 *
 * Cloud layout is {userId}/{type}/{projectId}/... so we list the type
 * folders under the user and purge each one's {projectId} subtree.
 */
export async function deleteCloudProject(userId: string, projectId: string): Promise<number> {
    if (isPersonalMode()) return 0;
    if (!userId || userId === 'anon' || !projectId) return 0;
    const { getSupabase } = await import('./supabase');
    const supabase = getSupabase();

    // Recursively collect file paths under a prefix (list() is non-recursive;
    // folders come back with id === null, files with a real id).
    async function collect(prefix: string, out: string[]): Promise<void> {
        const { data, error } = await supabase.storage.from(BUCKET).list(prefix, { limit: 1000 });
        if (error || !data) return;
        for (const entry of data) {
            if (entry.id) out.push(`${prefix}/${entry.name}`);
            else await collect(`${prefix}/${entry.name}`, out);
        }
    }

    const files: string[] = [];
    const { data: typeFolders } = await supabase.storage.from(BUCKET).list(userId, { limit: 1000 });
    for (const t of typeFolders ?? []) {
        if (t.id) continue; // loose file at user root, not a type folder
        await collect(`${userId}/${t.name}/${projectId}`, files);
    }

    for (let i = 0; i < files.length; i += 100) {
        const { error } = await supabase.storage.from(BUCKET).remove(files.slice(i, i + 100));
        if (error) console.warn(`[media-cloud] Project purge batch failed:`, error.message);
    }

    console.log(`[media-cloud] Project purge: removed ${files.length} cloud files for ${projectId}`);
    return files.length;
}

/* ─── Queued Upload (fire-and-retry) ─── */

/**
 * Schedule a cloud upload with automatic retry.
 * 1. Attempt upload immediately
 * 2. If fails, add to IDB retry queue
 * 3. Queue is drained on next call, app start, or network reconnect
 */
export async function scheduleUpload(userId: string, key: string, blob: Blob): Promise<void> {
    if (isPersonalMode()) return; // nothing queued: media stays in this computer's media store
    // Not signed in YET. user-storage bootstraps the scope from a cached session, but there
    // is a window — a first sign-in, an auth callback — where a generated frame lands before
    // the id arrives. This used to `return`, so that blob was never uploaded and never
    // queued: it stayed on that one browser forever, which is exactly how a film opens on a
    // second browser with holes in it. Queue it instead; the drain after sign-in claims it.
    if (!userId || userId === 'anon') {
        await addToQueue({ key, userId: 'anon', retryCount: 0, createdAt: Date.now() }).catch(() => {});
        setSyncState('retrying');
        return;
    }

    setSyncState('uploading');

    try {
        await uploadToCloud(userId, key, blob);
        // Success — make sure it's not in the queue
        await removeFromQueue(key).catch(() => {});
        await updateSyncStateFromQueue();
    } catch (err) {
        if (isTooBigForCloudError(err)) { await keepLocalTooBig(err, blob.type); await updateSyncStateFromQueue(); return; }
        // Over quota: keep it queued (it uploads once space is freed) — the local copy is
        // untouched, nothing is deleted, and the bell says so. Never a green "synced".
        console.warn(`[media-cloud] Upload queued for retry: ${key}`, err);
        await addToQueue({
            key,
            userId,
            retryCount: 0,
            createdAt: Date.now(),
        });
        if (isOverQuotaError(err)) { await bellOverQuota(err.quota); return; }
        setSyncState('retrying');
    }
}

/**
 * Drain the retry queue — called on app start and network reconnect.
 * Gets the blob from IDB (it's always there since we write IDB first).
 */
export async function drainUploadQueue(): Promise<void> {
    if (isPersonalMode()) return;
    if (_draining) return;
    _draining = true;
    let overQuota: MediaQuota | null = null;

    try {
        const pending = await getAllPending();
        if (pending.length === 0) {
            _draining = false;
            await updateSyncStateFromQueue();
            return;
        }

        console.log(`[media-cloud] Draining queue: ${pending.length} pending uploads`);
        setSyncState('retrying');

        // Import getMedia lazily to avoid circular dependency
        const { getMedia } = await import('./media-store');

        for (const item of pending) {
            if (item.retryCount >= MAX_RETRIES) {
                console.warn(`[media-cloud] Giving up on ${item.key} after ${MAX_RETRIES} retries`);
                await removeFromQueue(item.key);
                continue;
            }

            const blob = await getMedia(item.key);
            if (!blob) {
                // Blob missing from IDB — can't retry, remove from queue
                console.warn(`[media-cloud] Blob missing for queued item: ${item.key}`);
                await removeFromQueue(item.key);
                continue;
            }

            // Items queued before sign-in carry 'anon'. Claim them for whoever is signed in
            // now; if still nobody, leave them queued rather than losing them.
            const owner = (item.userId && item.userId !== 'anon') ? item.userId : getUserId();
            if (!owner || owner === 'anon') continue;

            try {
                await uploadToCloud(owner, item.key, blob);
                await removeFromQueue(item.key);
            } catch (err) {
                // Over quota is not a flaky failure: don't burn retries (that would drop it
                // from the queue). It stays queued until space is freed. Loud, once.
                if (isOverQuotaError(err)) { overQuota = err.quota; continue; }
                // Too big for the bucket: retrying can't help — out of the queue, kept local, said once.
                if (isTooBigForCloudError(err)) { await keepLocalTooBig(err, blob.type); continue; }
                // Increment retry count
                await addToQueue({
                    ...item,
                    retryCount: item.retryCount + 1,
                });
            }
        }
    } catch (err) {
        console.warn('[media-cloud] Queue drain error:', err);
    } finally {
        _draining = false;
        await updateSyncStateFromQueue();
        if (overQuota) await bellOverQuota(overQuota);
    }
}

/** Update sync state based on queue contents */
async function updateSyncStateFromQueue(): Promise<void> {
    try {
        const count = await getPendingCount();
        setSyncState(count > 0 ? 'retrying' : 'idle');
    } catch {
        setSyncState('idle');
    }
}

/* ─── Startup & Network Listeners ─── */

let _initialized = false;

/**
 * Initialize cloud media sync.
 * Call once on app startup (after auth resolves).
 * Sets up network reconnect listener and drains any pending uploads.
 */
export function initCloudSync(): void {
    if (isPersonalMode()) return;
    if (_initialized) return;
    _initialized = true;

    // Drain queue on startup
    drainUploadQueue();

    // Drain queue when coming back online
    if (typeof window !== 'undefined') {
        window.addEventListener('online', () => {
            console.log('[media-cloud] Back online — draining queue');
            drainUploadQueue();
        });
    }
}
