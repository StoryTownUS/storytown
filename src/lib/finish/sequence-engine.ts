/* ═══════════════════════════════════════════════════════════════
   Finish — Sequence Engine
   
   Builds a FinishSequence from project-store data.
   Reads ShotRows + Scenes → produces an ordered, timed clip list
   with stored globalStart positions.
   
   Rules:
     - APPROVED ONLY: only ShotRows with media.videoRef are included
     - ORDER: meta.finishOrder ?? ShotRow.order
     - TRIM: trimIn/trimOut are ABSOLUTE seconds from clip start
     - globalStart: STORED per clip, recomputed as batch
   ═══════════════════════════════════════════════════════════════ */

import type { Scene, ShotRow } from '@/lib/schema';
import { getShotDuration } from '@/lib/shot-display';
import { buildShotLabelMap } from '@/lib/shot-label';

/* ─── Types ─── */

/** Finish-specific metadata stored in ShotRow.meta */
export interface FinishMeta {
    trimIn: number;          // ABSOLUTE seconds from clip start. Default: 0
    trimOut: number;         // ABSOLUTE seconds from clip start. Default: durationSeconds
    /** Gap (hole) before this clip on the timeline, seconds. Trim leaves it; the user deletes it. */
    gapBefore: number;
    dialogueGain: number;    // 0–100, default 100
    ambientGain: number;     // 0–100, default 40
    musicGain: number;       // 0–100, default 60
    finishOrder?: number;    // If exists, overrides ShotRow.order
    globalStart: number;     // Cumulative offset in full sequence (seconds). STORED, not computed.
}

/** A single clip in the finish sequence (resolved with blob URLs) */
export interface FinishClipData {
    shotId: string;
    sceneId: string;
    sceneHeading: string;
    beatType: string;
    beatLabel: string;
    /** Canonical shot code from the ONE label map (shot-label.ts), e.g. "1B" or "2A T3" */
    label: string;
    action: string;

    // Camera metadata (for inspector)
    shotFraming?: string;
    movement?: string;
    emotion?: string;

    // Media blob URLs (resolved from media-url-cache)
    videoSrc: string;
    thumbnailSrc?: string;
    dialogueSrc?: string;
    ambientSrc?: string;
    musicSrc?: string;

    // Timing (from FinishMeta)
    trimIn: number;
    trimOut: number;
    effectiveDuration: number;  // trimOut - trimIn
    globalStart: number;        // cumulative offset

    // Audio levels (normalized 0–1)
    dialogueGain: number;
    ambientGain: number;
    musicGain: number;

    // UI state
    isFirstInScene: boolean;
    order: number;            // display order (finishOrder ?? ShotRow.order)

    /** True when this clip is a promoted still image (no video file, no embedded audio) */
    isStill: boolean;

    // Pan and Scan: crop offset for non-native aspect ratios (0.5 = center)
    cropOffset?: { x: number; y: number };
}

/** Scene-level audio span — ambience/soundtrack/VO laid under a whole scene */
export interface SceneAudioSpan {
    sceneId: string;
    /** Canonical scene label, e.g. "SC1" (scene number = sorted order + 1) */
    sceneLabel: string;
    heading: string;
    /** Global offset (seconds) where the scene's first clip starts */
    startTime: number;
    /** Total effective duration of the scene's clips */
    duration: number;
    ambientSrc?: string;
    musicSrc?: string;
    voiceoverSrc?: string;
}

/** The full sequence — ready for playback and export */
export interface FinishSequence {
    clips: FinishClipData[];
    totalDurationSec: number;
    fps: number;
    sceneBreaks: SceneBreak[];
    /** Scene-level audio spans (empty when no scene has audio) */
    sceneAudio: SceneAudioSpan[];
}

/** Scene divider data for the strip */
export interface SceneBreak {
    sceneId: string;
    heading: string;
    insertBeforeClipIndex: number;
    color?: string;
}

/* ─── Constants ─── */

const DEFAULT_FPS = 30;

const DEFAULT_FINISH_META: FinishMeta = {
    trimIn: 0,
    trimOut: 0,  // will be overridden to durationSeconds
    gapBefore: 0,
    dialogueGain: 100,
    ambientGain: 40,
    musicGain: 60,
    globalStart: 0,
};

/* ─── Core Builder ─── */

/**
 * Resolve FinishMeta from ShotRow.meta, applying defaults.
 * Call this instead of reading meta directly.
 */
export function resolveFinishMeta(shot: ShotRow): FinishMeta {
    const meta = shot.meta as Partial<FinishMeta> | undefined;
    // ONE TRIM TRUTH: trims live on the canonical top-level ShotRow fields
    // (trimIn/trimOut via getShotDuration) — the SAME place every editor
    // surface writes. meta.trimIn/trimOut was a second pocket nothing wrote;
    // reading it meant UI trims never reached the exports (dual-truth bug,
    // FINISH_NLE_LOG honest map #1). Gains stay in meta (their only home).
    const { rawDuration, trimIn, trimOut } = getShotDuration(shot);
    void rawDuration;
    const rawGap = (shot.meta as Record<string, unknown> | undefined)?.finishGapBefore;
    return {
        trimIn,
        trimOut,
        gapBefore: typeof rawGap === 'number' && isFinite(rawGap) && rawGap > 0 ? rawGap : 0,
        dialogueGain: meta?.dialogueGain ?? DEFAULT_FINISH_META.dialogueGain,
        ambientGain: meta?.ambientGain ?? DEFAULT_FINISH_META.ambientGain,
        musicGain: meta?.musicGain ?? DEFAULT_FINISH_META.musicGain,
        finishOrder: meta?.finishOrder,
        globalStart: meta?.globalStart ?? 0,
    };
}

/**
 * Get the effective display order for a ShotRow in Finish.
 * Uses meta.finishOrder if set, otherwise ShotRow.order.
 */
function getFinishOrder(shot: ShotRow): number {
    const meta = shot.meta as Partial<FinishMeta> | undefined;
    return meta?.finishOrder ?? shot.order;
}

/**
 * Filter and sort ShotRows for Finish.
 * ONLY includes shots with media.videoRef (approved/selected).
 * Orders by scene → finishOrder.
 */
export function filterAndSortForFinish(
    scenes: Scene[],
    shotRows: ShotRow[],
): { scene: Scene; shots: ShotRow[] }[] {
    // Build scene order map
    const sceneOrder = new Map(scenes.map((s) => [s.id, s.order]));
    const sceneMap = new Map(scenes.map((s) => [s.id, s]));

    // Filter: only shots with video media
    const eligible = shotRows.filter((sr) => sr.media?.videoRef);

    // Group by scene
    const grouped = new Map<string, ShotRow[]>();
    for (const shot of eligible) {
        const arr = grouped.get(shot.sceneId) || [];
        arr.push(shot);
        grouped.set(shot.sceneId, arr);
    }

    // Sort scenes by order, then shots within each scene by finishOrder
    const result: { scene: Scene; shots: ShotRow[] }[] = [];
    const sortedSceneIds = [...grouped.keys()].sort(
        (a, b) => (sceneOrder.get(a) ?? 0) - (sceneOrder.get(b) ?? 0),
    );

    for (const sceneId of sortedSceneIds) {
        const scene = sceneMap.get(sceneId);
        if (!scene) continue;
        const shots = grouped.get(sceneId) || [];
        shots.sort((a, b) => getFinishOrder(a) - getFinishOrder(b));
        result.push({ scene, shots });
    }

    return result;
}

/**
 * Build a FinishSequence from project data + resolved media URLs.
 * 
 * @param scenes - All scenes from project-store
 * @param shotRows - All ShotRows from project-store
 * @param mediaUrlMap - Map of mediaRef → blob:URL (from resolveMediaUrls)
 */
export function buildSequence(
    scenes: Scene[],
    shotRows: ShotRow[],
    mediaUrlMap: Map<string, string>,
    /**
     * #67: shotRowIds in CUT order (from deriveCutChain). When provided, the
     * export follows the wire chain and outtakes are excluded. Without it,
     * legacy scene/finishOrder sorting applies.
     */
    cutOrder?: string[],
): FinishSequence {
    let grouped: { scene: Scene; shots: ShotRow[] }[];

    if (cutOrder && cutOrder.length > 0) {
        // The cut: contiguous same-scene runs become groups (a re-imagined
        // cut may revisit a scene — each visit is its own group).
        const sceneById = new Map(scenes.map(s => [s.id, s]));
        const shotById = new Map(shotRows.map(s => [s.id, s]));
        grouped = [];
        let run: { scene: Scene; shots: ShotRow[] } | null = null;
        for (const id of cutOrder) {
            const shot = shotById.get(id);
            if (!shot?.media?.videoRef) continue; // export carries media-bearing clips only
            const scene = sceneById.get(shot.sceneId);
            if (!scene) continue;
            if (!run || run.scene.id !== scene.id) {
                run = { scene, shots: [] };
                grouped.push(run);
            }
            run.shots.push(shot);
        }
    } else {
        grouped = filterAndSortForFinish(scenes, shotRows);
    }
    const clips: FinishClipData[] = [];
    const sceneBreaks: SceneBreak[] = [];
    const sceneAudio: SceneAudioSpan[] = [];
    let globalOffset = 0;

    // Naming law: ALL display names come from the ONE label map.
    const labelMap = buildShotLabelMap(shotRows, scenes);

    // Scene numbers from sorted order — same source the label map uses.
    const sceneNumberMap = new Map<string, number>();
    [...scenes].sort((a, b) => a.order - b.order)
        .forEach((s, i) => sceneNumberMap.set(s.id, i + 1));

    for (const { scene, shots } of grouped) {
        // Insert scene break
        sceneBreaks.push({
            sceneId: scene.id,
            heading: scene.heading,
            insertBeforeClipIndex: clips.length,
            color: scene.color,
        });

        const sceneStart = globalOffset;

        for (let i = 0; i < shots.length; i++) {
            const shot = shots[i];
            const fm = resolveFinishMeta(shot);
            const effectiveDuration = Math.max(0, fm.trimOut - fm.trimIn);

            // Gaps are real timeline time — FCPXML clip offsets honor them
            // (the spine simply leaves the hole). MP4 server stitch does NOT
            // yet render gaps as black — logged limitation.
            globalOffset += fm.gapBefore;

            // Resolve media URLs
            const videoSrc = mediaUrlMap.get(shot.media!.videoRef!);
            if (!videoSrc) continue; // skip if video not resolved

            const clip: FinishClipData = {
                shotId: shot.id,
                sceneId: shot.sceneId,
                sceneHeading: scene.heading,
                beatType: shot.beatType || 'standard',
                beatLabel: shot.beatLabel || shot.beatType || '',
                label: labelMap.get(shot.id) ?? `${clips.length + 1}`,
                action: shot.action,

                shotFraming: shot.shotFraming,
                movement: shot.movement,
                emotion: shot.emotion,

                videoSrc,
                thumbnailSrc: shot.media?.thumbnailRef
                    ? mediaUrlMap.get(shot.media.thumbnailRef)
                    : undefined,
                dialogueSrc: shot.media?.audioRef
                    ? mediaUrlMap.get(shot.media.audioRef)
                    : undefined,
                ambientSrc: shot.media?.sfxRef
                    ? mediaUrlMap.get(shot.media.sfxRef)
                    : undefined,
                musicSrc: shot.media?.musicRef
                    ? mediaUrlMap.get(shot.media.musicRef)
                    : undefined,

                trimIn: fm.trimIn,
                trimOut: fm.trimOut,
                effectiveDuration,
                globalStart: globalOffset,

                dialogueGain: fm.dialogueGain / 100,
                ambientGain: fm.ambientGain / 100,
                musicGain: fm.musicGain / 100,

                isFirstInScene: i === 0,
                order: getFinishOrder(shot),
                isStill: shot.media!.videoRef!.startsWith('still-proxy:'),
                cropOffset: shot.cropOffset,
            };

            clips.push(clip);
            globalOffset += effectiveDuration;
        }

        // Scene-level audio span — laid under the scene's full duration
        const sceneDuration = globalOffset - sceneStart;
        const sm = scene.media;
        if (sceneDuration > 0 && sm && (sm.ambientRef || sm.soundtrackRef || sm.voiceoverRef)) {
            const ambientSrc = sm.ambientRef ? mediaUrlMap.get(sm.ambientRef) : undefined;
            const musicSrc = sm.soundtrackRef ? mediaUrlMap.get(sm.soundtrackRef) : undefined;
            const voiceoverSrc = sm.voiceoverRef ? mediaUrlMap.get(sm.voiceoverRef) : undefined;
            if (ambientSrc || musicSrc || voiceoverSrc) {
                sceneAudio.push({
                    sceneId: scene.id,
                    sceneLabel: `SC${sceneNumberMap.get(scene.id) ?? '?'}`,
                    heading: scene.heading,
                    startTime: sceneStart,
                    duration: sceneDuration,
                    ambientSrc,
                    musicSrc,
                    voiceoverSrc,
                });
            }
        }
    }

    return {
        clips,
        totalDurationSec: globalOffset,
        fps: DEFAULT_FPS,
        sceneBreaks,
        sceneAudio,
    };
}

/**
 * Recompute globalStart for all clips after a reorder or trim change.
 * Mutates the clips array in place and returns the new total duration.
 */
export function recomputeGlobalStarts(clips: FinishClipData[]): number {
    let offset = 0;
    for (const clip of clips) {
        clip.globalStart = offset;
        offset += clip.effectiveDuration;
    }
    return offset;
}
