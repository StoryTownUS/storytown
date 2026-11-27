/* ═══════════════════════════════════════════════════════════════
   useShotSync — Syncs legacy shots ↔ project-store ShotRows
   
   Handles:
   1. Initial sync: legacy Shot[] → project-store ShotRows
   2. [DELETED] Was: reactive vpbShotStates → project-store (caused infinite loop)
   3. Write-to-project-store: onShotListChange → project-store only
   4. Derived Shot[]: project-store ShotRows → Shot[] for legacy UI
   
   Phase 1 (SSoT migration): wizard-store write removed from
   handleShotListChange. Project-store is the sole write target.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useMemo, useRef, useCallback } from 'react';
import type { Shot, GeneratedConcept } from '@/lib/types';
import type { Framing } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';
import { shotRowToLegacyShot } from '@/lib/schema-adapters';

interface UseShotSyncOptions {
    concept: GeneratedConcept | null;
}

interface UseShotSyncResult {
    /** Write callback: writes to project-store only (wizard-store write removed in Phase 1) */
    handleShotListChange: (updatedShots: Shot[]) => void;
    /** Shot[] derived from project-store ShotRows — for feeding VPB/Muybridge */
    projectDerivedShots: Shot[];
}

export function useShotSync({
    concept,
}: UseShotSyncOptions): UseShotSyncResult {
    // Rule 1: Never subscribe to s.project — subscribe to the slices you need.
    // The broad subscription caused all consumers to re-render on every _mutate.
    const projectShotRows = useProjectStore((s) => s.project?.shotRows);
    const projectScenes = useProjectStore((s) => s.project?.scenes);
    const updateShotRow = useProjectStore((s) => s.updateShotRow);
    const addShotRow = useProjectStore((s) => s.addShotRow);

    const shots = concept?.shots ?? [];
    const syncedShotIds = useRef<Set<string>>(new Set());

    // ── 1. Sync legacy shots → project-store ShotRows ──
    // This effect handles the CONVERSATIONAL path: wizard generates shots first,
    // then this effect syncs them to project-store.
    // For STRUCTURED-INGEST, develop-commit.ts writes shots directly to project-store
    // with correct sceneId + framing. Running this sync would create duplicates
    // under scenes[0] with MCU fallback framing. (Finding #9)
    useEffect(() => {
        if (!projectShotRows || !projectScenes || shots.length === 0) return;

        // Guard: if project-store already has shots, skip initial sync.
        // develop-commit.ts writes shots directly with correct scene assignment.
        // useShotSync would create duplicates under scenes[0] with wrong sceneId.
        if (projectShotRows.length > 0) return;

        const sceneId = projectScenes[0]?.id ?? '';
        if (!sceneId) return;

        for (let i = 0; i < shots.length; i++) {
            const shot = shots[i];
            const shotId = shot.shotId || `legacy-${i}`;
            if (syncedShotIds.current.has(shotId)) continue;

            const existing = projectShotRows.find((sr) => sr.id === shotId);
            if (!existing) {
                addShotRow(sceneId, shot.action || shot.scriptText || shot.beatLabel || '', {
                    id: shotId,
                    shotFraming: inferFramingFromLegacy(shot),
                    prompt: shot.visualPrompt || '',
                    source: 'auto',
                    status: 'draft',
                    durationSeconds: shot.durationSeconds || 3,
                    beatLabel: shot.beatLabel,
                    beatType: shot.beatType,
                    scriptText: shot.scriptText,
                    voiceover: shot.voiceover,
                    subjectDescription: shot.subjectDescription,
                    setting: shot.setting,
                    emotion: shot.emotion,
                    grammarLock: shot.grammarLock as any,
                    sequence: shot.sequence as unknown[],
                    sequenceDirection: shot.sequenceDirection,
                    cinematography: shot.cinematography,
                    zoneId: shot.zoneId,
                    overrideZoneId: shot.overrideZoneId,
                    lockZone: shot.lockZone,
                    compositionMode: shot.compositionMode,
                    performanceRequired: shot.performanceRequired,
                });
            }
            syncedShotIds.current.add(shotId);
        }
    }, [projectShotRows, projectScenes, shots, addShotRow]);

    // ── 2. [DELETED] Reactive vpbShotStates → project-store sync ──
    // This effect was removed because it created a bidirectional sync loop:
    //   vpbShotStates → updateShotRow → project changes → projectDerivedShots
    //   → init effect → shotStates change → onStateSync → vpbShotStates → ∞
    //
    // Principle: project-store is THE BOX. Writes go to the box at the moment
    // of the action (event-driven), not reactively mirrored from a parallel state.
    // Framing, angle, orbit, status are persistent ShotRow fields — they are now
    // written directly in the VPB onChange handlers (updateShotFraming, etc.)
    // in use-vpb-generation.ts.

    // ── 3. Write-to-project-store callback ──
    // Phase 1 (SSoT): wizard-store write removed. Project-store is sole target.
    const handleShotListChange = useCallback((
        updatedShots: Shot[],
    ) => {
        // Read project at call-time — no reactive subscription needed for callbacks
        const project = useProjectStore.getState().project;
        if (!concept || !project) return;

        for (let i = 0; i < updatedShots.length; i++) {
            const shot = updatedShots[i];
            const shotId = shot.shotId || `legacy-${i}`;
            const existing = project.shotRows.find((sr) => sr.id === shotId);

            if (existing) {
                updateShotRow(shotId, {
                    action: shot.action || shot.scriptText || '',
                    prompt: shot.visualPrompt || '',
                    shotFraming: inferFramingFromLegacy(shot),
                    durationSeconds: shot.durationSeconds || 3,
                    // Rule 7: order is sacred — do NOT write from array index
                    beatLabel: shot.beatLabel,
                    beatType: shot.beatType,
                    scriptText: shot.scriptText,
                    voiceover: shot.voiceover,
                    subjectDescription: shot.subjectDescription,
                    setting: shot.setting,
                    emotion: shot.emotion,
                    grammarLock: shot.grammarLock as any,
                    sequence: shot.sequence as unknown[],
                    sequenceDirection: shot.sequenceDirection,
                    cinematography: shot.cinematography,
                    zoneId: shot.zoneId,
                    overrideZoneId: shot.overrideZoneId,
                    lockZone: shot.lockZone,
                    compositionMode: shot.compositionMode,
                    performanceRequired: shot.performanceRequired,
                });
            }
        }
    }, [concept, updateShotRow]);

    // ── 4. Derive Shot[] from project-store ShotRows ──
    // MUST sort by (scene order, shot order) so reorderShotsInScene visually takes effect.
    // Without this sort, the array stays in insertion order and reorders snap back.
    //
    // STABILITY: We track a fingerprint (sorted IDs + orders) to detect when the
    // derived array hasn't actually changed. If the fingerprint matches, we return
    // the previous reference — this prevents downstream effects (init, sync, hydration)
    // from re-firing and creating an infinite update loop.
    const prevDerivedRef = useRef<{ fingerprint: string; shots: Shot[] }>({ fingerprint: '', shots: [] });

    const projectDerivedShots = useMemo((): Shot[] => {
        if (!projectShotRows || projectShotRows.length === 0) return [];
        const sceneOrderMap = new Map<string, number>();
        for (const s of (projectScenes ?? [])) sceneOrderMap.set(s.id, s.order);
        // Job 3: shots of a LOOSE scene (Muybridge Coverage & Blocking) stay off the Storyboard / Muybridge shot feed.
        const loose = new Set((projectScenes ?? []).filter((s) => s.loose).map((s) => s.id));
        const sorted = projectShotRows.filter((r) => !loose.has(r.sceneId))
            .sort((a, b) => {
                const sceneA = sceneOrderMap.get(a.sceneId) ?? 9999;
                const sceneB = sceneOrderMap.get(b.sceneId) ?? 9999;
                if (sceneA !== sceneB) return sceneA - sceneB;
                return a.order - b.order;
            });

        // Build a fingerprint from the sorted IDs + orders + key content fields
        // If only non-order fields changed (framing, status, imageUrl), we can
        // return the previous array to avoid triggering shotList-dependent effects.
        // v1.18: the description is hashed, not just measured — "Send to 1B" from the AD can write a
        // new description of the SAME length, and the card must still update.
        const fingerprint = sorted.map(r => `${r.id}:${r.order}:${r.action?.length ?? 0}:${textHash(r.subjectDescription)}`).join('|');
        if (fingerprint === prevDerivedRef.current.fingerprint) {
            return prevDerivedRef.current.shots;
        }

        console.log(`[Q2-DERIVE] projectDerivedShots recalculated: ${sorted.length} shots`);
        const result = sorted.map((row) => shotRowToLegacyShot(row));
        prevDerivedRef.current = { fingerprint, shots: result };
        return result;
    }, [projectShotRows, projectScenes]);

    return { handleShotListChange, projectDerivedShots };
}

/* ─── Helpers ─── */

/** Tiny, fast string hash (FNV-1a) — for change detection only. */
function textHash(s?: string): string {
    if (!s) return '0';
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
}

/** Infer Framing from legacy Shot's grammarLock */
function inferFramingFromLegacy(shot: Shot): Framing {
    const framing = shot.grammarLock?.framing?.toLowerCase() || '';
    if (framing.includes('wide')) return 'WS';
    if (framing.includes('extreme') && framing.includes('close')) return 'ECU';
    if (framing.includes('close')) return 'CU';
    if (framing.includes('medium') && framing.includes('close')) return 'MCU';
    if (framing.includes('medium')) return 'MS';
    return 'MCU';
}
