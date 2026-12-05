import type { ConsoleFormState, GeneratedConcept, GeneratedOutput } from '@/lib/types';
import type { CastEntry, LocationEntry } from '@/lib/cast-manifest-parser';
import type { Project } from '@/lib/schema';
import { buildGenerationPayload } from '@/lib/build-generation-payload';
import { getProviderConfig } from '@/lib/providerStore';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { aiBodyError, saySwitched } from '@/lib/llm/brain-offer';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

// ─── Types ───

export interface LocationContext {
    city: string;
    state: string;
    department: string;
    audience: string;
}

export interface ScreenplayConfig {
    language: string;
    platform: string;
    sequenceMode?: 'narrative' | 'freeform';
    includeVoiceover?: boolean;
    municipalityContext?: LocationContext;
}

export interface ScreenplayResult {
    screenplay: string;
    cast: CastEntry[];
    locations: LocationEntry[];
}

// Shot breakdown is now deterministic — see engine/shot-grammar-engine.ts
// No API call needed.

// ─── API Calls ───

/**
 * Generate concepts from Project flat fields (SSoT path).
 * Builds a ConsoleFormState payload from the project, sends to /api/generate.
 * This is the canonical entry point for generation — use this over generateConcepts().
 */
export async function generateConceptsFromProject(
    project: Project,
    municipalityProfile: LocationContext | null,
): Promise<GeneratedOutput> {
    const payload = buildGenerationPayload(project);
    return generateConcepts(payload, municipalityProfile);
}

/**
 * @deprecated Use generateConceptsFromProject() — reads from project-store SSoT.
 * Generate concepts from legacy ConsoleFormState blob.
 */
export async function generateConcepts(
    form: ConsoleFormState,
    municipalityProfile: LocationContext | null,
): Promise<GeneratedOutput> {
    const authHeaders = await getAuthHeaders();
    const res = await fetch('/api/generate', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ ...form, municipalityProfile, openaiKey: getProviderConfig().openaiKey, ...getLLMKeyBag(), brain: getSelectedBrain() }),
    });

    const data = await res.json();
    if (!res.ok) throw aiBodyError(data, 'An unexpected error occurred.'); // ai-switch-offer: the screen that catches it shows [Use X]
    recordUsageFromResponse(data);
    saySwitched(data);
    return data;
}

/** Generate a screenplay for a single concept (includes cast/location manifest) */
export async function generateScreenplay(
    concept: GeneratedConcept,
    config: ScreenplayConfig,
): Promise<ScreenplayResult> {
    const authHeaders = await getAuthHeaders();
    const res = await fetch('/api/generate-screenplay', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ concept, config, openaiKey: getProviderConfig().openaiKey, ...getLLMKeyBag(), brain: getSelectedBrain() }),
    });

    const data = await res.json();
    if (!res.ok) throw aiBodyError(data, 'Screenplay generation failed.'); // ai-switch-offer: the screen that catches it shows [Use X]
    recordUsageFromResponse(data);
    saySwitched(data);
    return {
        screenplay: data.screenplay,
        cast: data.cast || [],
        locations: data.locations || [],
    };
}

// Bible extraction is now deterministic — see engine/bible-collector.ts
// No API call needed.


// Shot breakdown is now deterministic — see engine/shot-grammar-engine.ts
// No API call needed.


/** Save project to disk — UNIFIED: always includes shotStates and videoStates */
export async function saveProjectToServer(body: {
    name: string;
    currentStep: number;
    selectedConceptId: number | null;
    storySection: string;
    form: ConsoleFormState;
    output: GeneratedOutput | null;
    shotStates?: unknown[];
    videoStates?: unknown[];
}) {
    // If shotStates/videoStates not provided, pull from the module cache
    // (populated by use-vpb-generation via syncVpbStates)
    let { shotStates, videoStates } = body;
    if (!shotStates || !videoStates) {
        const { getVpbStates } = await import('@/hooks/use-auto-save');
        const cached = getVpbStates();
        shotStates = shotStates || cached.shotStates;
        videoStates = videoStates || cached.videoStates;
    }

    // Sanitize generating status — can't survive a save/reload cycle
    const cleanShots = (shotStates || []).map((s: unknown) => {
        const st = s as Record<string, unknown>;
        return st.status === 'generating' ? { ...st, status: 'idle', error: null } : st;
    });
    const cleanVideos = (videoStates || []).map((s: unknown) => {
        const st = s as Record<string, unknown>;
        return st.status === 'generating' ? { ...st, status: 'idle', error: null } : st;
    });

    try {
        const res = await fetch('/api/project/save', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({
                ...body,
                shotStates: cleanShots,
                videoStates: cleanVideos,
            }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Save failed.');
        return data;
    } catch (serverErr) {
        // Fallback: save to localStorage if server save fails (Vercel read-only FS)
        console.warn('[saveProjectToServer] Server save failed, falling back to localStorage:', serverErr);
        try {
            const key = `storytown-project-${body.name.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()}`;
            const manifest = {
                name: body.name,
                savedAt: new Date().toISOString(),
                currentStep: body.currentStep,
                selectedConceptId: body.selectedConceptId,
                storySection: body.storySection,
                form: body.form,
                output: body.output,
            };
            localStorage.setItem(key, JSON.stringify(manifest));
            // Also maintain an index of saved projects
            const indexKey = 'storytown-saved-projects';
            const existing = JSON.parse(localStorage.getItem(indexKey) || '[]') as string[];
            if (!existing.includes(key)) {
                existing.push(key);
                localStorage.setItem(indexKey, JSON.stringify(existing));
            }
            return { success: true, path: 'localStorage', fallback: true };
        } catch (lsErr) {
            console.error('[saveProjectToServer] localStorage fallback also failed:', lsErr);
            throw serverErr; // re-throw original error
        }
    }
}

/** Load project from disk */
export async function loadProjectFromServer(folderName: string) {
    const res = await fetch(`/api/project/load?name=${encodeURIComponent(folderName)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Load failed.');
    return data;
}

/** Condense a screenplay to fit a target duration */
export async function condenseScreenplay(
    screenplay: string,
    targetDurationSeconds: number,
    pacing: 'slow' | 'moderate' | 'fast',
    sequenceMode: 'narrative' | 'freeform',
    title: string,
): Promise<string> {
    const authHeaders = await getAuthHeaders();
    const res = await fetch('/api/condense-screenplay', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ screenplay, targetDurationSeconds, pacing, sequenceMode, title, openaiKey: getProviderConfig().openaiKey, ...getLLMKeyBag(), brain: getSelectedBrain() }),
    });

    const data = await res.json();
    if (!res.ok) throw aiBodyError(data, 'Condensing failed.'); // ai-switch-offer: the screen that catches it shows [Use X]
    recordUsageFromResponse(data);
    saySwitched(data);
    return data.screenplay;
}

