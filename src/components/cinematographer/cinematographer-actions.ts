/* ═══════════════════════════════════════════════════════════════
   cinematographer-actions — THE Cinematographer actions (coverage-page, owner GO 2026-11-25).
   ONE ACTION, TWO DOORS: the 🎬 panel (CinematographerPanel: its proposal + "Use ticked") AND the AD
   tools `askCinematographer` / `useCinematographerPicks` (ad-coverage-doors.ts) call these.
   Moved out of the panel VERBATIM (same inputs, same writes) — never an AD copy.
   Free: no AI call (lib/cinematographer.ts `proposeCoverage` is rule-based). The "✦ Ask the DP (AI)" button stays disabled.
   ═══════════════════════════════════════════════════════════════ */
import { useProjectStore } from '@/stores/project-store';
import { watchAgreement } from '@/lib/shot-agreement-news';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import type { BibleEntity, ShotRow } from '@/lib/schema';
import { proposeCoverage, type CinePlan, type CineShotIn } from '@/lib/cinematographer';

/** The camera fields "Use ticked" writes (and the panel's toast Undo puts back). */
export type CineBefore = Pick<ShotRow, 'id' | 'shotFraming' | 'cameraAngle' | 'focalLength' | 'cameraSetBy'>;

/** One scene's shots in order + the proposal (the panel's useMemo calls this with its hook values). */
export function cinematographerPlanOf(rows: readonly ShotRow[] | undefined, bible: readonly BibleEntity[] | undefined, sceneId: string, style?: string): { shots: ShotRow[]; plan: CinePlan } {
    const shots = (rows ?? []).filter((r) => r.sceneId === sceneId).sort((a, b) => a.order - b.order);
    const names = (bible ?? []).filter((e) => e.type === 'character' && !e.isGroup && e.name?.trim()).map((e) => e.name.trim().toLowerCase());
    const ins: CineShotIn[] = shots.map((r) => {
        const t = `${r.action ?? ''}`.toLowerCase();
        const count = new Set([...(r.characterIds ?? []), ...names.filter((n) => t.includes(`@${n}`) || new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t))]).size;
        return { id: r.id, text: r.action ?? '', shotFraming: r.shotFraming, cameraAngle: r.cameraAngle, focalLength: r.focalLength, beatType: r.beatType, characterCount: count, userSet: r.cameraSetBy === 'user' };
    });
    return { shots, plan: proposeCoverage(ins, style) };
}

/** The proposal for a scene NOW (the open project + the directing style the panel uses). Changes nothing. */
export function cinematographerPlan(sceneId: string): { shots: ShotRow[]; plan: CinePlan } {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    if (!p.scenes.some((s) => s.id === sceneId)) throw new Error('That scene is not in this project.');
    return cinematographerPlanOf(p.shotRows, p.bibleEntities, sceneId, usePipelineUIStore.getState().preferredDirectingStyle);
}

/** "Use ticked": write the proposal's Size · Angle · Lens on the picked shots (cameraSetBy 'cinematographer').
 *  Returns each picked shot's values BEFORE (for the panel's Undo). Throws in plain words; writes nothing on a bad pick. */
export function applyCinematographerPicks(sceneId: string, shotIds: readonly string[]): CineBefore[] {
    const { shots, plan } = cinematographerPlan(sceneId);
    const ticked = new Set(shotIds);
    if (!ticked.size) throw new Error('Tick at least one shot.');
    const stray = [...ticked].filter((id) => !shots.some((r) => r.id === id));
    if (stray.length) throw new Error(`${stray.length === 1 ? 'One picked shot is' : `${stray.length} picked shots are`} not in this scene.`);
    const before: CineBefore[] = shots.filter((r) => ticked.has(r.id)).map((r) => ({ id: r.id, shotFraming: r.shotFraming, cameraAngle: r.cameraAngle, focalLength: r.focalLength, cameraSetBy: r.cameraSetBy }));
    const store = useProjectStore.getState();
    watchAgreement(() => plan.shots.forEach((p) => {   // a size / lens set: what it breaks is said
        if (!ticked.has(p.id)) return;
        store.updateShotRow(p.id, { shotFraming: p.shotFraming, cameraAngle: p.cameraAngle, focalLength: p.focalLength, cameraSetBy: 'cinematographer' });
    }));
    return before;
}
