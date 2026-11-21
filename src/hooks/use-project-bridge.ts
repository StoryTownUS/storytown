/* ═══════════════════════════════════════════════════════════════
   Story Town — Project Store Bridge Hook (v4 — Composition)
   
   Thin composition layer that delegates to focused hooks:
     - useSceneSync:    wizard-store scenes ↔ project-store
     - useShotSync:     wizard-store shots ↔ project-store + dual-write
     - useApprovedShots: vpbShotStates → approved/playable shot lists
   
   This hook is the single API surface that ReviewPage consumes.
   Once all legacy consumers are migrated, this hook can be deleted.
   ═══════════════════════════════════════════════════════════════ */

import { useMemo } from 'react';
import type { Shot, GeneratedConcept } from '@/lib/types';
import type { ShotImageState } from '@/lib/imageTypes';
import { useSceneSync } from './use-scene-sync';
import { useShotSync } from './use-shot-sync';
import { useApprovedShots, type ApprovedShotEntry } from './use-approved-shots';

/** Pure: point each state's shotIndex at the shot with the same id (shotRowId === shot.shotId).
 *  States with no id, or whose shot isn't in the list, keep their index. Returns the SAME array when nothing moves
 *  (keeps downstream effects quiet). */
export function reindexShotStates(states: ShotImageState[], shots: Shot[]): ShotImageState[] {
    if (states.length === 0 || shots.length === 0) return states;
    const indexById = new Map<string, number>();
    shots.forEach((s, i) => { if (s.shotId) indexById.set(s.shotId, i); });
    let moved = false;
    const next = states.map((st) => {
        const idx = st.shotRowId ? indexById.get(st.shotRowId) : undefined;
        if (idx === undefined || idx === st.shotIndex) return st;
        moved = true;
        return { ...st, shotIndex: idx };
    });
    return moved ? next.sort((a, b) => a.shotIndex - b.shotIndex) : states;
}

/* ─── Types ─── */

interface UseProjectBridgeOptions {
    concept: GeneratedConcept | null;
    vpbShotStates: ShotImageState[];
}

interface UseProjectBridgeResult {
    /** Approved shots for Muybridge */
    approvedShots: ApprovedShotEntry[];
    /** Playable shots (any shot with an image) */
    playableShots: ApprovedShotEntry[];
    /** Whether all shots have approved images */
    allApproved: boolean;
    /** Whether all shots have any image */
    allHaveImages: boolean;
    /** Write callback: writes to project-store only (wizard-store write removed in Phase 1) */
    handleShotListChange: (updatedShots: Shot[]) => void;
    /** Shot[] derived from project-store ShotRows — for feeding VPB/Muybridge */
    projectDerivedShots: Shot[];
    /** Sync a scene edit to both project-store and wizard-store */
    syncSceneToWizard: ReturnType<typeof useSceneSync>['syncSceneToWizard'];
}

/* ─── Hook ─── */

export function useProjectBridge({
    concept,
    vpbShotStates,
}: UseProjectBridgeOptions): UseProjectBridgeResult {

    // ── Scene sync ──
    const { syncSceneToWizard } = useSceneSync({ concept });

    // ── Shot sync + dual-write ──
    const { handleShotListChange, projectDerivedShots } = useShotSync({
        concept,
    });

    // ── Approved shots derivation ──
    // CRITICAL: use projectDerivedShots (from project-store, respects reorder)
    // instead of concept.shots (legacy wizard-store, never reordered).
    // Identity by id: re-point each state's shotIndex at its shot in projectDerivedShots via shotRowId.
    // (Muybridge's states come from useShotPictureStates in shotRows order, not scene/shot order.)
    const indexedShotStates = useMemo(
        () => reindexShotStates(vpbShotStates, projectDerivedShots),
        [vpbShotStates, projectDerivedShots],
    );
    const { approvedShots, playableShots, allApproved, allHaveImages } = useApprovedShots({
        vpbShotStates: indexedShotStates,
        shots: projectDerivedShots,
    });

    return {
        approvedShots,
        playableShots,
        allApproved,
        allHaveImages,
        handleShotListChange,
        projectDerivedShots,
        syncSceneToWizard,
    };
}

// Re-export types for consumers
export type { ApprovedShotEntry } from './use-approved-shots';
