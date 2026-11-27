/* ═══════════════════════════════════════════════════════════════
   Story Town — Shot Display Utilities
   
   Centralized display fallbacks for ShotRow fields.
   These replicate the implicit fallbacks that lived inside
   shotRowToLegacyShot() so they survive adapter deletion.
   
   Phase 2A (SSoT migration): created to decouple display logic
   from the legacy adapter.
   ═══════════════════════════════════════════════════════════════ */

import type { ShotRow, Framing, BibleEntity } from '@/lib/schema';
import { trackEvent } from '@/lib/posthog';

/* ─── Duration — Single Source of Truth ─── */

/** Canonical default when ShotRow.durationSeconds is missing or zero. */
export const DEFAULT_SHOT_DURATION = 5;

/** Resolved timing values for a single shot. */
export interface ShotTiming {
    /** durationSeconds with fallback applied. */
    rawDuration: number;
    /** Start trim point in seconds. */
    trimIn: number;
    /** End trim point in seconds. */
    trimOut: number;
    /** trimOut − trimIn, clamped to ≥ 0. Never negative, never NaN. */
    effectiveDuration: number;
}

/**
 * Canonical duration resolver — EVERY consumer must use this.
 *
 * Rules (locked):
 *   rawDuration = durationSeconds || DEFAULT_SHOT_DURATION
 *   trimIn      = trimIn ?? 0
 *   trimOut     = trimOut ?? rawDuration
 *   effective   = max(0, trimOut − trimIn)
 *
 * No other fallback constants, no extra clamps. If a consumer needs
 * a floor (e.g. 0.1s minimum for the clock), it applies it AFTER
 * calling this function and documents WHY.
 */
export function getShotDuration(
    shot: Pick<ShotRow, 'durationSeconds' | 'trimIn' | 'trimOut'>,
): ShotTiming {
    const rawDuration = shot.durationSeconds || DEFAULT_SHOT_DURATION;
    const trimIn = shot.trimIn ?? 0;
    const trimOut = shot.trimOut ?? rawDuration;
    const effectiveDuration = Math.max(0, trimOut - trimIn);
    return { rawDuration, trimIn, trimOut, effectiveDuration };
}

/* ─── Image Version Helpers ─── */

/**
 * Get the clamped active image version index for a shot.
 *
 * Phase 3C: single point of truth for all activeImageVersion reads.
 * Clamps the stored pointer to array bounds — handles the case where
 * Phase 3B's migration filtered blob URLs and shortened the array,
 * leaving the pointer out of bounds.
 *
 * Returns 0 if no versions exist.
 */
export function getActiveImageVersionIdx(shot: ShotRow): number {
    const versions = shot.media?.imageVersions ?? [];
    if (versions.length === 0) return 0;
    const stored = shot.activeImageVersion ?? 0;
    const clamped = Math.min(Math.max(0, stored), versions.length - 1);
    if (clamped !== stored && stored >= 0) {
        console.warn(
            `[shot-display] activeImageVersion clamped: ${stored} → ${clamped} for shot ${shot.id}`
        );
        trackEvent('image_version_clamped', {
            stored,
            clamped,
            shotId: shot.id,
            versionsLength: versions.length,
        });
    }
    return clamped;
}

/**
 * Get the count of persisted image versions for a shot.
 * Reads from canonical media.imageVersions[].
 */
export function getImageVersionCount(shot: ShotRow): number {
    return shot.media?.imageVersions?.length ?? 0;
}

/* ─── Bible Entity Image Version Helpers ─── */

/**
 * Get the clamped active image version index for a Bible entity.
 * Same logic as getActiveImageVersionIdx (ShotRow) — reads from
 * entity.media?.imageVersions and entity.activeImageVersion.
 *
 * Returns 0 if no versions exist.
 */
export function getBibleActiveImageVersionIdx(entity: BibleEntity): number {
    const versions = entity.media?.imageVersions ?? [];
    if (versions.length === 0) return 0;
    const stored = entity.activeImageVersion ?? 0;
    const clamped = Math.min(Math.max(0, stored), versions.length - 1);
    if (clamped !== stored && stored >= 0) {
        console.warn(
            `[shot-display] Bible activeImageVersion clamped: ${stored} → ${clamped} for entity ${entity.id}`
        );
        trackEvent('bible_image_version_clamped', {
            stored,
            clamped,
            entityId: entity.id,
            versionsLength: versions.length,
        });
    }
    return clamped;
}

/**
 * Get the count of persisted image versions for a Bible entity.
 * Reads from canonical media.imageVersions[].
 */
export function getBibleImageVersionCount(entity: BibleEntity): number {
    return entity.media?.imageVersions?.length ?? 0;
}

/* ─── Structural Contract ─── */

/**
 * TRANSITIONAL SCAFFOLDING — delete after Phase 4D.
 * 
 * Narrow interface capturing fields that VPB/Muybridge leaf components read.
 * Both legacy Shot and canonical ShotRow structurally satisfy this contract.
 * 
 * Lifecycle:
 *   Phase 2C/2D: Created. Leaf components type their prop as ShotDisplayInput.
 *   Phase 2E:    Dead code deleted (synthesizeGrammarLock, framingToLegacy).
 *                shotRowToLegacyShot STAYS (2 live consumers: use-shot-sync,
 *                use-concept-pipeline). PDF export migrated to project-store.
 *   Phase 4D:    prompt-compiler, placement-resolver, frame-context migrate
 *                to accept ShotRow. The `as Shot` casts in use-vpb-generation
 *                are removed. ShotDisplayInput is deleted. All consumers
 *                compile directly against ShotRow.
 * 
 * DO NOT add fields here that aren't on ShotRow — this type exists to bridge,
 * not to diverge. If VPB needs a new ShotRow field, read it from ShotRow
 * directly (which satisfies this interface).
 */
export interface ShotDisplayInput {
    // ── Identity (Shot: shotId/shotNumber, ShotRow: id/order) ──
    /** ShotRow.id or Shot.shotId — stable UUID */
    shotId?: string;
    id?: string;
    /** ShotRow.order (0-based) or Shot.shotNumber (1-based) */
    order?: number;
    shotNumber?: number;

    // ── Narrative (same name on both types) ──
    action?: string;
    beatLabel?: string;
    beatType?: string;
    scriptText?: string;
    voiceover?: string;
    subjectDescription?: string;
    setting?: string;
    emotion?: string;
    durationSeconds?: number;

    // ── Camera ──
    grammarLock?: {
        framing?: string;
        angle?: string;
        movement?: string;
        subjectScale?: string;
        composition?: string;
        locked?: boolean;
    };
    shotFraming?: Framing;
    framingOverride?: string;

    // ── Visual ──
    /** ShotRow.prompt or Shot.visualPrompt */
    prompt?: string;
    visualPrompt?: string;
    
    // ── Montage ──
    sequence?: unknown[];
    sequenceDirection?: string;
    
    // ── Legacy fields (Shot-only, used by some leaves) ──
    assetSource?: string;
    compositionMode?: string;

    // ── Muybridge (added Phase 2D) ──
    performanceRequired?: boolean;
    sceneId?: string;
    /** Camera trajectory hint — Shot-only */
    trajectoryHint?: string;
    /** Cinematography metadata — Shot-only */
    cinematography?: import('@/lib/agents/types').ShotCinematography;
}

/**
 * Get the stable shot ID from either Shot or ShotRow.
 */
export function getShotId(shot: ShotDisplayInput): string {
    return shot.id || shot.shotId || '';
}

/**
 * Get 1-based shot number for display from either Shot or ShotRow.
 */
export function getShotNumber(shot: ShotDisplayInput): number {
    if (shot.shotNumber !== undefined) return shot.shotNumber;
    if (shot.order !== undefined) return shot.order + 1;
    return 0;
}

/**
 * Get the generation prompt from either Shot or ShotRow.
 */
export function getShotPrompt(shot: ShotDisplayInput): string {
    return shot.prompt || shot.visualPrompt || '';
}

/**
 * Display-ready beat label.
 * Fallback: first 40 chars of action (matches shotRowToLegacyShot behavior).
 */
export function displayBeatLabel(shot: ShotRow): string {
    return shot.beatLabel || shot.action.slice(0, 40);
}

/**
 * Display-ready script text.
 * Fallback: action (same narrative intent, different format).
 */
export function displayScriptText(shot: ShotRow): string {
    return shot.scriptText || shot.action;
}

/**
 * Display-ready subject description.
 * Fallback: action (camera sees what the character does).
 */
export function displaySubject(shot: ShotRow): string {
    return shot.subjectDescription || shot.action;
}

/**
 * Display-ready voiceover text.
 * Fallback: empty string (no narration is valid).
 */
export function displayVoiceover(shot: ShotRow): string {
    return shot.voiceover || '';
}

/**
 * Display-ready setting.
 * Fallback: empty string.
 */
export function displaySetting(shot: ShotRow): string {
    return shot.setting || '';
}

/**
 * Display-ready emotion.
 * Fallback: empty string.
 */
export function displayEmotion(shot: ShotRow): string {
    return shot.emotion || '';
}

/**
 * Display-ready beat type.
 * Fallback: 'body' (matches shotRowToLegacyShot default).
 */
export function displayBeatType(shot: ShotRow): string {
    return shot.beatType || 'body';
}

/**
 * 1-based shot number for display.
 * ShotRow.order is 0-based; UI shows 1-based.
 */
export function displayShotNumber(shot: ShotRow): number {
    return shot.order + 1;
}

/**
 * Resolve framing from ShotRow.
 * 
 * Phase 2B (option b): temporary precedence read.
 * Checks shotFraming first, then falls back to framingOverride and grammarLock.framing.
 * After Phase 3B migration populates shotFraming everywhere, the fallbacks become dead code.
 * Remove fallbacks in Phase 4A.
 */
export function resolveFraming(shot: ShotDisplayInput | ShotRow): Framing {
    // Canonical field (populated by migration or new writes)
    if (shot.shotFraming) return shot.shotFraming;
    
    // Fallback: framingOverride (set by VPB slider)
    if (shot.framingOverride) return stringToFraming(shot.framingOverride);
    
    // Fallback: grammarLock.framing (set by cinematographer)
    if (shot.grammarLock?.framing) return stringToFraming(shot.grammarLock.framing as string);
    
    // Default
    return 'MCU';
}

/**
 * Convert legacy framing string → parametric Framing enum.
 * Handles the various string formats used by cinematographer and VPB slider.
 */
export function stringToFraming(framing: string): Framing {
    const f = framing.toLowerCase();
    if (f.includes('extreme') && f.includes('wide')) return 'WS';
    if (f.includes('wide') || f.includes('establishing')) return 'WS';
    if (f.includes('extreme') && f.includes('close')) return 'ECU';
    if (f.includes('medium') && f.includes('close')) return 'MCU';
    if (f.includes('close')) return 'CU';
    if (f.includes('medium')) return 'MS';
    if (f === 'ws') return 'WS';
    if (f === 'ms') return 'MS';
    if (f === 'mcu') return 'MCU';
    if (f === 'cu') return 'CU';
    if (f === 'ecu') return 'ECU';
    return 'MCU';
}

/**
 * Convert canonical Framing enum → VPB numeric slider value (ShotFraming).
 * Bridge between the schema domain (Framing) and the UI domain (ShotFraming).
 * 
 * TRANSITIONAL — delete after Phase 4D when VPB stores Framing directly
 * instead of numeric slider positions.
 */
export function framingToSlider(framing: Framing): number {
    switch (framing) {
        case 'WS':  return 1;  // wide
        case 'MS':  return 3;  // medium
        case 'MCU': return 4;  // medium close-up
        case 'CU':  return 5;  // close-up
        case 'ECU': return 7;  // extreme close-up
        // C15 sizes → their stop on the same 9-stop scale (master 0 … macro 8)
        case 'EWS': case 'MST': return 0;
        case 'FS': case 'MWS': return 2;
        case 'BCU': return 6;
        case 'INS': return 7;
        case 'MAC': return 8;
        default:    return 3;  // medium
    }
}
