/* ═══════════════════════════════════════════════════════════════
   Transition Naming — #48/#56
   
   Pure functions that derive canonical labels and filenames for
   Muybridge transition clips. Uses getShotLabel() from shot-label.ts
   — the single source of truth for production-standard shot codes
   (1A, 2C, etc.) — so Gallery, container header, download, and
   export can never disagree with what the user sees on the
   storyboard cards.
   
   Identity model:
     Shot-pair: "SC1: 1C→1D"  (when both frames wire to shot nodes)
     Free-cable: "T-3"        (imported images, grabbed frames, etc.)
   ═══════════════════════════════════════════════════════════════ */

import type { ShotRow, Scene } from '@/lib/schema';
import { getShotLabel } from '@/lib/shot-label';

/* ─── Label Resolution ─── */

/**
 * Derive a human-readable transition label from its identity.
 * Uses production-standard shot codes from shot-label.ts (1A, 2C, ...),
 * the same codes displayed on storyboard cards.
 *
 * Examples:
 *   Shot-pair:   "SC1: 1C→1D"
 *   Cross-scene: "SC1→SC2: 1D→2A"
 *   Free-cable:  "T-3"
 *   Fallback:    "Transition"
 */
export function resolveTransitionLabel(
    fromShotRowId: string | undefined,
    toShotRowId: string | undefined,
    containerSerial: string | undefined,
    shotRows: ShotRow[],
    scenes: Scene[],
): string {
    if (fromShotRowId && toShotRowId) {
        const from = shotRows.find(s => s.id === fromShotRowId);
        const to = shotRows.find(s => s.id === toShotRowId);
        if (from && to) {
            // Use the canonical shot-label.ts codes — single source of truth
            const fromLabel = getShotLabel(from, scenes, shotRows);
            const toLabel = getShotLabel(to, scenes, shotRows);
            const fromScene = scenes.find(s => s.id === from.sceneId);
            const toScene = scenes.find(s => s.id === to.sceneId);
            const sortedScenes = [...scenes].sort((a, b) => a.order - b.order);
            const fromSceneNum = fromScene ? sortedScenes.findIndex(s => s.id === fromScene.id) + 1 : 1;
            const toSceneNum = toScene ? sortedScenes.findIndex(s => s.id === toScene.id) + 1 : 1;

            if (fromSceneNum === toSceneNum) {
                return `SC${fromSceneNum}: ${fromLabel}→${toLabel}`;
            }
            // Cross-scene transition
            return `SC${fromSceneNum}→SC${toSceneNum}: ${fromLabel}→${toLabel}`;
        }
    }
    if (containerSerial) return containerSerial;
    return 'Transition';
}

/**
 * Resolve the display label for a registered transition clip.
 * Uses frozen provenance labels when available (the source-take labels
 * captured at generation time), falling back to live-derived labels.
 *
 * Examples:
 *   With provenance: "SC1: 1A T2→1B T3"
 *   Without:         "SC1: 1C→1D" (live-derived)
 *   Free-cable:      "T-3"
 */
export function resolveTransitionDisplayLabel(
    clip: {
        fromLabelAtGen?: string;
        toLabelAtGen?: string;
        fromShotRowId?: string;
        toShotRowId?: string;
        containerSerial?: string;
        label?: string;
    },
    shotRows: ShotRow[],
    scenes: Scene[],
): string {
    // Frozen provenance labels — written once at generation time
    if (clip.fromLabelAtGen && clip.toLabelAtGen) {
        const from = clip.fromShotRowId ? shotRows.find(s => s.id === clip.fromShotRowId) : undefined;
        const fromScene = from ? scenes.find(s => s.id === from.sceneId) : undefined;
        const sortedScenes = [...scenes].sort((a, b) => a.order - b.order);
        const sceneNum = fromScene ? sortedScenes.findIndex(s => s.id === fromScene.id) + 1 : 1;
        
        // Check for cross-scene
        const to = clip.toShotRowId ? shotRows.find(s => s.id === clip.toShotRowId) : undefined;
        const toScene = to ? scenes.find(s => s.id === to.sceneId) : undefined;
        const toSceneNum = toScene ? sortedScenes.findIndex(s => s.id === toScene.id) + 1 : sceneNum;
        
        if (sceneNum === toSceneNum) {
            return `SC${sceneNum}: ${clip.fromLabelAtGen}\u2192${clip.toLabelAtGen}`;
        }
        return `SC${sceneNum}\u2192SC${toSceneNum}: ${clip.fromLabelAtGen}\u2192${clip.toLabelAtGen}`;
    }
    
    // Fallback: live-derived label
    return resolveTransitionLabel(
        clip.fromShotRowId, clip.toShotRowId, clip.containerSerial,
        shotRows, scenes,
    );
}

/* ─── Identity Key ─── */

/**
 * Build the identity segment of a transition media key.
 * This is the part between `transition-video:{pid}:` and `:{takeId}`.
 *
 * Shot-pair: "{fromShotRowId}:{toShotRowId}"
 * Free-cable: "T-{seq}"
 */
export function buildTransitionIdentity(
    fromShotRowId: string | undefined,
    toShotRowId: string | undefined,
    containerSerial: string | undefined,
): string {
    if (fromShotRowId && toShotRowId) {
        return `${fromShotRowId}:${toShotRowId}`;
    }
    if (containerSerial) return containerSerial;
    return `unknown-${Date.now()}`;
}

/* ═══════════════════════════════════════════════════════════════
   Display Converters — ONE place for letter → T-number conversion

   Internal storage keeps letters (A, B, C). Display always shows
   T-numbers. Transition takes use lowercase t to distinguish from
   source-take T's in filenames.
   ═══════════════════════════════════════════════════════════════ */

/** Convert 0-based version index → display T-number: "T1", "T2" */
export function takeDisplayLabel(index: number): string {
    return `T${index + 1}`;
}

/** Convert letter → display T-number: "A"→"T1", "B"→"T2" */
export function letterToTakeDisplay(letter: string): string {
    return `T${letter.charCodeAt(0) - 64}`;
}

/** Convert 0-based index → lowercase filename take segment: "t1", "t2"
 *  Lowercase t distinguishes transition takes from source-take T's in filenames. */
export function takeFilenameSegment(index: number): string {
    return `t${index + 1}`;
}

/** Convert letter → lowercase filename take segment: "A"→"t1", "B"→"t2" */
export function letterToTakeFilename(letter: string): string {
    return `t${letter.charCodeAt(0) - 64}`;
}

/* ─── Filename ─── */

/**
 * Build a canonical download filename for a transition clip.
 * Uses frozen provenance labels when available — the source-take labels
 * captured at generation time. Falls back to live-derived shot codes.
 *
 * Pattern (with provenance): {project}_SC{scene}_{fromCodeTake}-{toCodeTake}_t{n}_{res}.mp4
 * Pattern (without):         {project}_SC{scene}_{from}-{to}_t{n}_{res}.mp4
 * Examples:
 *   "CubanClown_SC1_1AT2-1BT3_t1_1080p.mp4"  (with provenance)
 *   "CubanClown_SC1_1C-1D_t1_1080p.mp4"       (without)
 *   "CubanClown_T-3_t1_4K.mp4"                 (free-cable)
 */
export function buildTransitionFilename(
    projectName: string,
    fromShotRowId: string | undefined,
    toShotRowId: string | undefined,
    containerSerial: string | undefined,
    takeLetter: string,
    resolution: string,
    shotRows: ShotRow[],
    scenes: Scene[],
    /** Frozen provenance label from generation time (e.g. "1A T2") */
    fromLabelAtGen?: string,
    /** Frozen provenance label from generation time (e.g. "1B T3") */
    toLabelAtGen?: string,
): string {
    const safeName = projectName
        .replace(/[^a-zA-Z0-9\s_-]/g, '')
        .replace(/\s+/g, '_')
        .trim() || 'Project';

    // Helper: convert "1A T2" to "1AT2" for filenames
    const toFileSegment = (s: string) => s.replace(/\s+/g, '');
    // Lowercase t for transition takes
    const take = letterToTakeFilename(takeLetter);

    if (fromShotRowId && toShotRowId) {
        const from = shotRows.find(s => s.id === fromShotRowId);
        const to = shotRows.find(s => s.id === toShotRowId);
        if (from && to) {
            const fromScene = scenes.find(s => s.id === from.sceneId);
            const sortedScenes = [...scenes].sort((a, b) => a.order - b.order);
            const sceneNum = fromScene ? sortedScenes.findIndex(s => s.id === fromScene.id) + 1 : 1;
            
            // Prefer frozen provenance labels over live-derived codes
            const fromSegment = fromLabelAtGen
                ? toFileSegment(fromLabelAtGen)
                : getShotLabel(from, scenes, shotRows);
            const toSegment = toLabelAtGen
                ? toFileSegment(toLabelAtGen)
                : getShotLabel(to, scenes, shotRows);
            
            return `${safeName}_SC${sceneNum}_${fromSegment}-${toSegment}_${take}_${resolution}.mp4`;
        }
    }

    const serial = containerSerial || 'T-0';
    return `${safeName}_${serial}_${take}_${resolution}.mp4`;
}

/**
 * Build a canonical download filename for a shot video clip.
 *
 * Pattern: {project}_{code}_T{n}_{res}.mp4
 * Examples:
 *   "CubanClown_1B_T1_1080p.mp4"
 *   "CubanClown_2A_T3_4K.mp4"
 */
export function buildShotVideoFilename(
    projectName: string,
    shotCode: string,
    takeNumber: number,
    resolution: string,
): string {
    const safeName = projectName
        .replace(/[^a-zA-Z0-9\s_-]/g, '')
        .replace(/\s+/g, '_')
        .trim() || 'Project';

    return `${safeName}_${shotCode}_T${takeNumber}_${resolution}.mp4`;
}

/* ─── Take Letter ─── */

/**
 * Compute the next take letter for a transition identity.
 * Looks at existing clips with the same identity and returns max existing + 1.
 * Robust against gaps (takes are never deleted by Rule 7, but we don't assume it).
 */
export function getNextTakeLetter(
    existingClips: Array<{ fromShotRowId?: string; toShotRowId?: string; containerSerial?: string; takeLetter?: string }>,
    fromShotRowId: string | undefined,
    toShotRowId: string | undefined,
    containerSerial: string | undefined,
): string {
    const sameIdentity = existingClips.filter(c => {
        if (fromShotRowId && toShotRowId) {
            return c.fromShotRowId === fromShotRowId && c.toShotRowId === toShotRowId;
        }
        if (containerSerial) {
            return c.containerSerial === containerSerial;
        }
        return false;
    });
    if (sameIdentity.length === 0) return 'A';
    // Max existing letter + 1 (robust against gaps)
    const maxCode = Math.max(...sameIdentity.map(c => (c.takeLetter || 'A').charCodeAt(0)));
    return String.fromCharCode(maxCode + 1);
}

