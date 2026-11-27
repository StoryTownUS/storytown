/**
 * StoryEmb Client — TypeScript HTTP client for the local StoryEmb sidecar.
 *
 * Talks to the Python FastAPI server running at localhost:8200.
 * Graceful degradation: all methods return null/empty if the sidecar is unavailable.
 */

const STORYEMB_BASE = process.env.NEXT_PUBLIC_STORYEMB_URL || 'http://localhost:8200';
const TIMEOUT_MS = 30_000; // 30s — first embedding call may take a while

/* ─── Types ─── */

interface EmbedResponse {
    embedding: number[];
    dim: number;
}

interface BatchEmbedResponse {
    embeddings: number[][];
    dim: number;
    count: number;
}

interface SearchResult {
    index: number;
    score: number;
}

interface HealthResponse {
    status: string;
    model: string;
    device: string;
    embedding_dim: number;
    library_count: number;
}

/* ─── Fetch Helper ─── */

async function storyEmbFetch<T>(path: string, body?: unknown): Promise<T | null> {
    // ── Production guard: never call localhost from a deployed domain ──
    // Chrome's Local Network Access policy triggers a permission popup
    // when a public website tries to reach localhost. Skip entirely in production.
    if (typeof window !== 'undefined' && !window.location.hostname.includes('localhost')) {
        return null;
    }

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

        const res = await fetch(`${STORYEMB_BASE}${path}`, {
            method: body ? 'POST' : 'GET',
            headers: body ? { 'Content-Type': 'application/json' } : undefined,
            body: body ? JSON.stringify(body) : undefined,
            signal: controller.signal,
        });
        clearTimeout(timeout);

        if (!res.ok) {
            console.warn(`[StoryEmb] ${path} returned ${res.status}`);
            return null;
        }
        return await res.json();
    } catch (err) {
        // Sidecar not running — graceful degradation
        if (err instanceof Error && err.name === 'AbortError') {
            console.warn('[StoryEmb] Request timed out');
        }
        // Silently ignore connection errors — sidecar is optional
        return null;
    }
}

/* ─── Public API ─── */

/**
 * Check if the StoryEmb sidecar is running and ready.
 */
export async function isStoryEmbAvailable(): Promise<boolean> {
    const health = await storyEmbFetch<HealthResponse>('/health');
    return health?.status === 'ok';
}

/**
 * Get health info from the sidecar.
 */
export async function getStoryEmbHealth(): Promise<HealthResponse | null> {
    return storyEmbFetch<HealthResponse>('/health');
}

/**
 * Embed a single text. Returns embedding vector or null if sidecar unavailable.
 */
export async function embedScene(text: string): Promise<number[] | null> {
    const res = await storyEmbFetch<EmbedResponse>('/embed', { text, use_prefix: true });
    return res?.embedding ?? null;
}

/**
 * Embed multiple texts. Returns embedding vectors or null if sidecar unavailable.
 */
export async function embedScenesBatch(texts: string[]): Promise<number[][] | null> {
    if (texts.length === 0) return [];
    const res = await storyEmbFetch<BatchEmbedResponse>('/embed-batch', { texts, use_prefix: true });
    return res?.embeddings ?? null;
}

/**
 * Find top-K most similar candidates by cosine similarity.
 * This is done server-side for larger datasets, but the scene-library.ts
 * also has a local cosine similarity implementation for small libraries.
 */
export async function findSimilar(
    query: number[],
    candidates: number[][],
    topK: number = 3,
): Promise<SearchResult[] | null> {
    if (candidates.length === 0) return [];
    const res = await storyEmbFetch<{ results: SearchResult[] }>('/search', {
        query,
        candidates,
        top_k: topK,
    });
    return res?.results ?? null;
}

/* ─── Library Types ─── */

interface LibrarySearchResult {
    id: string;
    title: string;
    score: number;
    year: number;
    genres: string[];
    keywords: string[];
    turning_points: number[];
    turning_points_normalized: number[];
}

interface LibraryStatsResponse {
    count: number;
    embedding_dim: number;
    last_ingest: string | null;
}

/* ─── Library API ─── */

/**
 * Search the reference library for similar narratives.
 */
export async function searchLibrary(
    query: string,
    topK: number = 5,
    diversify: boolean = true,
): Promise<LibrarySearchResult[] | null> {
    const res = await storyEmbFetch<{ results: LibrarySearchResult[] }>(
        '/library/search',
        { query, top_k: topK, diversify },
    );
    return res?.results ?? null;
}

/**
 * Get library stats (count, last ingest).
 */
export async function getLibraryStats(): Promise<LibraryStatsResponse | null> {
    return storyEmbFetch<LibraryStatsResponse>('/library/stats');
}

/**
 * Retrieve a single library entry by ID.
 */
export async function getLibraryEntry(docId: string): Promise<Record<string, unknown> | null> {
    return storyEmbFetch<Record<string, unknown>>(`/library/${docId}`);
}
