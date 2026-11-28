'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — LOCAL FOOTAGE (edit-first, 2026-10-16)
   ───────────────────────────────────────────────────────────────
   A professional's footage stays on THEIR hard drive. Nothing is
   uploaded (bandwidth, cloud space). The editor holds a LINK.

   How (Chrome / Edge / Chromium — File System Access API):
     • import with showOpenFilePicker → a FileSystemFileHandle per file
     • the handle is stored in IndexedDB (handles survive reloads;
       they are structured-cloneable), under a stable id
     • the clip's saved path is   local:<id>   — never a blob: URL
     • on load, local:<id> → handle → getFile() → a fresh blob: URL
     • after a reload Chrome needs the user's OK again: one click
       ("Reconnect your footage"), never silent.
   Other browsers: no handles — say so plainly; the old one-session
   import still works there (clips gone after reload, and we SAY so).

   Thumbnails: a small JPEG grabbed from the file (frame at 1 s for
   video) and kept in the media vault (putMedia) — a few KB, so the
   Bin has pictures even before the footage is reconnected.
   ═══════════════════════════════════════════════════════════════ */

import { putMedia } from '@/lib/media-store';
import { personalIdbName } from '@/lib/user-storage';

export const LOCAL_PREFIX = 'local:';
const DB_NAME = 'storytown-local-footage';
const STORE = 'handles';

export interface LocalRecord {
    id: string;
    handle: FileSystemFileHandle;
    name: string;
    size: number;
    type: string;
    lastModified: number;
    addedAt: number;
}

export type LinkState = 'ready' | 'needs-permission' | 'missing' | 'unsupported';

/** Chrome / Edge / Chromium (not Brave by default, not Safari / Firefox). */
export function localLinksSupported(): boolean {
    return typeof window !== 'undefined' && typeof (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker === 'function';
}

export const isLocalPath = (p: string | undefined | null): p is string => !!p && p.startsWith(LOCAL_PREFIX);
export const localIdOf = (p: string) => p.slice(LOCAL_PREFIX.length);

/* ─── IndexedDB ─── */

function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(personalIdbName(DB_NAME), 1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function putRecord(rec: LocalRecord): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(rec);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

export async function getRecord(id: string): Promise<LocalRecord | null> {
    const db = await openDb();
    return new Promise((resolve) => {
        const req = db.transaction(STORE).objectStore(STORE).get(id);
        req.onsuccess = () => { db.close(); resolve((req.result as LocalRecord) ?? null); };
        req.onerror = () => { db.close(); resolve(null); };
    });
}

/* ─── Picking files ─── */

const PICKER_TYPES = [{
    description: 'Footage, sound and pictures',
    accept: {
        'video/*': ['.mp4', '.mov', '.m4v', '.webm', '.mkv'],
        'audio/*': ['.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg'],
        'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.tif', '.tiff'],
    },
}];

/** Opens the file picker. Returns [] when the user cancels. */
export async function pickLocalFiles(): Promise<Array<{ id: string; handle: FileSystemFileHandle; file: File }>> {
    const w = window as unknown as { showOpenFilePicker: (o: unknown) => Promise<FileSystemFileHandle[]> };
    let handles: FileSystemFileHandle[];
    try {
        handles = await w.showOpenFilePicker({ multiple: true, types: PICKER_TYPES, excludeAcceptAllOption: false, id: 'storytown-footage' });
    } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return [];   // the user closed the picker
        throw e;
    }
    const out: Array<{ id: string; handle: FileSystemFileHandle; file: File }> = [];
    for (const handle of handles) {
        const file = await handle.getFile();
        const id = `lf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        await putRecord({ id, handle, name: file.name, size: file.size, type: file.type, lastModified: file.lastModified, addedAt: Date.now() });
        out.push({ id, handle, file });
    }
    return out;
}

/* ─── A whole folder (Import Timeline (XML): relink every clip by file name) ─── */

/** Does the browser allow picking a FOLDER (Chrome/Edge/Chromium)? */
export function folderLinksSupported(): boolean {
    return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

/** Ask for a folder once, then find each wanted file name in it (sub-folders too, case-insensitive).
 *  Every match is linked (a kept file handle — nothing uploaded). Returns lowercased name → link.
 *  Stops looking after `maxFiles` entries so a huge drive can't hang the page. */
export async function linkFilesFromFolder(
    names: string[],
    opts: { maxDepth?: number; maxFiles?: number; onProgress?: (seen: number) => void; startIn?: unknown } = {},
): Promise<Map<string, { id: string; file: File }>> {
    const w = window as unknown as { showDirectoryPicker: (o: unknown) => Promise<FileSystemDirectoryHandle> };
    let dir: FileSystemDirectoryHandle;
    try {
        // startIn = the XML's own file → the picker opens in the XML's folder, not the last-used one.
        dir = await w.showDirectoryPicker(opts.startIn ? { startIn: opts.startIn, mode: 'read' } : { id: 'storytown-footage', mode: 'read' });
    } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return new Map();
        throw e;
    }
    const wanted = new Set(names.map(n => n.toLowerCase()).filter(Boolean));
    const found = new Map<string, { id: string; file: File }>();
    const maxDepth = opts.maxDepth ?? 10;
    const maxFiles = opts.maxFiles ?? 50_000;
    let seen = 0;
    const walk = async (d: FileSystemDirectoryHandle, depth: number): Promise<void> => {
        const entries = (d as unknown as { values: () => AsyncIterable<FileSystemHandle> }).values();
        for await (const h of entries) {
            if (found.size === wanted.size || seen >= maxFiles) return;
            seen++;
            if (seen % 500 === 0) opts.onProgress?.(seen);
            if (h.kind === 'file') {
                const key = h.name.toLowerCase();
                if (wanted.has(key) && !found.has(key)) {
                    const fh = h as FileSystemFileHandle;
                    const file = await fh.getFile();
                    const id = `lf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
                    await putRecord({ id, handle: fh, name: file.name, size: file.size, type: file.type, lastModified: file.lastModified, addedAt: Date.now() });
                    found.set(key, { id, file });
                }
            } else if (depth < maxDepth && !h.name.startsWith('.')) {
                await walk(h as FileSystemDirectoryHandle, depth + 1);
            }
        }
    };
    await walk(dir, 0);
    return found;
}

/** Link ONE file picked by the user (Relink a single missing clip). */
export async function pickOneLocalFile(): Promise<{ id: string; file: File } | null> {
    const all = await pickLocalFiles();
    return all[0] ? { id: all[0].id, file: all[0].file } : null;
}

/* ─── Reconnecting ─── */

type PermHandle = FileSystemFileHandle & {
    queryPermission?: (d: { mode: 'read' }) => Promise<PermissionState>;
    requestPermission?: (d: { mode: 'read' }) => Promise<PermissionState>;
};

/** What state a linked file is in — without asking the user anything. */
export async function linkState(id: string): Promise<LinkState> {
    if (!localLinksSupported()) return 'unsupported';
    const rec = await getRecord(id);
    if (!rec) return 'missing';
    const h = rec.handle as PermHandle;
    const perm = h.queryPermission ? await h.queryPermission({ mode: 'read' }) : 'granted';
    if (perm !== 'granted') return 'needs-permission';
    try { await h.getFile(); return 'ready'; } catch { return 'missing'; }
}

/** Asks Chrome for read access to these files again (needs a user click). Returns ids now readable. */
export async function requestAccess(ids: string[]): Promise<Set<string>> {
    const ok = new Set<string>();
    for (const id of ids) {
        const rec = await getRecord(id);
        if (!rec) continue;
        const h = rec.handle as PermHandle;
        try {
            const perm = h.requestPermission ? await h.requestPermission({ mode: 'read' }) : 'granted';
            if (perm === 'granted') { await h.getFile(); ok.add(id); }
        } catch { /* moved or deleted — stays missing */ }
    }
    return ok;
}

// On globalThis so a module reload keeps the same URLs (see ltx-persist.ts).
const liveUrls: Map<string, string> = ((globalThis as unknown as { __stLiveUrls?: Map<string, string> }).__stLiveUrls ??= new Map());

/** local:<id> → a playable URL for this session, or null if the file can't be read right now. */
export async function urlForLocal(id: string): Promise<string | null> {
    const cached = liveUrls.get(id);
    if (cached) return cached;
    const rec = await getRecord(id);
    if (!rec) return null;
    try {
        const h = rec.handle as PermHandle;
        if (h.queryPermission && (await h.queryPermission({ mode: 'read' })) !== 'granted') return null;
        const file = await rec.handle.getFile();
        const url = URL.createObjectURL(file);
        liveUrls.set(id, url);
        return url;
    } catch { return null; }
}

/* ─── Thumbnails ─── */

/** A small JPEG preview of a picture or a video frame. Never throws — returns null when it can't. */
export async function makeThumbnail(file: File, maxW = 320): Promise<Blob | null> {
    try {
        const src = URL.createObjectURL(file);
        try {
            let w = 0, h = 0;
            let draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void;
            if (file.type.startsWith('image/')) {
                const img = new Image();
                await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('image')); img.src = src; });
                w = img.naturalWidth; h = img.naturalHeight;
                draw = (ctx, cw, ch) => ctx.drawImage(img, 0, 0, cw, ch);
            } else if (file.type.startsWith('video/')) {
                const v = document.createElement('video');
                v.muted = true; v.preload = 'auto'; v.src = src;
                await new Promise<void>((res, rej) => { v.onloadedmetadata = () => res(); v.onerror = () => rej(new Error('video')); });
                v.currentTime = Math.min(1, (v.duration || 2) / 2);
                await new Promise<void>((res, rej) => { v.onseeked = () => res(); v.onerror = () => rej(new Error('seek')); setTimeout(() => res(), 4000); });
                w = v.videoWidth; h = v.videoHeight;
                draw = (ctx, cw, ch) => ctx.drawImage(v, 0, 0, cw, ch);
            } else return null;
            if (!w || !h) return null;
            const cw = Math.min(maxW, w), ch = Math.round((h / w) * cw);
            const c = document.createElement('canvas');
            c.width = cw; c.height = ch;
            const ctx = c.getContext('2d');
            if (!ctx) return null;
            draw(ctx, cw, ch);
            return await new Promise<Blob | null>((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.8));
        } finally { URL.revokeObjectURL(src); }
    } catch { return null; }
}

/** Width/height of a picture or video, for the Bin's resolution column. */
export async function mediaSize(file: File): Promise<{ width?: number; height?: number; duration?: number }> {
    const src = URL.createObjectURL(file);
    try {
        if (file.type.startsWith('image/')) {
            const img = new Image();
            await new Promise<void>((res) => { img.onload = () => res(); img.onerror = () => res(); img.src = src; });
            return { width: img.naturalWidth || undefined, height: img.naturalHeight || undefined };
        }
        const m = document.createElement(file.type.startsWith('audio/') ? 'audio' : 'video');
        m.preload = 'metadata'; m.src = src;
        await new Promise<void>((res) => { m.onloadedmetadata = () => res(); m.onerror = () => res(); setTimeout(res, 8000); });
        const v = m as HTMLVideoElement;
        return { width: v.videoWidth || undefined, height: v.videoHeight || undefined, duration: Number.isFinite(m.duration) ? m.duration : undefined };
    } finally { URL.revokeObjectURL(src); }
}

/** Store the thumbnail in the media vault (small JPEG). Returns its vault key, or null. */
export async function saveThumbnail(projectId: string, localId: string, blob: Blob | null): Promise<string | null> {
    if (!blob) return null;
    const key = `footage-thumb:${projectId}:${localId}`;
    try { await putMedia(key, blob); return key; } catch { return null; }
}
