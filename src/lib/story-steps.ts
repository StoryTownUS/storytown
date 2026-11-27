/* ═══════════════════════════════════════════════════════════════
   story-steps — the Story tab's own write actions, ONE copy.
   ───────────────────────────────────────────────────────────────
   Logline → Summary → Beats → Treatment → Scenes. Each function here is
   what a Story-tab control runs; the AD's story tools (assistant-director/
   ad-story-tools.ts) call the SAME function. One action, two doors.

   • writeStoryLogline / writeStoryNarrative / writeStoryWorld — the LOGLINE,
     NARRATIVE SUMMARY and STORY WORLD fields (use-story-identity calls them).
     Logline + summary live on the selected story (concept.script /
     concept.storySummary); story world on the project.
   • insertSceneIntoScript — appends a scene (heading + action) to the END of
     the screenplay (never overwrites a line), then makes the project's scenes
     from the script the same way the importer does. Reads the lines back and
     throws if they did not land (loud).
   • convertTreatmentSectionToScene / convertBeatToSceneInScript — the
     "Convert to Scene" buttons (treatment row, beat row) and the AD's
     treatmentToScene / beatToScene. Both go through insertSceneIntoScript.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { useStoryStore } from '@/stores/story-store';
import { ensureStoryConcept } from '@/lib/ensure-story-concept';
import { nextLineId, type ScreenplayLine } from '@/lib/screenplay-model';

/** The heading a converted beat / treatment section starts with (the director names the place later). */
export const CONVERTED_SCENE_HEADING = 'INT. [LOCATION] - DAY';

/** True if a string looks like raw screenplay content rather than a logline (old projects stored it there). */
export function isScreenplayContent(text: string): boolean {
    if (!text) return false;
    const t = text.trim();
    return /^(FADE IN|FADE OUT|INT\.|EXT\.|INT\/EXT\.|CLOSE ON|CUT TO:)/i.test(t) || t.split('\n').length > 4;
}

/* ─── Logline / Summary / Story world ─── */

/** The logline the Story tab's LOGLINE field shows ('' when none). */
export function readStoryLogline(): string {
    const raw = useProjectStore.getState().selectedConcept()?.script ?? '';
    return isScreenplayContent(raw) ? '' : raw;
}
export function readStoryNarrative(): string {
    return useProjectStore.getState().selectedConcept()?.storySummary ?? '';
}
export function readStoryWorld(): string {
    return useProjectStore.getState().project?.storyWorld ?? '';
}

/** The story the logline/summary hang on. Throws when there is no project or several stories and none chosen. */
function storyConceptId(): number {
    if (!useProjectStore.getState().project) throw new Error('No project is open.');
    const c = ensureStoryConcept();
    if (!c) throw new Error('This project has several stories and none is chosen — pick one first.');
    return c.id;
}

/** LOGLINE field. Throws (loud) when there is nowhere to put it. */
export function writeStoryLogline(text: string): void {
    useProjectStore.getState().updateConcept(storyConceptId(), { script: text });
}
/** NARRATIVE SUMMARY field. */
export function writeStoryNarrative(text: string): void {
    useProjectStore.getState().updateConcept(storyConceptId(), { storySummary: text });
}
/** STORY WORLD field. */
export function writeStoryWorld(text: string): void {
    if (!useProjectStore.getState().project) throw new Error('No project is open.');
    useProjectStore.getState().updateProjectMeta({ storyWorld: text });
}

/* ─── Scenes into the script ─── */

/** Scene text ("HEADING\n\nparagraph\n\nparagraph") → screenplay lines. The heading gets `headingId`. */
export function sceneTextToLines(sceneText: string, headingId: string = nextLineId()): ScreenplayLine[] {
    const [head, ...rest] = sceneText.split(/\n\s*\n/);
    const lines: ScreenplayLine[] = [{ id: headingId, type: 'scene-heading', text: head.trim() }];
    for (const para of rest) {
        const t = para.replace(/\s*\n\s*/g, ' ').trim();
        if (t) lines.push({ id: nextLineId(), type: 'action', text: t });
    }
    return lines;
}

export interface InsertedScene { headingLineId: string; heading: string; sceneId: string | null }

/**
 * Append a scene to the END of the screenplay (an empty page's one blank line is filled, never a written line),
 * then make the project's scenes from the script (materializeScenesFromScreenplay, as the importer does).
 * Throws when the screenplay is not open or the lines did not land.
 */
export async function insertSceneIntoScript(sceneText: string, headingId: string = nextLineId()): Promise<InsertedScene> {
    const { useScreenplayStore } = await import('@/stores/screenplay-store');
    const sp = useScreenplayStore.getState();
    const pid = useProjectStore.getState().project?.id;
    if (!pid) throw new Error('No project is open.');
    if (!sp.document) sp.loadForProject(pid);
    const doc = useScreenplayStore.getState().document;
    if (!doc) throw new Error('The screenplay is not open, so the scene has nowhere to go.');

    const add = sceneTextToLines(sceneText, headingId);
    const blankPage = doc.lines.every((l) => !l.text.trim());
    const next = blankPage ? add : [...doc.lines, ...add];
    useScreenplayStore.getState().updateLines(next, 'editor');

    const landed = useScreenplayStore.getState().document?.lines ?? [];
    if (!landed.some((l) => l.id === headingId)) throw new Error('the scene did not reach the script');

    const { materializeScenesFromScreenplay } = await import('@/lib/materialize-scenes');
    materializeScenesFromScreenplay(landed);
    const heading = add[0].text;
    const sceneId = useProjectStore.getState().project?.scenes.find((s) => s.heading === heading)?.id ?? null;
    return { headingLineId: headingId, heading, sceneId };
}

/* H-RUN-16 (live 2026-11-10): a converted scene was headed "INT. [LOCATION] - DAY" while the beat named a place the
   project already knows. ONE decider for both "Convert to Scene" doors (button + AD): the place the director named,
   else a KNOWN place the words name (an existing scene heading's place first — its exact heading is reused — then a
   Story Bible location), else null (the AD asks; the button keeps the placeholder for the writer to fill). */
export function knownPlaces(): string[] {
    const p = useProjectStore.getState().project;
    const fromScenes = (p?.scenes ?? []).map((s) => placeOfHeading(s.heading)).filter(Boolean);
    const fromBible = (p?.bibleEntities ?? []).filter((e) => e.type === 'location').map((e) => e.name.trim()).filter(Boolean);
    return [...new Set([...fromScenes, ...fromBible].map((x) => x.toUpperCase()))];
}
/** "INT. ROSIE'S DINER - NIGHT" → "ROSIE'S DINER". */
export function placeOfHeading(heading: string): string {
    return heading.replace(/^\s*(INT\.?\/EXT\.?|EXT\.?\/INT\.?|INT\.?|EXT\.?|I\/E\.?)\s*/i, '').replace(/\s*[-–—.]\s*(DAY|NIGHT|MORNING|EVENING|DUSK|DAWN|LATER|CONTINUOUS|SAME)\b.*$/i, '').trim();
}
export function sceneHeadingFor(words: string, place?: string): string | null {
    const night = /\bnight\b/i.test(words) ? 'NIGHT' : 'DAY';
    const said = (place ?? '').trim();
    if (said) return /^(INT|EXT|I\/E)\b/i.test(said) ? said.toUpperCase() : `INT. ${said.toUpperCase()} - ${night}`;
    const text = words.toUpperCase();
    const p = useProjectStore.getState().project;
    const scene = (p?.scenes ?? []).find((s) => { const pl = placeOfHeading(s.heading).toUpperCase(); return pl.length > 2 && text.includes(pl); });
    if (scene) return scene.heading.trim().toUpperCase();
    const known = knownPlaces().find((pl) => pl.length > 2 && text.includes(pl));
    return known ? `INT. ${known} - ${night}` : null;
}

/** The treatment row's "Convert to Scene" (and the AD's treatmentToScene). `place` = the place the director named. */
export async function convertTreatmentSectionToScene(sectionId: string, place?: string): Promise<InsertedScene> {
    const words = useStoryStore.getState().document?.treatment.find((s) => s.id === sectionId)?.text ?? '';
    const sceneText = useStoryStore.getState().convertTreatmentToScene(sectionId, sceneHeadingFor(words, place) ?? CONVERTED_SCENE_HEADING);
    if (!sceneText) throw new Error('That treatment section is not in the story.');
    return insertSceneIntoScript(sceneText);
}

/** The beat row's "Convert to Scene" (and the AD's beatToScene). The beat's words become the scene's action. */
export async function convertBeatToSceneInScript(beatId: string, place?: string): Promise<InsertedScene> {
    const headingId = nextLineId();
    const words = useStoryStore.getState().document?.beats.find((b) => b.id === beatId)?.text ?? '';
    const sceneText = useStoryStore.getState().convertBeatToScene(beatId, headingId, sceneHeadingFor(words, place) ?? CONVERTED_SCENE_HEADING);
    if (!sceneText) throw new Error('That beat is not in the story.');
    return insertSceneIntoScript(sceneText, headingId);
}
