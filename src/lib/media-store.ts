/* ═══════════════════════════════════════════════════════════════
   Story Town — Media Store (IndexedDB + Cloud Write-Through)
   
   Universal storage for all generated media (images, videos, audio).
   
   Architecture:
     - IDB: fast local cache (synchronous feel)
     - Supabase Storage: persistent cloud backup (background sync)
   
   Write path:
     putMedia(key, blob)
       → IDB (instant)
       → Cloud (background, retries on failure)
   
   Read path:
     getMediaUrl(key)
       → IDB hit → objectURL (99% of the time)
       → IDB miss → Cloud download → cache in IDB → objectURL
   
   Key convention (always project-scoped):
     "shot-img:{projectId}:{shotId}"
     "shot-video:{projectId}:{shotId}"
     "shot-audio:{projectId}:{shotId}"
     "bible-img:{projectId}:{entityId}"
   
   Rules:
     - Every generated medium gets a putMedia() call at generation time
     - ShotRow.media.imageRef holds the key (tiny string, safe in JSON)
     - Actual blob lives here (IDB) + cloud (Supabase Storage)
     - Deletion cascades to both IDB and cloud
   ═══════════════════════════════════════════════════════════════ */

import { isDevLocalProject } from './dev-local-project';
import { scopedIdbName, getUserId } from './user-storage';
import {
    isDedupeKey, isDedupeBlob, projectIdOfKey, casKey, sha256Hex,
    makePointerBlob, readPointer, CAS_PREFIX, type MediaPointer,
} from './media-dedupe';

/* ─── Bonded Clearing Callback ─────────────────────────────────
   media-url-cache registers a callback here to clear its negative
   cache when putMedia succeeds. This avoids a circular import
   (media-url-cache already imports from media-store).
   ─────────────────────────────────────────────────────────────── */
let _mediaWrittenSubs: Array<(key: string) => void> = [];

/** Register a callback that fires after every successful putMedia write.
 *  Multi-subscriber: the URL cache AND the Bin auto-indexer both listen. */
export function onMediaWritten(cb: (key: string) => void): void {
    _mediaWrittenSubs.push(cb);
}

const DB_NAME_RAW = 'storytown-media';
const DB_VERSION = 2;
const STORE_NAME = 'blobs';
/** v2: which named keys point at each stored file (cas key → names[]). The bytes are freed only
 *  when the last name lets go. See DESIGN-media-store-once.md. */
const REFS_STORE = 'refs';

/* ─── Open DB ─── */

function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(scopedIdbName(DB_NAME_RAW), DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
            if (!db.objectStoreNames.contains(REFS_STORE)) {
                db.createObjectStore(REFS_STORE);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/* ─── Low-level IDB helpers ─── */

async function idbGet<T>(store: string, key: string): Promise<T | null> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => { db.close(); resolve((req.result as T) ?? null); };
        req.onerror = () => { db.close(); reject(req.error); };
    });
}

/** Re-point `name` from `oldCas` (if any) to `newCas` (if any) in one transaction.
 *  Returns cas keys whose last reference was released (their bytes can be deleted). */
async function repoint(name: string, oldCas: string | null, newCas: string | null): Promise<string[]> {
    if (oldCas === newCas) {
        if (!newCas) return [];
        // still make sure the name is recorded (self-healing for refs lost to a crash)
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(REFS_STORE, 'readwrite');
        const store = tx.objectStore(REFS_STORE);
        const freed: string[] = [];
        const step = (cas: string, fn: (names: string[]) => string[]) => {
            const req = store.get(cas);
            req.onsuccess = () => {
                const next = fn(((req.result as string[] | undefined) ?? []).filter(n => typeof n === 'string'));
                if (next.length) store.put(next, cas);
                else { store.delete(cas); freed.push(cas); }
            };
        };
        if (oldCas && oldCas !== newCas) step(oldCas, names => names.filter(n => n !== name));
        if (newCas) step(newCas, names => (names.includes(name) ? names : [...names, name]));
        tx.oncomplete = () => { db.close(); resolve(freed); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

async function rawPut(key: string, blob: Blob): Promise<void> {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(blob, key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

async function rawExists(key: string): Promise<boolean> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).count(key);
        req.onsuccess = () => { db.close(); resolve(req.result > 0); };
        req.onerror = () => { db.close(); reject(req.error); };
    });
}

function cloudUpload(key: string, blob: Blob): void {
    if (isDevLocalProject(projectIdOfKey(key))) return;   // dev test film media stays on this machine
    const userId = getUserId();
    import('./media-cloud').then(({ scheduleUpload }) => {
        scheduleUpload(userId, key, blob);
    }).catch(err => {
        console.warn('[media-store] Cloud upload schedule failed:', err);
    });
}

/** The fingerprint (sha-256) of what is stored under a key, if it was stored deduped. */
export async function getContentHash(key: string): Promise<string | null> {
    const p = await readPointer(await idbGet<Blob>(STORE_NAME, key).catch(() => null));
    return p?.hash ?? null;
}

/** Fingerprint of a key's picture, whether it was stored deduped (fast: read the pointer) or
 *  before store-once existed (slow path: hash the stored bytes). null if nothing is stored. */
export async function fingerprintOf(key: string): Promise<string | null> {
    const h = await getContentHash(key);
    if (h) return h;
    const b = await getMedia(key).catch(() => null);
    return b ? sha256Hex(b) : null;
}

/* ─── Core API ─── */

/** Store a blob under a media key. Writes to IDB (instant) + Cloud (background).
 *  For image keys, auto-converts PNG/WebP to high-quality JPEG to save space. */
export async function putMedia(key: string, blob: Blob): Promise<void> {
    // Auto-convert images to JPEG at the storage boundary.
    // Only for image keys (not video, audio, or mask keys).
    let finalBlob = blob;
    const isImageKey = key.startsWith('shot-img:') || key.startsWith('bible-img:') || key.includes('-img:') || key.startsWith('bin-asset:');
    const isNonImage = key.includes('-video:') || key.includes('-audio:') || key.includes('-mask:');
    if (isImageKey && !isNonImage && blob.type && blob.type.startsWith('image/') && blob.type !== 'image/jpeg' && blob.type !== 'image/jpg') {
        try {
            const { toJpegBlob } = await import('./image-utils');
            finalBlob = await toJpegBlob(blob, 0.92);
        } catch (err) {
            console.warn('[media-store] JPEG conversion failed, storing as-is:', err);
        }
    }

    // ── ONE FILE, STORED ONCE ──
    // Project media is stored by its fingerprint; the named key only holds a pointer to it.
    // The same pixels saved again (any name, any caller) reuse the bytes already stored.
    let dedupedCas: string | null = null;
    let casIsNew = false;
    if (isDedupeKey(key) && isDedupeBlob(finalBlob)) {
        const hash = await sha256Hex(finalBlob);
        const cas = casKey(projectIdOfKey(key), hash);
        const previous = await readPointer(await idbGet<Blob>(STORE_NAME, key).catch(() => null));
        if (!(await rawExists(cas))) { await rawPut(cas, finalBlob); casIsNew = true; }
        const pointer: MediaPointer = { cas, hash, type: finalBlob.type, size: finalBlob.size };
        await rawPut(key, makePointerBlob(pointer));
        const freed = await repoint(key, previous?.cas ?? null, cas);
        for (const f of freed) await deleteCas(f);
        dedupedCas = cas;
    } else {
        // 1. Write to IDB (instant, synchronous feel)
        await rawPut(key, finalBlob);
    }

    // MEDIA SHAPE IS DATA (owner 2026-11-13): the landed picture/video's real W×H goes on the record (by key) BEFORE
    // putMedia returns — so a card made after this save knows its shape before it is drawn (lib/media-shape.ts).
    if (!key.startsWith('thumb:')) await (await import('./media-shape')).rememberMediaShape(key, finalBlob);

    // Bonded clearing — a successful write must clear any negative cache entry
    // so subsequent resolveMediaUrl calls see the new blob. Fire every subscriber
    // (URL cache + Bin auto-indexer); one failing must not block the others.
    for (const cb of _mediaWrittenSubs) {
        try { cb(key); } catch (e) { console.warn('[media-store] onMediaWritten subscriber threw:', e); }
    }

    // 2. Schedule cloud upload (background, non-blocking)
    // thumb: keys are device-local display caches — never uploaded (regenerated
    // from the full-res original on demand, so nothing is lost).
    if (key.startsWith('thumb:')) return;

    // New content under an existing key → its cached thumbnail is stale
    deleteMedia(`thumb:${key}`).catch(() => {});
    if (dedupedCas) {
        // Bytes go to the cloud ONCE (only when they are new); the name uploads as a tiny pointer.
        if (casIsNew) cloudUpload(dedupedCas, finalBlob);
        const ptr = await idbGet<Blob>(STORE_NAME, key);
        if (ptr) cloudUpload(key, ptr);
    } else {
        cloudUpload(key, finalBlob);
    }
}

/** Free a stored file's bytes (local + cloud). Only called when no name points at it any more. */
async function deleteCas(cas: string): Promise<void> {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(cas);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
    const userId = getUserId();
    if (userId && userId !== 'anon') {
        import('./media-cloud').then(({ deleteFromCloud }) => deleteFromCloud(userId, cas)).catch(() => {});
    }
}

/** Retrieve a blob by key. Checks IDB first, falls back to cloud. */
export async function getMedia(key: string): Promise<Blob | null> {
    // imported-clips-are-shots: a `local:<id>` key = the director's own file on their drive (local-footage) — read from
    // the drive, never from the vault / cloud. Unreadable → a LOUD reason (Chrome's OK / relink), never a silent null.
    if (key.startsWith('local:')) return (await import('./local-footage')).readLocalForSend(key.slice('local:'.length));
    // 1. Try IDB (fast path)
    const db = await openDB();
    const localBlob = await new Promise<Blob | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => { db.close(); resolve(req.result ?? null); };
        req.onerror = () => { db.close(); reject(req.error); };
    });

    if (localBlob) {
        const p = await readPointer(localBlob);
        return p ? resolvePointer(p) : localBlob;
    }

    // thumb: keys never exist in the cloud — skip the network roundtrip
    if (key.startsWith('thumb:')) return null;

    // 2. IDB miss → try cloud fallback
    const userId = getUserId();
    if (!userId || userId === 'anon') return null;

    try {
        const { downloadFromCloud } = await import('./media-cloud');
        const cloudBlob = await downloadFromCloud(userId, key);

        if (cloudBlob) {
            // Self-healing: backfill IDB cache silently
            const backfillDb = await openDB();
            await new Promise<void>((resolve) => {
                const tx = backfillDb.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(cloudBlob, key);
                tx.oncomplete = () => { backfillDb.close(); resolve(); };
                tx.onerror = () => { backfillDb.close(); resolve(); }; // Don't fail on backfill error
            });
            const p = await readPointer(cloudBlob);
            if (p) {
                await repoint(key, null, p.cas).catch(() => [] as string[]);
                return resolvePointer(p);
            }
            return cloudBlob;
        }
    } catch (err) {
        console.warn('[media-store] Cloud fallback failed:', err);
    }

    return null;
}

/** Follow a pointer to the stored file (IDB first, then cloud). Returns the bytes with their real type. */
async function resolvePointer(p: MediaPointer): Promise<Blob | null> {
    const local = await idbGet<Blob>(STORE_NAME, p.cas).catch(() => null);
    if (local) return local;
    const userId = getUserId();
    if (!userId || userId === 'anon') return null;
    try {
        const { downloadFromCloud } = await import('./media-cloud');
        const cloud = await downloadFromCloud(userId, p.cas);
        if (!cloud) return null;
        const typed = cloud.type === p.type ? cloud : new Blob([cloud], { type: p.type });
        await rawPut(p.cas, typed).catch(() => {});
        return typed;
    } catch (err) {
        console.warn('[media-store] Pointer target download failed:', err);
        return null;
    }
}

/** Retrieve a blob as an Object URL (for img src / video src). Returns null if not found. */
export async function getMediaUrl(key: string): Promise<string | null> {
    const blob = await getMedia(key);
    if (!blob) return null;
    return URL.createObjectURL(blob);
}

/** Delete a single media entry from IDB and cloud. */
export async function deleteMedia(key: string): Promise<void> {
    // Deleting a NAME only removes its pointer; the bytes go when nothing else points at them.
    const pointer = key.startsWith(CAS_PREFIX) ? null : await readPointer(await idbGet<Blob>(STORE_NAME, key).catch(() => null));
    if (pointer) {
        const freed = await repoint(key, pointer.cas, null).catch(() => [] as string[]);
        for (const f of freed) await deleteCas(f);
    }

    // 1. Delete from IDB
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });

    if (key.startsWith('thumb:')) return; // local-only, no cloud copy and no thumb-of-thumb

    // Also drop the local thumbnail cached for this media, if any
    deleteMedia(`thumb:${key}`).catch(() => {});

    // 2. Delete from cloud (background)
    const userId = getUserId();
    if (userId && userId !== 'anon') {
        import('./media-cloud').then(({ deleteFromCloud }) => {
            deleteFromCloud(userId, key);
        }).catch(() => {});
    }
}

/** Delete all entries whose key starts with the given prefix.
 *  Used for project cleanup: deleteByPrefix(`shot-img:${projectId}:`) */
export async function deleteByPrefix(prefix: string): Promise<number> {
    // Pointer-aware: go through deleteMedia so stored files are freed exactly when unused.
    const keys = (await listKeys(prefix)).filter(k => !k.startsWith(CAS_PREFIX));
    if (keys.length) {
        await Promise.allSettled(keys.map(k => deleteMedia(k)));
        return keys.length;
    }
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAllKeys();
        let deleted = 0;

        req.onsuccess = () => {
            const allKeys = req.result as string[];
            const userId = getUserId();
            for (const k of allKeys) {
                if (typeof k === 'string' && k.startsWith(prefix)) {
                    store.delete(k);
                    deleted++;
                    // Also delete from cloud
                    if (userId && userId !== 'anon') {
                        import('./media-cloud').then(({ deleteFromCloud }) => {
                            deleteFromCloud(userId, k);
                        }).catch(() => {});
                    }
                }
            }
        };

        tx.oncomplete = () => { db.close(); resolve(deleted); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

/** Purge ALL media for a project: every local key of every type, plus a
 *  server-side cloud purge that also catches orphans this browser never saw.
 *  Use this for project deletion instead of hand-listing type prefixes. */
export async function purgeProjectMedia(projectId: string): Promise<void> {
    if (!projectId) return;

    // Local: any key of any media type that references this project.
    // Keys look like "{type}:{projectId}:{rest}" — match on the id segment
    // so new media types are covered automatically.
    try {
        const keys = (await listKeys()).filter(k => k.includes(`:${projectId}`));
        // Names first (frees their files through the ref counts), then any stored file left over.
        await Promise.allSettled(keys.filter(k => !k.startsWith(CAS_PREFIX)).map(k => deleteMedia(k)));
        await Promise.allSettled(keys.filter(k => k.startsWith(CAS_PREFIX)).map(k => deleteCas(k)));
        await clearRefsFor(projectId).catch(() => {});
        console.log(`[media-store] Purged ${keys.length} local media keys for project ${projectId}`);
    } catch (err) {
        console.warn('[media-store] Local project purge failed:', err);
    }

    // Cloud: authoritative server-side listing (fixes the orphan bug).
    const userId = getUserId();
    if (userId && userId !== 'anon') {
        try {
            const { deleteCloudProject } = await import('./media-cloud');
            await deleteCloudProject(userId, projectId);
        } catch (err) {
            console.warn('[media-store] Cloud project purge failed:', err);
        }
    }
}

async function clearRefsFor(projectId: string): Promise<void> {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(REFS_STORE, 'readwrite');
        const store = tx.objectStore(REFS_STORE);
        const req = store.getAllKeys();
        req.onsuccess = () => {
            for (const k of req.result as string[]) if (typeof k === 'string' && k.startsWith(`${CAS_PREFIX}${projectId}:`)) store.delete(k);
        };
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

/** List all keys, optionally filtered by prefix. */
export async function listKeys(prefix?: string): Promise<string[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAllKeys();
        req.onsuccess = () => {
            const allKeys = (req.result as string[]).filter(k => typeof k === 'string');
            db.close();
            resolve(prefix ? allKeys.filter(k => k.startsWith(prefix)) : allKeys);
        };
        req.onerror = () => { db.close(); reject(req.error); };
    });
}
