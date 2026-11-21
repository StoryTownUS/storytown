/* The record's storage in this browser: one IndexedDB per account, `u:<uid>:storytown-authorship`.
   Append-only by design: nothing here ever edits or deletes an entry or a seal.
   Kept apart from the project save on purpose: the project cloud copy is "newest whole copy wins", which would
   silently drop another browser's decisions. Spec: docs/design/authorship-ledger-v1.md §5. */

import type { CommitKind } from '../commit.ts';
import type { PublicKeyRecord, Witness } from '../types.ts';

const DB_VERSION = 2; // 2: + 'ots' (Bitcoin receipts, Phase 2)

export interface ChainRow {
    chain: string;
    projectId: string;
    /** True = this browser writes this chain (its own). False = copied in from the cloud or a file. */
    mine: boolean;
    keyId: string;
    /** Seq of the last entry, -1 = none yet. */
    lastSeq: number;
    createdAt: string;
}
export interface EntryRow { chain: string; seq: number; line: string }
export interface SealRow {
    chain: string; seal: number; line: string; seq: number; reason: string; at: string;
    /** This seal (with its witness) left the device in a file (export / proof package): its witness is never swapped. */
    shared?: boolean;
    /** Old data (before the witness route kept the first witness): the cloud holds ANOTHER valid witness for this
     *  seal. This device keeps its own (already shared); the cloud push sends the cloud's so the cloud row still grows. */
    cloudWitness?: Witness;
}
export interface SaltRow { c: string; salt: string; kind: CommitKind; projectId: string }
export interface KeyRow { id: string; rec: PublicKeyRecord }
export interface DeviceKeyRow { k: 'device'; keyPair: CryptoKeyPair; id: string; createdAt: string }
/** A seal's Bitcoin proof (`.ots` bytes), keyed by its file name in the record (`ots/<chain>-<seal>.ots`). */
export interface OtsRow { file: string; chain: string; seal: number; bytes: Uint8Array }
export interface OutboxRow { n?: number; projectId: string; chain: string; seq: number; hash: string; at: string }

export type StoreName = 'chains' | 'entries' | 'seals' | 'salts' | 'keys' | 'device' | 'outbox' | 'ots';

export function dbName(userId: string): string {
    return `u:${userId || 'anon'}:storytown-authorship`;
}

const opened = new Map<string, Promise<IDBDatabase>>();

export function openRecordDb(userId: string): Promise<IDBDatabase> {
    const name = dbName(userId);
    let p = opened.get(name);
    if (!p) {
        p = new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open(name, DB_VERSION);
            req.onupgradeneeded = (ev) => {
                const db = req.result;
                if (ev.oldVersion < 2) db.createObjectStore('ots', { keyPath: 'file' });
                if (ev.oldVersion >= 1) return;
                const chains = db.createObjectStore('chains', { keyPath: 'chain' });
                chains.createIndex('projectId', 'projectId', { unique: false });
                db.createObjectStore('entries', { keyPath: ['chain', 'seq'] });
                db.createObjectStore('seals', { keyPath: ['chain', 'seal'] });
                const salts = db.createObjectStore('salts', { keyPath: 'c' });
                salts.createIndex('projectId', 'projectId', { unique: false });
                db.createObjectStore('keys', { keyPath: 'id' });
                db.createObjectStore('device', { keyPath: 'k' });
                db.createObjectStore('outbox', { keyPath: 'n', autoIncrement: true });
            };
            req.onsuccess = () => {
                req.result.onversionchange = () => { req.result.close(); opened.delete(name); };
                resolve(req.result);
            };
            req.onerror = () => { opened.delete(name); reject(req.error ?? new Error('authorship: could not open the record database')); };
            req.onblocked = () => { opened.delete(name); reject(new Error('authorship: record database is blocked by another tab')); };
        });
        opened.set(name, p);
    }
    return p;
}

/** Test helper: forget open handles (fake-indexeddb is reset between tests). */
export function _closeAllForTests(): void {
    for (const p of opened.values()) p.then(db => db.close()).catch(() => {});
    opened.clear();
}

function done(tx: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('authorship: record write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('authorship: record write was aborted'));
    });
}
function result<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

export class RecordDb {
    constructor(private db: IDBDatabase) {}

    async get<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
        return result(this.db.transaction(store).objectStore(store).get(key)) as Promise<T | undefined>;
    }
    async byIndex<T>(store: 'chains' | 'salts', projectId: string): Promise<T[]> {
        return result(this.db.transaction(store).objectStore(store).index('projectId').getAll(projectId)) as Promise<T[]>;
    }
    async entries(chain: string): Promise<EntryRow[]> {
        const range = IDBKeyRange.bound([chain, 0], [chain, Number.MAX_SAFE_INTEGER]);
        return result(this.db.transaction('entries').objectStore('entries').getAll(range)) as Promise<EntryRow[]>;
    }
    async seals(chain: string): Promise<SealRow[]> {
        const range = IDBKeyRange.bound([chain, 0], [chain, Number.MAX_SAFE_INTEGER]);
        return result(this.db.transaction('seals').objectStore('seals').getAll(range)) as Promise<SealRow[]>;
    }
    async all<T>(store: StoreName): Promise<T[]> {
        return result(this.db.transaction(store).objectStore(store).getAll()) as Promise<T[]>;
    }

    /** One atomic write. `add` (never `put`) for entries/seals/outbox: an existing key = an error, never an overwrite. */
    async write(ops: { store: StoreName; value: unknown; mode: 'add' | 'put' }[]): Promise<void> {
        const names = [...new Set(ops.map(o => o.store))];
        const tx = this.db.transaction(names, 'readwrite');
        for (const op of ops) {
            const s = tx.objectStore(op.store);
            if (op.mode === 'add') s.add(op.value);
            else s.put(op.value);
        }
        await done(tx);
    }

    async deleteOutbox(keys: number[]): Promise<void> {
        const tx = this.db.transaction('outbox', 'readwrite');
        for (const k of keys) tx.objectStore('outbox').delete(k);
        await done(tx);
    }
}
