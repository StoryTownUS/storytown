/* ═══════════════════════════════════════════════════════════════
   Story Town — User-Scoped Storage
   
   Ensures all localStorage and IndexedDB keys are scoped to the
   currently authenticated user. Prevents data leakage between
   accounts sharing the same browser.
   
   Usage:
     import { scopedKey, scopedIdbName, getUserId } from '@/lib/user-storage';
     
     // localStorage
     localStorage.getItem(scopedKey('my-key'))
     
     // IndexedDB
     indexedDB.open(scopedIdbName('my-db'))
   ═══════════════════════════════════════════════════════════════ */
import { supabaseAuthStorageKey } from './supabase-ref';
import { isPersonalMode, PERSONAL_USER_ID } from './personal-mode';
import { decodeJwt } from 'jose';

/** Cached user ID — set once on auth init, used synchronously everywhere */
let _userId: string = 'anon';

/* ─── Synchronous Bootstrap ───
   Read the persisted Supabase session from localStorage BEFORE any
   consumer can call scopedKey/scopedIdbName. This eliminates the
   race where _userId starts as 'anon' and the real id arrives async.
   
   The Supabase client stores the session under:
     sb-<project-ref>-auth-token
   where <project-ref> is the subdomain of NEXT_PUBLIC_SUPABASE_URL.
   We derive it dynamically — never hardcode the ref. */

/* ─── Personal mode: one person, one account (owner 2026-11-27) ───
   The scope is the signed-in Story Town account (the `sub` of the token lib/personal-account/account.ts keeps),
   so a shared computer shows each account only its own projects. The OLD shared scope 'personal' (everything saved
   before this) is claimed ONCE by the first account that signs in here: that account keeps using it (an alias —
   nothing is moved or deleted), and the claim is recorded so no second account ever gets it.
   No account = 'anon' (the gate shows the welcome screen; providerStore refuses to save keys under 'anon'). */

/** account.ts ACCOUNT_KEY — read raw here (importing account.ts would pull its sign-in code into every store). */
const PERSONAL_ACCOUNT_KEY = 'storytown-account';
/** Unscoped, never cleared (not by Sign out): the account sub that owns the old shared 'personal' scope. */
export const PERSONAL_CLAIM_KEY = 'storytown-personal-scope-owner';

let _scopeProblem: string | null = null;
/** Why the old-projects claim could not be read/recorded (the gate puts it on the Bell). null = fine. */
export function personalScopeProblem(): string | null { return _scopeProblem; }

/** The personal-mode scope id for the account signed in on this browser; null = no account. Claims the old
 *  'personal' scope for the first account (once, recorded). A failed claim is loud and falls back to the account's
 *  OWN scope — never a shared one. */
/** The raw account token kept on this browser (personal copy), or null. Only its `sub` is ever read — local
 *  scoping on the user's own computer, not a security check. Sent on /api/project/* (api-auth-fetch.ts). */
export function personalAccountToken(): string | null {
    if (typeof localStorage === 'undefined') return null;
    try {
        const raw = localStorage.getItem(PERSONAL_ACCOUNT_KEY);
        const token = raw ? (JSON.parse(raw) as { access_token?: unknown }).access_token : null;
        return typeof token === 'string' && token ? token : null;
    } catch { return null; }
}

export function personalScopeId(): string | null {
    if (typeof localStorage === 'undefined') return null;
    let sub: string | null = null;
    try {
        const token = personalAccountToken();
        const claim = token ? decodeJwt(token).sub : null;
        sub = typeof claim === 'string' && claim ? claim : null;
    } catch { sub = null; }
    if (!sub) return null;
    const own = `personal-${sub}`; // '-' not ':' — 'u:personal-x:' never starts with the old 'u:personal:' prefix
    try {
        const owner = localStorage.getItem(PERSONAL_CLAIM_KEY);
        if (owner === null) {
            localStorage.setItem(PERSONAL_CLAIM_KEY, sub);
            console.log('[user-storage] This account claimed the projects saved on this computer before accounts (once).');
            return PERSONAL_USER_ID;
        }
        return owner === sub ? PERSONAL_USER_ID : own;
    } catch (e) {
        _scopeProblem = `The projects saved on this computer before accounts could not be given to your account (${e instanceof Error ? e.message : String(e)}). They are still there; nothing was deleted. Free browser storage and reload.`;
        console.error('[user-storage]', _scopeProblem);
        return own;
    }
}

function bootstrapUserScope(): void {
    if (typeof window === 'undefined') return;
    // Personal mode: the signed-in account's own scope from the first read (no Supabase session to look for).
    if (isPersonalMode()) { _userId = personalScopeId() ?? 'anon'; return; }

    try {
        // Same key the client uses (pinned to the project ref — supabase-ref.ts).
        const storageKey = supabaseAuthStorageKey();
        if (!storageKey) return;
        const raw = localStorage.getItem(storageKey);
        if (!raw) return;

        const session = JSON.parse(raw);

        // Primary: read user.id directly from the stored session
        const userId = session?.user?.id;
        if (userId && typeof userId === 'string') {
            _userId = userId;
            console.log(`[user-storage] Bootstrapped scope from cached session: u:${_userId.slice(0, 8)}...`);
            return;
        }

        // Fallback: decode 'sub' claim from access_token JWT (no signature verification needed —
        // we only need the stable user id for scoping, not for auth decisions)
        const accessToken = session?.access_token;
        if (accessToken && typeof accessToken === 'string') {
            const parts = accessToken.split('.');
            if (parts.length === 3) {
                const payload = JSON.parse(atob(parts[1]));
                if (payload?.sub && typeof payload.sub === 'string') {
                    _userId = payload.sub;
                    console.log(`[user-storage] Bootstrapped scope from JWT sub: u:${_userId.slice(0, 8)}...`);
                }
            }
        }
    } catch (e) {
        // Any parse/decode failure → stay 'anon', auth callback will correct later
        console.warn('[user-storage] Bootstrap failed (will resolve on auth callback):', e);
    }
}

// Run synchronously at module load time — before any consumer can read a scoped key
bootstrapUserScope();

/**
 * Initialize the user storage scope.
 * Call this when auth state transitions (sign-in, sign-out, token refresh).
 * The synchronous bootstrap above handles the initial value —
 * this function now confirms/corrects it rather than being the first source of truth.
 */
export function initUserScope(userId: string | null | undefined): void {
    const prev = _userId;
    _userId = userId || 'anon';
    // KEY-G1c B1: clear the previous account's cached guest-pass mirror on a real→anon
    // transition (sign-out) — a stale "guest:true" cached under the old scope would be
    // unreachable (scoped key moved) but never silently reused by a NEXT sign-in that
    // somehow shares the browser before refreshGuestPassStatus() runs again. Direct raw-key
    // removal (not an import of guest-pass-client.ts) — same pattern forgetKeysOnThisBrowser()
    // already uses below for storytown-providers, to avoid a circular import back into this file.
    if (prev !== 'anon' && _userId === 'anon' && typeof localStorage !== 'undefined') {
        try { localStorage.removeItem(`u:${prev}:storytown-guest-pass`); } catch { /* ignore */ }
    }
    // A different account = a different key bag: tell key listeners (top-bar no-engine light) to re-check,
    // so a brief 'anon' moment during sign-in/refresh can't leave a stale warning on screen.
    if (prev !== _userId && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('provider-keys-changed'));
    }
    console.log(`[user-storage] Scope ${_userId === 'anon' ? 'reset to anon' : `confirmed: u:${_userId.slice(0, 8)}...`}`);
}

/**
 * Get the current user ID for storage scoping.
 * Returns 'anon' if no user is logged in.
 */
export function getUserId(): string {
    return _userId;
}

/**
 * Get a user-scoped localStorage key.
 * Example: scopedKey('storytown-settings') → 'u:abc123:storytown-settings'
 */
export function scopedKey(rawKey: string): string {
    return `u:${_userId}:${rawKey}`;
}

/**
 * Get a user-scoped IndexedDB database name.
 * Example: scopedIdbName('storytown-projects') → 'u:abc123:storytown-projects'
 */
export function scopedIdbName(rawName: string): string {
    return `u:${_userId}:${rawName}`;
}

/**
 * A browser database that was never scoped (scene library, local footage). Personal copy only: each account gets
 * its own; the account that claimed the old 'personal' scope keeps the OLD unscoped database (alias — nothing moved
 * or deleted). The live site keeps the unscoped name exactly as before (scoping it would hide existing users' data).
 */
export function personalIdbName(rawName: string): string {
    if (!isPersonalMode() || _userId === PERSONAL_USER_ID) return rawName;
    return scopedIdbName(rawName);
}

/**
 * Helper: read from localStorage with user-scoped key.
 * Falls back to unscoped key for backward compatibility during transition.
 */
export function scopedGetItem(rawKey: string): string | null {
    if (typeof localStorage === 'undefined') return null;
    // Try scoped key first
    const scoped = localStorage.getItem(scopedKey(rawKey));
    if (scoped !== null) return scoped;
    // No fallback to unscoped — clean break per user directive
    return null;
}

/**
 * Helper: write to localStorage with user-scoped key.
 */
export function scopedSetItem(rawKey: string, value: string): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(scopedKey(rawKey), value);
}

/**
 * Helper: remove from localStorage with user-scoped key.
 */
export function scopedRemoveItem(rawKey: string): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(scopedKey(rawKey));
}

/* ─── One-time Anon → Account Sweep ───
   When auth resolves to a real user, migrate any data that was
   orphaned under 'u:anon:*' (from the pre-bootstrap race window)
   into the authenticated user's scope. Idempotent — runs once per
   user id, guarded by a localStorage flag. */

const ANON_SWEEP_PREFIX = 'anon-swept:';

/** Remove this account's API keys from this browser — the user's OWN choice (Settings, next to Sign out;
 *  owner 2026-11-03: NOT the default on sign-out). Also clears any signed-out-slot copy. Next time = paste again. */
export function forgetKeysOnThisBrowser(): void {
    if (typeof localStorage === 'undefined') return;
    const id = _userId;
    if (id && id !== 'anon') localStorage.removeItem(`u:${id}:storytown-providers`);
    localStorage.removeItem('u:anon:storytown-providers');
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('provider-keys-changed'));
}

/** Never moved between accounts, ever: the BYOK key bag (owner 2026-11-03 — a signed-out user's
 *  keys were swept into the next NEW account on the same browser). An anon copy is deleted. */
const NEVER_SWEEP = ['storytown-providers'];

/**
 * Migrate orphaned anon-scoped data into the authenticated user's scope.
 * - Moves localStorage keys: u:anon:* → u:<userId>:*
 * - Copies IDB databases: u:anon:storytown-projects → u:<userId>:storytown-projects
 * 
 * Safe to call multiple times — checks a per-uid flag.
 * Non-blocking — logs results but never throws to the caller.
 */
export async function migrateAnonToUser(userId: string): Promise<void> {
    if (typeof window === 'undefined') return;
    if (!userId || userId === 'anon') return;

    const sweepFlag = `${ANON_SWEEP_PREFIX}${userId}`;
    if (localStorage.getItem(sweepFlag)) return;

    // Rescue only on a browser no other account has used. If another account has signed in here,
    // anon leftovers may be THEIRS (left at sign-out) — never hand them to a different person.
    let otherAccount = false;
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(ANON_SWEEP_PREFIX) && k !== sweepFlag) { otherAccount = true; break; }
    }
    if (otherAccount) {
        for (const raw of NEVER_SWEEP) localStorage.removeItem(`u:anon:${raw}`);
        localStorage.setItem(sweepFlag, new Date().toISOString());
        console.warn('[user-storage] Anon sweep SKIPPED: another account has used this browser — its leftovers stay out of this account.');
        return;
    }

    console.log('[user-storage] Starting anon → account sweep…');
    let migrated = 0;

    try {
        // ── 1. Sweep localStorage keys ──
        const anonPrefix = 'u:anon:';
        const userPrefix = `u:${userId}:`;
        const keysToMove: string[] = [];

        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key?.startsWith(anonPrefix)) {
                keysToMove.push(key);
            }
        }

        for (const anonKey of keysToMove) {
            const rawKeyPart = anonKey.slice(anonPrefix.length);
            const userKey = `${userPrefix}${rawKeyPart}`;
            if (NEVER_SWEEP.includes(rawKeyPart)) { localStorage.removeItem(anonKey); continue; }

            // Don't clobber — only move if the user key doesn't already exist
            if (localStorage.getItem(userKey) === null) {
                const value = localStorage.getItem(anonKey);
                if (value !== null) {
                    localStorage.setItem(userKey, value);
                    migrated++;
                }
            }
            // Always remove the anon key to prevent future confusion
            localStorage.removeItem(anonKey);
        }

        // ── 2. Sweep IDB databases ──
        // The main IDB database that holds projects
        const anonDbName = `u:anon:storytown-projects`;
        const userDbName = `u:${userId}:storytown-projects`;

        await sweepIdb(anonDbName, userDbName);

        // Mark as done
        localStorage.setItem(sweepFlag, new Date().toISOString());
        console.log(`[user-storage] ✅ Anon sweep complete — ${migrated} localStorage keys moved, IDB checked.`);
    } catch (e) {
        // Non-fatal — don't set the flag so it retries next load
        console.warn('[user-storage] Anon sweep failed (will retry):', e);
    }
}

/**
 * Copy all records from an anon-scoped IDB database to the user-scoped one.
 * Then delete the anon database so nothing is stranded.
 */
async function sweepIdb(anonDbName: string, userDbName: string): Promise<void> {
    if (typeof indexedDB === 'undefined') return;

    // Check if anon DB exists by trying to open it
    const anonDb = await new Promise<IDBDatabase | null>((resolve) => {
        const req = indexedDB.open(anonDbName, 1);
        req.onupgradeneeded = () => {
            // DB didn't exist — it's being created now. Close and delete it.
            req.transaction?.abort();
            resolve(null);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
    });

    if (!anonDb) return;

    // Check if the 'projects' store exists and has data
    if (!anonDb.objectStoreNames.contains('projects')) {
        anonDb.close();
        indexedDB.deleteDatabase(anonDbName);
        return;
    }

    const records = await new Promise<Array<{ key: IDBValidKey; value: any }>>((resolve, reject) => {
        const tx = anonDb.transaction('projects', 'readonly');
        const store = tx.objectStore('projects');
        const keys: IDBValidKey[] = [];
        const values: any[] = [];

        const keyReq = store.getAllKeys();
        const valReq = store.getAll();

        keyReq.onsuccess = () => { keys.push(...keyReq.result); };
        valReq.onsuccess = () => { values.push(...valReq.result); };

        tx.oncomplete = () => {
            resolve(keys.map((k, i) => ({ key: k, value: values[i] })));
        };
        tx.onerror = () => reject(tx.error);
    });

    anonDb.close();

    if (records.length === 0) {
        indexedDB.deleteDatabase(anonDbName);
        return;
    }

    console.log(`[user-storage] Found ${records.length} project(s) in anon IDB — moving to user scope.`);

    // Open (or create) the user's IDB and insert records
    const userDb = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(userDbName, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('projects')) {
                db.createObjectStore('projects');
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });

    const writeTx = userDb.transaction('projects', 'readwrite');
    const writeStore = writeTx.objectStore('projects');

    for (const { key, value } of records) {
        // Don't clobber existing user data — check first
        const existing = await new Promise<any>((resolve) => {
            const getReq = writeStore.get(key);
            getReq.onsuccess = () => resolve(getReq.result);
            getReq.onerror = () => resolve(null);
        });

        if (!existing) {
            writeStore.put(value, key);
        }
    }

    await new Promise<void>((resolve, reject) => {
        writeTx.oncomplete = () => resolve();
        writeTx.onerror = () => reject(writeTx.error);
    });

    userDb.close();

    // Delete the anon database — all data has been moved
    indexedDB.deleteDatabase(anonDbName);
    console.log(`[user-storage] ✅ Moved ${records.length} project(s) from anon IDB to user scope.`);
}
