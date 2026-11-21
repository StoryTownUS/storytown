/* ═══════════════════════════════════════════════════════════════
   Global Character Rename — ShotRow Architecture
   
   One change → propagates everywhere.
   
   Surfaces that contain character names:
     1. project-store: concepts[].scenes[].beats[].subject
     2. project-store: concepts[].scenes[].dialogue[].character
     3. project-store: concepts[].scenes[].characters[]
     4. project-store: concepts[].beatSheet[].driver
     5. project-store: concepts[].script / concepts[].screenplay
     6. project-store: concepts[].storySummary
     7. project-store: bibleEntities[] (name field)
     8. project-store: scenes[].heading (if character appears)
     9. bible-store: productionBibles.characters (legacy)
   ═══════════════════════════════════════════════════════════════ */


import { useToastStore } from '@/stores/toast-store';
import { useProjectStore } from '@/stores/project-store';
import { useBibleStore } from '@/stores/bible-store';
import type { GeneratedConcept, StoryScene, NormalizedBeatSheetEntry } from '@/lib/types';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { makeRecord, sameLines } from '@/lib/screenplay-record';

/**
 * Case-insensitive global replace of a character name across a string.
 * Replaces whole-word matches only to avoid partial replacements
 * (e.g. "Marie" shouldn't become "Carlosrie" when renaming "Ma" → "Carlos").
 */
function replaceNameInText(text: string, oldName: string, newName: string): string {
    if (!text || !oldName || !newName) return text;
    // Escape regex special chars in the old name
    const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Word-boundary match, case-insensitive
    const regex = new RegExp(`\\b${escaped}\\b`, 'gi');
    return text.replace(regex, (match) => {
        // Preserve the original casing pattern:
        // If the match was ALL CAPS (screenplay cue), return newName in ALL CAPS
        if (match === match.toUpperCase()) return newName.toUpperCase();
        // If the match was Title Case, return newName in Title Case
        if (match[0] === match[0].toUpperCase()) {
            return newName.charAt(0).toUpperCase() + newName.slice(1);
        }
        // Otherwise return as-is
        return newName;
    });
}

/**
 * Rename a character everywhere — wizard store, project store, bible store.
 * This is the ShotRow-native "one change → propagates everywhere" function.
 */
export function renameCharacterGlobal(oldName: string, newName: string): void {
    if (!oldName.trim() || !newName.trim() || oldName === newName) return;

    const trimOld = oldName.trim();
    const trimNew = newName.trim();

    // ── 1. Concept data — project-store (SSoT) ──
    // Slice 7.3: project-store is the SSoT for concept data
    const projectStore = useProjectStore.getState();
    if (projectStore.project?.concepts?.length) {
        for (const concept of projectStore.project.concepts) {
            const renamed = renameInConcept(concept, trimOld, trimNew);
            if (renamed !== concept) {
                projectStore.updateConcept(concept.id, renamed);
            }
        }
    }
    // Update storyVision in the project-store (canonical)
    const currentVision = projectStore.project?.storyVision || '';
    if (currentVision) {
        const updatedVision = replaceNameInText(
            currentVision,
            trimOld,
            trimNew,
        );
        if (updatedVision !== currentVision) {
            projectStore.updateProjectMeta({ storyVision: updatedVision });
        }
    }

    // ── 2. Project Store: bible entities ──
    if (projectStore.project) {
        const characterEntities = projectStore.project.bibleEntities.filter(
            (e) => e.type === 'character' && e.name.toLowerCase() === trimOld.toLowerCase(),
        );
        for (const entity of characterEntities) {
            projectStore.updateBibleEntity(entity.id, { name: trimNew });
        }
    }

    // ── 3. Bible Store: legacy production bibles ──
    try {
        const bibleStore = useBibleStore.getState();
        const { productionBibles, updateCharacterBible } = bibleStore;
        if (productionBibles?.characters) {
            for (const [key, bible] of Object.entries(productionBibles.characters)) {
                if (key.toLowerCase() === trimOld.toLowerCase() || (bible as any)?.name?.toLowerCase() === trimOld.toLowerCase()) {
                    // Rename the character bible entry
                    updateCharacterBible(trimNew, {
                        ...(bible as any),
                        name: trimNew,
                    });
                    // Remove old key if different
                    if (key.toLowerCase() !== trimNew.toLowerCase()) {
                        updateCharacterBible(key, undefined as any); // remove old
                    }
                }
            }
        }
    } catch {
        // Bible store may not be available — non-fatal
    }

    // Show feedback
    useToastStore.getState().showToast(`Renamed "${trimOld}" → "${trimNew}" everywhere`, 'success');
}

/**
 * Apply character rename to all fields within a single concept.
 */
function renameInConcept(concept: GeneratedConcept, oldName: string, newName: string): GeneratedConcept {
    return {
        ...concept,

        // Script / narrative text
        script: replaceNameInText(concept.script, oldName, newName),
        storySummary: replaceNameInText(concept.storySummary || '', oldName, newName) || concept.storySummary,
        // v1.8: the screenplay is renamed INSIDE its record — line by line, words only.
        // Every line keeps its id and its type (Character stays Character, Dialogue stays
        // Dialogue). The printout is regenerated from the record by the project-store gate.
        ...renameInScreenplayRecord(concept, oldName, newName),

        // Scenes
        scenes: (concept.scenes || []).map((scene) => renameInScene(scene, oldName, newName)),

        // Beat sheet
        beatSheet: (concept.beatSheet || []).map((beat) => renameInBeat(beat, oldName, newName)),

        // Legacy shots (if any remain)
        shots: (concept.shots || []).map((shot) => ({
            ...shot,
            subjectDescription: replaceNameInText(shot.subjectDescription || '', oldName, newName),
            action: replaceNameInText(shot.action || '', oldName, newName),
            scriptText: replaceNameInText(shot.scriptText || '', oldName, newName),
            voiceover: replaceNameInText(shot.voiceover || '', oldName, newName),
            visualPrompt: replaceNameInText(shot.visualPrompt || '', oldName, newName),
        })),
    };
}

/** Rename inside the screenplay record (and cuts) without touching ids or types.
 *  Concepts without a record (pre-v1.8, never opened) keep the old text rename. */
function renameInScreenplayRecord(
    concept: GeneratedConcept, oldName: string, newName: string,
): Partial<GeneratedConcept> {
    const rec = concept.screenplayDoc;
    if (!rec) {
        return concept.screenplay
            ? { screenplay: replaceNameInText(concept.screenplay, oldName, newName) }
            : {};
    }
    const renameLines = (lines: ScreenplayLine[]) =>
        lines.map((l) => ({ ...l, text: replaceNameInText(l.text, oldName, newName) }));
    const lines = renameLines(rec.lines);
    const cuts = rec.cuts?.map((c) => ({ ...c, lines: renameLines(c.lines) }));
    const changed = !sameLines(lines, rec.lines)
        || (rec.cuts ?? []).some((c, i) => !sameLines(c.lines, cuts![i].lines));
    if (!changed) return {};
    const next = makeRecord(lines, rec.source, rec);
    if (cuts) next.cuts = cuts;
    if (rec.needsReview) next.needsReview = true;
    if (rec.characterMarks) next.characterMarks = rec.characterMarks.map((m) => replaceNameInText(m, oldName, newName));
    return { screenplayDoc: next };
}

function renameInScene(scene: StoryScene, oldName: string, newName: string): StoryScene {
    return {
        ...scene,
        // Characters array
        characters: (scene.characters || []).map((c) =>
            c.toLowerCase() === oldName.toLowerCase() ? newName : replaceNameInText(c, oldName, newName),
        ),
        summary: replaceNameInText(scene.summary || '', oldName, newName),
        dramaticPurpose: replaceNameInText(scene.dramaticPurpose || '', oldName, newName),
        // Scene beats
        beats: (scene.beats || []).map((beat) => ({
            ...beat,
            subject: replaceNameInText(beat.subject || '', oldName, newName),
            action: replaceNameInText(beat.action || '', oldName, newName),
            emotion: replaceNameInText(beat.emotion || '', oldName, newName),
        })),
        // Dialogue
        dialogue: (scene.dialogue || []).map((d) => ({
            ...d,
            character: d.character?.toLowerCase() === oldName.toLowerCase()
                ? newName.toUpperCase()
                : replaceNameInText(d.character || '', oldName, newName),
            text: replaceNameInText(d.text || '', oldName, newName),
        })),
    };
}

function renameInBeat(beat: NormalizedBeatSheetEntry, oldName: string, newName: string): NormalizedBeatSheetEntry {
    return {
        ...beat,
        driver: beat.driver?.toLowerCase() === oldName.toLowerCase()
            ? newName
            : replaceNameInText(beat.driver || '', oldName, newName),
        want: replaceNameInText(beat.want || '', oldName, newName),
        action: replaceNameInText(beat.action || '', oldName, newName),
        outcome: replaceNameInText(beat.outcome || '', oldName, newName),
        stakes: replaceNameInText(beat.stakes || '', oldName, newName),
        chainTo: replaceNameInText(beat.chainTo || '', oldName, newName),
        beat: replaceNameInText(beat.beat || '', oldName, newName),
    };
}
