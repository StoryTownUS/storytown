/* ═══════════════════════════════════════════════════════════════
   Story Town — Drift Detection Engine

   Determines whether a shot's generated content (image/video/audio)
   is still in sync with its current narrative inputs (prompt, bible
   refs, script text).

   The hash is invisible to the user. They see:
     "This no longer matches your intention"
   Not:
     "Hash a3f1b2c4 !== hash 7e2d9a01"

   Uses FNV-1a: fast, deterministic, no crypto dependency.
   ═══════════════════════════════════════════════════════════════ */

import type { ShotRow, BibleEntity } from '@/lib/schema';

/* ─── FNV-1a Hash (32-bit) ─── */

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * Fast non-cryptographic hash. Returns 8-char hex string.
 * Deterministic: same input always produces same output.
 */
function fnv1a(input: string): string {
    let hash = FNV_OFFSET;
    for (let i = 0; i < input.length; i++) {
        hash ^= input.charCodeAt(i);
        hash = Math.imul(hash, FNV_PRIME);
    }
    // Convert to unsigned 32-bit, then to 8-char hex
    return (hash >>> 0).toString(16).padStart(8, '0');
}

/* ─── Drift Result ─── */

export interface DriftResult {
    /** The shot's generated image/video is out of sync */
    imageStale: boolean;
    /** The shot's generated audio (VO) is out of sync */
    audioStale: boolean;
    /** Human-readable reason (shown to user) */
    reason: string;
    /** Whether any content is stale */
    isStale: boolean;
}

/** No drift detected */
const FRESH: DriftResult = {
    imageStale: false,
    audioStale: false,
    reason: '',
    isStale: false,
};

/* ─── Bible Entity Fingerprint ─── */

/**
 * Fingerprint a bible entity for hashing.
 * Uses: id + updatedAt + description hash + imageRef key.
 * Does NOT hash image bytes — only the reference key.
 */
function entityFingerprint(entity: BibleEntity): string {
    const parts = [
        entity.id,
        String(entity.updatedAt || 0),
        entity.description || '',
        entity.media?.imageRef || '',
        entity.physicalDescription || '',
        entity.wardrobe || '',
    ];
    return parts.join('|');
}

/* ─── Generation Hash ─── */

/**
 * Compute the generation hash for a shot.
 *
 * Inputs (order matters for determinism):
 *   1. prompt
 *   2. characterIds (sorted)
 *   3. locationId
 *   4. Bible entity fingerprints (for referenced entities)
 *   5. Shot framing + movement
 *
 * When the hash of these inputs changes, the shot's image/video
 * no longer matches the current state of the project.
 */
export function computeGenerationHash(
    shot: ShotRow,
    entities: BibleEntity[],
): string {
    const entityMap = new Map(entities.map(e => [e.id, e]));

    // 1. Prompt (the primary generation input)
    const prompt = shot.prompt || '';

    // 2. Character fingerprints (sorted by ID for determinism)
    const charPrints = [...shot.characterIds]
        .sort()
        .map(id => {
            const entity = entityMap.get(id);
            return entity ? entityFingerprint(entity) : id;
        })
        .join(';');

    // 3. Location fingerprint
    const locPrint = shot.locationId
        ? (() => {
            const loc = entityMap.get(shot.locationId);
            return loc ? entityFingerprint(loc) : shot.locationId;
        })()
        : '';

    // 4. Camera parameters
    const camera = [
        shot.shotFraming || '',
        shot.movement || '',
        shot.shotComposition || '',
        shot.viewType || '',
    ].join(',');

    // 5. Action text (narrative source)
    const action = shot.action || '';

    // Combine all inputs
    const combined = [prompt, charPrints, locPrint, camera, action].join('\n');
    return fnv1a(combined);
}

/* ─── Voiceover Hash ─── */

/**
 * Compute a hash for the voiceover text.
 * Used to detect when script/dialogue changed after TTS was generated.
 */
export function computeVoiceoverHash(voiceoverText: string): string {
    return fnv1a(voiceoverText.trim());
}

/* ─── Drift Detection ─── */

/**
 * Detect whether a shot's generated content has drifted from its inputs.
 *
 * Returns FRESH if:
 *   - Shot has no generated content (nothing to be stale)
 *   - Shot has no stored hash (never been stamped — pre-drift-era shot)
 *   - Current hash matches stored hash
 *
 * Returns stale if:
 *   - Current hash differs from stored hash
 */
export function detectDrift(
    shot: ShotRow,
    entities: BibleEntity[],
): DriftResult {
    // No generated content → nothing to be stale
    const hasImage = !!(shot.media?.imageRef || shot.media?.videoRef);
    const hasAudio = !!(shot.media?.audioRef);

    if (!hasImage && !hasAudio) return FRESH;

    let imageStale = false;
    let audioStale = false;
    const reasons: string[] = [];

    // ── Image/Video drift ──
    if (hasImage && shot.generationHash) {
        const currentHash = computeGenerationHash(shot, entities);
        if (currentHash !== shot.generationHash) {
            imageStale = true;
            reasons.push('Visual no longer matches your current script');
        }
    }

    // ── Audio drift ──
    if (hasAudio && shot.voiceoverHash) {
        const currentVoText = shot.voiceover || shot.scriptText || '';
        if (currentVoText.trim()) {
            const currentHash = computeVoiceoverHash(currentVoText);
            if (currentHash !== shot.voiceoverHash) {
                audioStale = true;
                reasons.push('Voice no longer matches your current dialogue');
            }
        }
    }

    // ── Screenplay sync (existing system — also contributes) ──
    if (shot.screenplaySyncStatus === 'needs_review') {
        if (!imageStale && hasImage) {
            imageStale = true;
            reasons.push('Scene was revised since this shot was created');
        }
    }

    if (!imageStale && !audioStale) return FRESH;

    return {
        imageStale,
        audioStale,
        reason: reasons[0] || 'This no longer matches your intention',
        isStale: true,
    };
}

/* ─── Stamp Generation ─── */

/**
 * After successful generation, stamp the shot with the current hash.
 * Returns partial ShotRow updates — spread into updateShotRow().
 *
 * Usage:
 *   const stamp = stampGeneration(shot, entities);
 *   updateShotRow(shot.id, stamp);
 */
export function stampGeneration(
    shot: ShotRow,
    entities: BibleEntity[],
): Pick<ShotRow, 'generationHash'> {
    return {
        generationHash: computeGenerationHash(shot, entities),
    };
}

/**
 * After successful VO generation, stamp the shot with the current VO hash.
 */
export function stampVoiceover(
    voiceoverText: string,
): Pick<ShotRow, 'voiceoverHash'> {
    return {
        voiceoverHash: computeVoiceoverHash(voiceoverText),
    };
}
