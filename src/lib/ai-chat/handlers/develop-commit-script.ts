/* ═══════════════════════════════════════════════════════════════
   Writer's Room → screenplay lines (the tie made AT CREATION).
   PURE: no store, no React, no clock, no AI. Line ids come from `newId` (the store's nextLineId by default).

   Before: the Writer's Room commit made shots tied to NO script line; a screenplay read later made a second
   set and Coverage had to fold them together afterwards. Now every Writer's Room shot is tied the moment it is
   made:
     • no screenplay yet  → the Writer's Room scenes BECOME the screenplay (a heading line per scene, an action
                            line per shot) and each shot is tied to the line written from it (exact words);
     • a screenplay exists → each scene finds its script scene (same heading, else same place) and each shot
                            its line by its words (lib/script-line-match.ts). Not sure → left untied, counted.
   ═══════════════════════════════════════════════════════════════ */

import { nextLineId, type ScreenplayLine } from '@/lib/screenplay-model';
import { headingKey } from '@/lib/script-scene-order';
import { matchShotsToLines } from '@/lib/script-line-match';

export interface WrSceneIn {
    heading: string;
    description?: string;
    shots?: { action: string }[];
}

/** The words of the script a shot is a picture of: one line, the words quoted. */
export interface ShotTie {
    lineId: string;
    /** The exact words of that line when the tie was made. */
    quote: string;
}

export interface ScriptPlan {
    /** Lines to write as the screenplay (no screenplay yet) — null when the existing one is used. */
    newLines: ScreenplayLine[] | null;
    /**
     * Per Writer's Room scene, per shot it makes (its shots; or ONE shot from its description when it has
     * none), the tie — or null (not sure / no words). Index = the shot's place in the extraction, which is
     * the creation order of the commit loop (ids are not known before the rows exist).
     */
    ties: (ShotTie | null)[][];
}

/** The texts of the shots a Writer's Room scene makes, in order (the commit loop makes exactly these). */
export function shotTextsOf(scene: WrSceneIn): string[] {
    return scene.shots?.length ? scene.shots.map((s) => s.action ?? '') : [scene.description ?? ''];
}

const hasWords = (lines: readonly ScreenplayLine[] | null | undefined) => !!lines?.some((l) => (l.text ?? '').trim());

/** Script scenes: each heading line + the lines under it (lines before the first heading belong to none). */
function scriptScenes(lines: readonly ScreenplayLine[]): { heading: string; lines: ScreenplayLine[] }[] {
    const out: { heading: string; lines: ScreenplayLine[] }[] = [];
    for (const l of lines) {
        if (l.type === 'scene-heading' && (l.text ?? '').trim()) out.push({ heading: l.text, lines: [] });
        else out[out.length - 1]?.lines.push(l);
    }
    return out;
}

/** The Writer's Room scenes written as a screenplay: heading, then one action line per shot. */
function writeScript(scenes: readonly WrSceneIn[], newId: () => string): ScriptPlan {
    const newLines: ScreenplayLine[] = [];
    const ties = scenes.map((sc) => {
        newLines.push({ id: newId(), type: 'scene-heading', text: (sc.heading ?? '').trim() });
        return shotTextsOf(sc).map((t): ShotTie | null => {
            const text = (t ?? '').trim();
            if (!text) return null;
            const line: ScreenplayLine = { id: newId(), type: 'action', text };
            newLines.push(line);
            return { lineId: line.id, quote: text };
        });
    });
    return { newLines, ties };
}

/** An existing screenplay: same scene by heading (first unused), else the unused one in the same place. */
function tieToScript(scenes: readonly WrSceneIn[], lines: readonly ScreenplayLine[]): ScriptPlan {
    const script = scriptScenes(lines);
    const used = new Set<number>();
    const pick = scenes.map((sc) => {
        const k = script.findIndex((s, i) => !used.has(i) && headingKey(s.heading) === headingKey(sc.heading));
        if (k >= 0) used.add(k);
        return k;
    });
    scenes.forEach((_, i) => {
        if (pick[i] < 0 && i < script.length && !used.has(i)) { pick[i] = i; used.add(i); }
    });
    const ties = scenes.map((sc, i) => {
        const texts = shotTextsOf(sc);
        if (pick[i] < 0) return texts.map(() => null);
        const body = script[pick[i]].lines;
        const byId = new Map(body.map((l) => [l.id, l]));
        return matchShotsToLines(texts, body).map((m): ShotTie | null => {
            const line = m.lineIds[0] ? byId.get(m.lineIds[0]) : undefined;
            return line ? { lineId: line.id, quote: line.text } : null;
        });
    });
    return { newLines: null, ties };
}

/** The plan for a Writer's Room commit: write the screenplay (none yet) or tie to the one there. */
export function planScriptTies(
    scenes: readonly WrSceneIn[],
    existingLines: readonly ScreenplayLine[] | null | undefined,
    newId: () => string = nextLineId,
): ScriptPlan {
    return hasWords(existingLines) ? tieToScript(scenes, existingLines!) : writeScript(scenes, newId);
}

/** The shot fields a tie writes: the line it sits on + its exact words (so the script read never re-makes it). */
export function tieFields(tie: ShotTie): { sourceLineIds: string[]; sourceSentenceIndex: number; scriptSpans: { lineId: string; start: number; end: number; quote: string }[] } {
    return {
        sourceLineIds: [tie.lineId],
        sourceSentenceIndex: 0,
        scriptSpans: [{ lineId: tie.lineId, start: 0, end: tie.quote.length, quote: tie.quote }],
    };
}
