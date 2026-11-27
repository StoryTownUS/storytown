/* ═══════════════════════════════════════════════════════════════
   runGradeCard — TOOLS-B7 (2026-11-07). Make it for the Grade card.
   Same shape as finishing-card-run.ts (no React; deps injected → headless tests).
     • Exact engine (default) → gradeClip (src/lib/compose-grade, ffmpeg.wasm) with the
       card's `grade` data → putMediaToBin → MediaKey → preview + a new version.
     • AI engine → runFinishingCard(GRADE_CARD, …) — the ONE finishing path
       (runFinishingTool → route()), with the card's `settings` (Prompt / Strength).
   Every refusal is a loud error ON the card (and returned for the toast).
   ═══════════════════════════════════════════════════════════════ */
import { gradeClip, type GradeClipInput, type GradeClipResult } from '@/lib/compose-grade/grade-clip';
import { gradeSettingsFrom, isNeutralGrade } from '@/lib/compose-grade/grade-graph';
import { GRADE_CARD, isExactGradeEngine } from '../grade-card';
import {
    addVersion, findFinishingInputKey, runFinishingCard,
    isCardRunning, markCardRunning, clearCardRunning,
    type FinishingCardRunDeps, type FinishingEngine, type RunFinishingCardResult,
} from './finishing-card-run';

/** Card data `grade` — the Exact engine's settings (+ the LUT's MediaKey). */
export type GradeCardExact = Record<string, unknown> & { lutKey?: string };

export interface GradeCardRunDeps extends FinishingCardRunDeps {
    /** Injected for tests; default = the real ffmpeg.wasm engine. */
    gradeClip?(input: GradeClipInput): Promise<GradeClipResult>;
}

export async function runGradeCard(cardId: string, deps: GradeCardRunDeps): Promise<RunFinishingCardResult> {
    // TOOLS-H11: the AI engine branch delegates to `runFinishingCard`, which does its OWN
    // registry check/mark/clear — so this check-and-bail covers the Exact branch (and a racing
    // click against an AI run already marked by `runFinishingCard`); never mark here before the
    // delegate call, or `runFinishingCard` would see its own card as already running.
    if (isCardRunning(cardId)) {
        return { ok: false, error: 'Grade: already being made — wait for it (no second charge).' };
    }
    const nodes = deps.getNodes();
    const card = nodes.find(n => n.id === cardId);
    if (!card) return { ok: false, error: `Grade: the card "${cardId}" isn't on the canvas any more.` };
    const fail = (error: string): RunFinishingCardResult => {
        deps.updateCardData(cardId, { error });
        return { ok: false, error };
    };

    const engine = card.data?.engine as FinishingEngine | undefined;
    if (!isExactGradeEngine(engine)) return runFinishingCard(GRADE_CARD, cardId, deps);

    const clip = findFinishingInputKey(nodes, deps.getEdges(), cardId, deps.clipKeyOfNode);
    if (!clip) return fail('Grade: connect a clip first.');

    const raw = (card.data?.grade as GradeCardExact | undefined) ?? {};
    const settings = gradeSettingsFrom(raw);
    const lut = typeof raw.lutKey === 'string' && raw.lutKey ? raw.lutKey : undefined;
    if (isNeutralGrade(settings, !!lut)) return fail('Grade: nothing to change yet — move a Colour setting or pick a LUT.');

    markCardRunning(cardId);
    try {
        const run = deps.gradeClip ?? gradeClip;
        const res = await run({ clip, ...settings, ...(lut ? { lut } : {}), label: 'Grade' });
        deps.updateCardData(cardId, { resultMediaKey: res.mediaKey, versions: addVersion(card, res.mediaKey), error: undefined });
        return { ok: true, mediaKey: res.mediaKey };
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return fail(msg.startsWith('Grade:') ? msg : `Grade: ${msg}`);
    } finally {
        clearCardRunning(cardId);
    }
}
