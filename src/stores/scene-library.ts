/**
 * Scene Library — IndexedDB-backed store for confirmed scenes with beat labels.
 *
 * This is the "growing library" in the KGFLM pattern:
 * - Scenes are saved when the user saves a .storytown project
 * - Each scene stores its fingerprint text, confirmed beat labels, and embedding vector
 * - Queries find the K most dramaturgically similar scenes via cosine similarity
 * - Per-show isolation: crime drama scenes don't prime comedy
 */

import { personalIdbName } from '@/lib/user-storage';

/* ─── Types ─── */

export interface LibraryScene {
    id: string;                      // uuid
    showId: string;                  // project/show identifier (per-show isolation)
    sceneId: string;                 // original StoryScene.id
    fingerprint: string;             // text fed to StoryEmb
    // Confirmed labels
    beatType: string;                // classifiedBeatType from scene's beats
    dramaticPurpose: string;
    emotionalTone: string;
    summary: string;
    want: string;                    // from linked BeatSheetEntry
    action: string;
    outcome: string;
    // Embedding vector (from StoryEmb)
    embedding: number[] | null;      // ~4096 dims for e5-mistral-7b
    // Quality gates
    confidence: number;              // LLM classification confidence [0, 1]
    userVerified: boolean;           // true = user explicitly approved this classification
    // Metadata
    projectName: string;
    createdAt: string;
}

export interface SimilarScene {
    scene: LibraryScene;
    score: number;                   // effective score (cosine × recency × verification boost)
}

/* ─── Constants ─── */

const DB_NAME = 'storytown-scene-library';
const DB_VERSION = 1;
const STORE_NAME = 'scenes';

/** Only store scenes where the LLM classification confidence exceeds this threshold */
export const MIN_CONFIDENCE_THRESHOLD = 0.7;

/** Half-life for recency decay in days — entries older than this get 50% weight */
const RECENCY_HALF_LIFE_DAYS = 180;

/** Boost factor for user-verified entries */
const VERIFIED_BOOST = 1.3;

/* ─── Fingerprint Builder ─── */

/**
 * Build a fingerprint string from scene data.
 * This text is fed to StoryEmb to produce a narrative-focused embedding.
 * Format: [dramaticPurpose] | [summary] | Beat: [beatType] wants [want], does [action], gets [outcome] | Emotion: [emotionalTone]
 */
export function buildFingerprint(scene: {
    dramaticPurpose?: string;
    summary?: string;
    emotionalTone?: string;
    beats?: Array<{
        classifiedBeatType?: string;
        action?: string;
        subject?: string;
    }>;
}, beatEntry?: {
    want?: string;
    action?: string;
    outcome?: string;
    type?: string;
}): string {
    const parts: string[] = [];

    if (scene.dramaticPurpose) parts.push(scene.dramaticPurpose);
    if (scene.summary) parts.push(scene.summary);

    const beatType = scene.beats?.[0]?.classifiedBeatType || beatEntry?.type || '';
    const want = beatEntry?.want || '';
    const action = beatEntry?.action || scene.beats?.[0]?.action || '';
    const outcome = beatEntry?.outcome || '';

    if (beatType || want || action) {
        let beatStr = 'Beat:';
        if (beatType) beatStr += ` ${beatType}`;
        if (want) beatStr += ` wants ${want}`;
        if (action) beatStr += `, does ${action}`;
        if (outcome) beatStr += `, gets ${outcome}`;
        parts.push(beatStr);
    }

    if (scene.emotionalTone) parts.push(`Emotion: ${scene.emotionalTone}`);

    return parts.join(' | ');
}

/* ─── IndexedDB Helpers ─── */

function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(personalIdbName(DB_NAME), DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                store.createIndex('showId', 'showId', { unique: false });
                store.createIndex('showId_sceneId', ['showId', 'sceneId'], { unique: true });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function txStore(db: IDBDatabase, mode: IDBTransactionMode): IDBObjectStore {
    return db.transaction(STORE_NAME, mode).objectStore(STORE_NAME);
}

/* ─── CRUD Operations ─── */

/**
 * Save scenes to the library. Upserts by (showId, sceneId).
 */
export async function saveScenesToLibrary(scenes: LibraryScene[]): Promise<void> {
    if (scenes.length === 0) return;
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    for (const scene of scenes) {
        store.put(scene);
    }

    return new Promise((resolve, reject) => {
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

/**
 * Get all scenes for a show.
 */
export async function getScenesForShow(showId: string): Promise<LibraryScene[]> {
    const db = await openDB();
    const store = txStore(db, 'readonly');
    const index = store.index('showId');
    const req = index.getAll(showId);

    return new Promise((resolve, reject) => {
        req.onsuccess = () => { db.close(); resolve(req.result); };
        req.onerror = () => { db.close(); reject(req.error); };
    });
}

/**
 * Get library size for a show.
 */
export async function getLibrarySize(showId: string): Promise<number> {
    const db = await openDB();
    const store = txStore(db, 'readonly');
    const index = store.index('showId');
    const req = index.count(showId);

    return new Promise((resolve, reject) => {
        req.onsuccess = () => { db.close(); resolve(req.result); };
        req.onerror = () => { db.close(); reject(req.error); };
    });
}

/**
 * Clear all scenes for a show.
 */
export async function clearShowLibrary(showId: string): Promise<void> {
    const scenes = await getScenesForShow(showId);
    if (scenes.length === 0) return;
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    for (const scene of scenes) {
        store.delete(scene.id);
    }

    return new Promise((resolve, reject) => {
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

/**
 * Delete a single library scene by ID.
 */
export async function deleteLibraryScene(id: string): Promise<void> {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);

    return new Promise((resolve, reject) => {
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

/**
 * Mark a library scene as user-verified (or reclassify its beat type).
 */
export async function verifyLibraryScene(
    id: string,
    verified: boolean,
    newBeatType?: string,
): Promise<void> {
    const db = await openDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);

    return new Promise((resolve, reject) => {
        req.onsuccess = () => {
            const entry = req.result as LibraryScene | undefined;
            if (!entry) { db.close(); resolve(); return; }
            entry.userVerified = verified;
            if (newBeatType) entry.beatType = newBeatType;
            store.put(entry);
            tx.oncomplete = () => { db.close(); resolve(); };
        };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

/* ─── Similarity Search (Cosine + Recency + Verification) ─── */

/**
 * Cosine similarity between two vectors.
 */
function cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length || a.length === 0) return 0;
    let dot = 0, normA = 0, normB = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        normA += a[i] * a[i];
        normB += b[i] * b[i];
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom === 0 ? 0 : dot / denom;
}

/**
 * Recency decay factor: returns 1.0 for recent entries, decaying
 * to 0.5 at RECENCY_HALF_LIFE_DAYS, approaching 0 for very old entries.
 */
function recencyWeight(createdAt: string): number {
    const ageMs = Date.now() - new Date(createdAt).getTime();
    const ageDays = ageMs / (1000 * 60 * 60 * 24);
    return Math.pow(0.5, ageDays / RECENCY_HALF_LIFE_DAYS);
}

/**
 * Find the K most similar scenes from the library for a given embedding.
 * Scores combine cosine similarity × recency decay × verification boost.
 * Only considers scenes with non-null embeddings.
 */
export async function findSimilarScenes(
    showId: string,
    queryEmbedding: number[],
    topK: number = 3,
): Promise<SimilarScene[]> {
    const allScenes = await getScenesForShow(showId);
    const withEmbeddings = allScenes.filter(s => s.embedding !== null && s.embedding.length > 0);

    if (withEmbeddings.length === 0) return [];

    const scored = withEmbeddings.map(scene => {
        const cosine = cosineSimilarity(queryEmbedding, scene.embedding!);
        const recency = recencyWeight(scene.createdAt);
        const verifiedBoost = scene.userVerified ? VERIFIED_BOOST : 1.0;
        return {
            scene,
            score: cosine * recency * verifiedBoost,
        };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
}
