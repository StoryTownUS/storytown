/* ═══════════════════════════════════════════════════════════════
   Story Town — Rebuild Shots From Screenplay
   
   Unified rebuild entry point. Routes through buildShotListFromScreenplay
   (the single compiler) for all shot generation.
   
   Used by: ScreenplayEditor syncToPipeline, Storyboard rebuild banner.
   ═══════════════════════════════════════════════════════════════ */

import { screenplayLinesOf } from '@/lib/screenplay-record';
import { buildShotListFromScreenplay, compiledShotsToLegacy } from '@/lib/beat-extractor';
import type { Shot } from '@/lib/types';

import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useProjectStore } from '@/stores/project-store';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
// Slice 7.3: project-store is the SSoT for concept data.
// Wizard-store shadow-writes preserved for transitional compatibility (removed in 7.6).

/** Fire-and-forget pipeline event via the bridge endpoint */
async function emitPipeline(action: 'start' | 'done' | 'error' | 'wire', nodeId: string, label: string, meta?: Record<string, unknown>) {
    if (typeof window === 'undefined') return; // SSR guard
    return fetch('/api/dev/pipeline-emit', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ action, nodeId, label, meta, targetId: meta?.targetId }),
    }).catch(() => {/* silent — debugger is optional */});
}

/** Emit pipeline events sequentially so start always arrives before done */
async function emitRebuildEvents(result: RebuildResult, styleId: string) {
    // User Input → start/done
    await emitPipeline('start', 'user-input', 'User Input', { source: 'rebuild-shots' });
    await emitPipeline('done', 'user-input', 'User Input', {
        output: { source: 'rebuild-shots', screenplay: '(loaded from file)' },
    });

    // Wire: user-input → story-planner (matches WIRE_REGISTRY)
    await emitPipeline('wire', 'user-input', 'Wire', {
        targetId: 'story-planner',
        data: { screenplayLength: 'loaded', directingStyle: styleId },
    });

    // Shot Grammar Engine (Layer 2 — beat-extractor) → start/done
    await emitPipeline('start', 'beat-extractor', 'Beat Extractor (Shot Grammar)', {
        sceneCount: result.sceneCount, directingStyle: styleId,
    });
    await emitPipeline('done', 'beat-extractor', 'Beat Extractor (Shot Grammar)', {
        output: { shots: result.shots.length, scenes: result.sceneCount },
    });

    // Story Planner → start/done
    await emitPipeline('start', 'story-planner', 'Story Planner', { source: 'rebuild' });
    await emitPipeline('done', 'story-planner', 'Story Planner', {
        output: {
            shots: result.shots.length,
            characters: result.characterCount,
            locations: result.locationCount,
        },
    });

    // Wire: story-planner → enrich-story (matches WIRE_REGISTRY)
    await emitPipeline('wire', 'story-planner', 'Wire', {
        targetId: 'enrich-story',
        data: {
            shots: result.shots.length,
            characters: result.characterCount,
            locations: result.locationCount,
        },
    });

    // Story Enricher → start/done (marks the node as processed)
    await emitPipeline('start', 'enrich-story', 'Story Enricher', {
        source: 'rebuild', shots: result.shots.length,
    });
    await emitPipeline('done', 'enrich-story', 'Story Enricher', {
        output: {
            shots: result.shots.length,
            characters: result.characterCount,
            locations: result.locationCount,
        },
    });

    // Wire: enrich-story → beat-extractor (matches WIRE_REGISTRY, Layer 2)
    await emitPipeline('wire', 'enrich-story', 'Wire', {
        targetId: 'beat-extractor',
        data: { shots: result.shots.length, scenes: result.sceneCount },
    });

    // Wire: enrich-story → extract-bibles (matches WIRE_REGISTRY)
    await emitPipeline('wire', 'enrich-story', 'Wire', {
        targetId: 'extract-bibles',
        data: {
            shots: result.shots.length,
            characters: result.characterCount,
            locations: result.locationCount,
        },
    });
}

export interface RebuildResult {
    shots: Shot[];
    sceneCount: number;
    characterCount: number;
    locationCount: number;
}

/**
 * Rebuilds the shot list from screenplay text using the unified compiler.
 * Does NOT mutate any store — returns the result for the caller to apply.
 *
 * Uses compiledShotsToLegacy (the single mapping function) to convert
 * compiler output → legacy Shot[]. No duplication with generateShotsForConcept.
 */
export function rebuildShotsFromScreenplay(
    screenplayText: string,
    styleId?: string,
    durationSeconds?: number,
    /** v1.8: the screenplay record's real typed lines — used instead of re-parsing text. */
    lines?: import('@/lib/screenplay-model').ScreenplayLine[],
): RebuildResult | null {
    if (!screenplayText.trim() && !(lines && lines.length)) return null;

    const result = buildShotListFromScreenplay({
        screenplayText,
        directorStyle: styleId || 'classical',
        lines,
    });

    if (!result || result.shots.length === 0) return null;

    const targetDuration = durationSeconds ?? 30;
    const avgDuration = targetDuration / result.shots.length;

    // Single mapping function — same one used by generateShotsForConcept
    const shots = compiledShotsToLegacy(result.shots, { conceptId: 0, avgDuration });

    return {
        shots,
        sceneCount: result.sceneCount,
        characterCount: result.characterNames.size,
        locationCount: result.sceneCount,
    };
}

/**
 * One-call convenience: rebuilds shots and updates the wizard store.
 *
 * When concept.scenes exists (the normal case), delegates to generateShotList()
 * which uses the unified compiler pipeline. Falls back to text parsing
 * from concept.screenplay only when scenes are missing.
 *
 * If currentImageUrls is provided, archives existing storyboard images
 * into the bible store before replacing shots so they become reusable assets.
 */
export async function rebuildAndApply(currentImageUrls?: Record<number, string>): Promise<RebuildResult | null> {
    // Slice 7.7: read concept from project-store SSoT only
    const projStore = useProjectStore.getState();
    const concept = projStore.selectedConcept();
    if (!concept) return null;

    // ── Archive existing storyboard images before replacing shots ──
    if (currentImageUrls && Object.keys(currentImageUrls).length > 0) {
        try {
            const { useBibleStore } = require('@/stores/bible-store');
            const bibleStore = useBibleStore.getState();
            const existingShots = concept.shots || [];
            const batchId = `rebuild-${Date.now()}`;
            const archived = Object.entries(currentImageUrls).map(([idxStr, imageUrl]) => {
                const idx = Number(idxStr);
                const shot = existingShots[idx];
                return {
                    shotLabel: shot?.beatLabel || `Shot ${idx + 1}`,
                    imageUrl,
                    beatType: shot?.beatType || 'unknown',
                    archivedAt: Date.now(),
                    batchId,
                };
            });
            bibleStore.archiveStoryboardImages(archived);
            console.log(`[rebuildAndApply] Archived ${archived.length} storyboard images as reusable assets`);
        } catch (err) {
            console.warn('[rebuildAndApply] Image archiving failed:', err);
        }
    }

    // ── PRIMARY PATH: Use generateShotList() when scenes exist ──
    // This delegates to the unified compiler via generateShotsForConcept
    if (concept.scenes && concept.scenes.length > 0) {
        try {
            const { generateShotList } = await import('@/hooks/use-concept-pipeline');
            console.log(`[rebuildAndApply] Delegating to generateShotList — ${concept.scenes.length} scenes available`);
            await generateShotList(concept.id);

            const updatedConcept = useProjectStore.getState().selectedConcept();
            usePipelineUIStore.getState().setShotsNeedRebuild(false);

            return {
                shots: updatedConcept?.shots || [],
                sceneCount: concept.scenes.length,
                characterCount: new Set(
                    (updatedConcept?.shots || []).flatMap(s =>
                        (s.subjectDescription || '').split(',').map(n => n.trim()).filter(Boolean)
                    )
                ).size,
                locationCount: new Set(
                    (updatedConcept?.shots || []).map(s => s.setting).filter(Boolean)
                ).size,
            };
        } catch (err) {
            console.warn('[rebuildAndApply] generateShotList failed, falling back to text path:', err);
        }
    }

    // ── FALLBACK: Re-parse screenplay text (only when scenes don't exist) ──
    // Now routes through the same unified compiler instead of the dead
    // processAllScenes() stub from shot-grammar-engine
    if (!concept.screenplay) return null;

    const pui = usePipelineUIStore.getState();
    const styleId = pui.preferredDirectingStyle || 'classical';
    const targetDuration = pui.editorialSettings?.targetDuration ?? 30;
    console.log(`[rebuildAndApply] Fallback: compiler text path, style: "${styleId}", duration: ${targetDuration}s`);
    const result = rebuildShotsFromScreenplay(concept.screenplay, styleId, targetDuration, screenplayLinesOf(concept) ?? undefined);
    if (!result) return null;

    emitRebuildEvents(result, styleId);

    // Slice 7.3: canonical write → project-store
    projStore.updateConcept(concept.id, { shots: result.shots });


    pui.setShotsNeedRebuild(false);

    console.log(`[ShotCompiler] Fallback rebuilt: ${result.sceneCount} scenes → ${result.shots.length} shots`);
    return result;
}
