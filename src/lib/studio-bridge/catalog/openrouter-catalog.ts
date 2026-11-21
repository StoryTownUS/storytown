/** GRID 5c — OpenRouter's own model sheets as a "To study" shelf (data only, same shelf as fal).
 *
 *  PURE module: no fetch, no node imports, no `'@/lib/studio-bridge'` index import — mirrors
 *  `fal-catalog.ts`'s contract exactly. The one file that actually calls OpenRouter's catalog
 *  endpoints is `../manifests/openrouter-catalog-door.ts`.
 *
 *  OpenRouter sells its picture/video/sound models across THREE public sheets, each parsed by
 *  its own function here:
 *    - `GET /api/v1/videos/models`  → `parseOpenRouterVideosPage`  (medium: 'video')
 *    - `GET /api/v1/images/models`  → `parseOpenRouterImagesPage`  (medium: 'picture')
 *    - `GET /api/v1/models`         → `parseOpenRouterModelsPage`  (medium: 'sound' — ONLY rows
 *      whose `architecture.output_modalities` includes `'audio'`; a chat-only LLM, an embedding,
 *      a rerank model and a transcription model (audio IN, text OUT) all fail that test and are
 *      dropped — no separate denylist needed, the output-modality check alone is the filter).
 *  None of the three sheets carry fal-style retirement/category metadata, so `status`/`retiresAt`/
 *  `replacement` are always `'active'`/`null`/`null` here — OpenRouter publishes no such fields.
 *  Never a menu choice, never a default — the owner studies a model before it can be chosen.
 */

import type { CatalogEntry, StudyShelfRow } from './types';

export type { CatalogEntry, StudyShelfRow };

interface RawOpenRouterVideoModel {
    id?: unknown;
    name?: unknown;
    description?: unknown;
}

interface RawOpenRouterVideosPage {
    data?: unknown;
}

function isVideosPage(json: unknown): json is RawOpenRouterVideosPage {
    return typeof json === 'object' && json !== null && Array.isArray((json as RawOpenRouterVideosPage).data);
}

/** `GET /api/v1/videos/models` → every row is a video model; OpenRouter's videos sheet carries
 *  no non-video rows to drop. Throws (loud) on a malformed shape — never a silent empty list. */
export function parseOpenRouterVideosPage(json: unknown): CatalogEntry[] {
    if (!isVideosPage(json)) {
        throw new Error('OpenRouter videos sheet: page is not { data: [...] } — shape changed upstream');
    }
    const rows = json.data as unknown[];
    return rows.map((raw, i): CatalogEntry => {
        const m = raw as RawOpenRouterVideoModel;
        if (typeof m.id !== 'string' || !m.id) {
            throw new Error(`OpenRouter videos sheet: row ${i} is missing id — shape changed upstream`);
        }
        return {
            door: 'openrouter',
            endpointId: m.id,
            name: typeof m.name === 'string' ? m.name : m.id,
            medium: 'video',
            category: 'video',
            status: 'active',
            retiresAt: null,
            replacement: null,
            description: typeof m.description === 'string' ? m.description : '',
        };
    });
}

interface RawOpenRouterImageModel {
    id?: unknown;
    name?: unknown;
    description?: unknown;
}

interface RawOpenRouterImagesPage {
    data?: unknown;
}

function isImagesPage(json: unknown): json is RawOpenRouterImagesPage {
    return typeof json === 'object' && json !== null && Array.isArray((json as RawOpenRouterImagesPage).data);
}

/** `GET /api/v1/images/models` → every row is a picture model; same reasoning as videos. */
export function parseOpenRouterImagesPage(json: unknown): CatalogEntry[] {
    if (!isImagesPage(json)) {
        throw new Error('OpenRouter images sheet: page is not { data: [...] } — shape changed upstream');
    }
    const rows = json.data as unknown[];
    return rows.map((raw, i): CatalogEntry => {
        const m = raw as RawOpenRouterImageModel;
        if (typeof m.id !== 'string' || !m.id) {
            throw new Error(`OpenRouter images sheet: row ${i} is missing id — shape changed upstream`);
        }
        return {
            door: 'openrouter',
            endpointId: m.id,
            name: typeof m.name === 'string' ? m.name : m.id,
            medium: 'picture',
            category: 'picture',
            status: 'active',
            retiresAt: null,
            replacement: null,
            description: typeof m.description === 'string' ? m.description : '',
        };
    });
}

interface RawOpenRouterModel {
    id?: unknown;
    name?: unknown;
    description?: unknown;
    architecture?: { output_modalities?: unknown };
}

interface RawOpenRouterModelsPage {
    data?: unknown;
}

function isModelsPage(json: unknown): json is RawOpenRouterModelsPage {
    return typeof json === 'object' && json !== null && Array.isArray((json as RawOpenRouterModelsPage).data);
}

/** `GET /api/v1/models` → keep ONLY rows whose `architecture.output_modalities` includes
 *  `'audio'` (sound). A plain chat LLM (`output_modalities: ['text']`), an embedding model, a
 *  rerank model, and a transcription model (audio in, text OUT) all have no `'audio'` output and
 *  are dropped by this one check — never a hand-maintained denylist of ids/categories. */
export function parseOpenRouterModelsPage(json: unknown): CatalogEntry[] {
    if (!isModelsPage(json)) {
        throw new Error('OpenRouter models sheet: page is not { data: [...] } — shape changed upstream');
    }
    const rows = json.data as unknown[];
    const entries: CatalogEntry[] = [];
    for (const raw of rows) {
        const m = raw as RawOpenRouterModel;
        const outputs = m.architecture?.output_modalities;
        if (!Array.isArray(outputs) || !outputs.includes('audio')) continue; // not our shelf — dropped
        if (typeof m.id !== 'string' || !m.id) {
            throw new Error('OpenRouter models sheet: an audio-output row is missing id — shape changed upstream');
        }
        entries.push({
            door: 'openrouter',
            endpointId: m.id,
            name: typeof m.name === 'string' ? m.name : m.id,
            medium: 'sound',
            category: 'sound',
            status: 'active',
            retiresAt: null,
            replacement: null,
            description: typeof m.description === 'string' ? m.description : '',
        });
    }
    return entries;
}
