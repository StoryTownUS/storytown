/**
 * Client-side service for the Beat Classifier API.
 * Sends scenes to the LLM for dramatic beat type classification.
 *
 * KGFLM Enhancement: Before calling the API, queries the scene library
 * for dramaturgically similar scenes and passes them as reference examples.
 * Returns gracefully (empty array) on failure — non-blocking.
 */

import type { StoryScene } from '@/lib/types';
import { useProjectStore } from '@/stores/project-store';
import { getScenesForShow, findSimilarScenes, buildFingerprint } from '@/stores/scene-library';
import { embedScene, isStoryEmbAvailable } from '@/lib/storyemb-client';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

export interface BeatClassification {
    sceneId: string;
    beatId: string;
    beatType: string;
    confidence: number;
}

/** Reference scene to pass to the API for prompt enrichment */
interface ReferenceScene {
    summary: string;
    beatType: string;
    dramaticPurpose: string;
    want: string;
    outcome: string;
    score: number;
}

/**
 * Query the scene library for reference scenes similar to the input scenes.
 * Returns an array of reference scenes to pass to the classify-beats API.
 * Gracefully returns empty array if library is too small or sidecar unavailable.
 */
async function findReferenceScenes(
    scenes: StoryScene[],
    showId: string,
): Promise<ReferenceScene[]> {
    try {
        const libraryScenes = await getScenesForShow(showId);
        if (libraryScenes.length < 3) {
            console.log(`[Beat Classifier] Library too small (${libraryScenes.length} scenes) — skipping enrichment`);
            return [];
        }

        // Check if we have embeddings and sidecar is available
        const hasEmbeddings = libraryScenes.some(s => s.embedding !== null);
        if (!hasEmbeddings) {
            console.log('[Beat Classifier] No embeddings in library — skipping enrichment');
            return [];
        }

        const sidecarUp = await isStoryEmbAvailable();
        if (!sidecarUp) {
            console.log('[Beat Classifier] StoryEmb sidecar unavailable — skipping enrichment');
            return [];
        }

        // Find similar scenes across the input scenes
        const refExamples: ReferenceScene[] = [];
        const usedIds = new Set<string>();

        for (const scene of scenes.slice(0, 5)) { // limit to first 5 scenes
            const fingerprint = buildFingerprint(scene);
            const queryEmb = await embedScene(fingerprint);
            if (!queryEmb) continue;

            const similar = await findSimilarScenes(showId, queryEmb, 2);
            for (const match of similar) {
                if (usedIds.has(match.scene.id)) continue;
                usedIds.add(match.scene.id);
                refExamples.push({
                    summary: match.scene.summary,
                    beatType: match.scene.beatType,
                    dramaticPurpose: match.scene.dramaticPurpose,
                    want: match.scene.want,
                    outcome: match.scene.outcome,
                    score: match.score,
                });
                if (refExamples.length >= 5) break; // cap at 5 total
            }
            if (refExamples.length >= 5) break;
        }

        if (refExamples.length > 0) {
            console.log(`[Beat Classifier] Found ${refExamples.length} reference scenes from library`);
        }
        return refExamples;
    } catch (err) {
        console.warn('[Beat Classifier] Library lookup failed (non-blocking):', err);
        return [];
    }
}

export async function classifyBeats(
    scenes: StoryScene[],
): Promise<BeatClassification[]> {
    // Slice 7.7: read from project-store (SSoT)
    const showId = useProjectStore.getState().project?.name || 'default';

    // KGFLM: Query scene library for reference scenes
    const referenceScenes = await findReferenceScenes(scenes, showId);

    const res = await fetch('/api/classify-beats', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
            scenes,
            referenceScenes: referenceScenes.length > 0 ? referenceScenes : undefined,
        }),
    });

    if (!res.ok) {
        console.warn('[Beat Classifier] API failed:', res.status);
        return []; // graceful fallback — engine runs without classification
    }

    const data = await res.json();
    return data.classifications || [];
}
