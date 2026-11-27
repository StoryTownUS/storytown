/* ═══════════════════════════════════════════════════════════════
   AD story tools — Logline → Summary → Beats → Treatment → Scenes
   ───────────────────────────────────────────────────────────────
   ONE ACTION, TWO DOORS. Each tool calls the SAME function the Story tab
   control calls (never an AD-only copy):
     setLogline / setSummary / setStoryWorld → lib/story-steps writeStory*
        (the LOGLINE / NARRATIVE SUMMARY / STORY WORLD fields' writers)
     addBeat / editBeat / moveBeat / deleteBeat → story-store addBeat /
        updateBeat / reorderBeats / deleteBeat (the beat rows' actions)
     beatsToTreatment → story-store expandBeatsToTreatment ("Expand to treatment")
     addTreatmentSection / editTreatmentSection → story-store actions
     treatmentToScene / beatToScene → lib/story-steps convert…ToScene
        (the rows' "Convert to Scene"; both insert via insertSceneIntoScript)
   Beats and sections by ID (readProject lists them), never by position.
   ADD never override: replacing a written logline / summary / world asks first
   (destroys()), and the question says what it replaces. Every write is
   change-checked (ad-change-check CONFIRMS) — it reads the story back.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import { useStoryStore } from '@/stores/story-store';
import {
    readStoryLogline, readStoryNarrative, readStoryWorld,
    writeStoryLogline, writeStoryNarrative, writeStoryWorld,
    convertTreatmentSectionToScene, convertBeatToSceneInScript, sceneHeadingFor, knownPlaces,
} from '@/lib/story-steps';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
const short = (t: string, n = 80) => (t.length > n ? `${t.slice(0, n)}…` : t);

/** The open project's story document (beats + treatment), loaded. Null = no project. */
export function storyDoc() {
    const pid = useProjectStore.getState().project?.id;
    if (!pid) return null;
    const st = useStoryStore.getState();
    if (!st.document || st.document.projectId !== pid) st.loadForProject(pid);
    return useStoryStore.getState().document;
}
const NO_STORY = 'No project is open — open or start one first. Nothing was written.';

/* ─── Logline / Summary / Story world ─── */

function fieldTool(o: {
    key: string; field: string; where: string; label: string; what: string;
    read: () => string; write: (t: string) => void;
}): ADTool {
    return {
        key: o.key,
        area: 'story',
        label: o.label,
        description:
            `Write the film's ${o.what} into ${o.where} — the SAME field the director types in. ` +
            'Free, instant. If one is already written, the director is asked first (the card shows what it would take the place of).',
        classification: 'reversible',
        params: [{ id: 'text', type: 'string', required: true, description: `The ${o.what}, in plain words.` }],
        destroys: (args) => {
            const now = o.read().trim(), next = String(args.text ?? '').trim();
            if (!now || now === next) return null;
            return `Your ${o.field} already says "${short(now, 140)}". Put "${short(next, 140)}" there instead? The old one goes.`;
        },
        run: (args) => {
            const text = String(args.text ?? '').trim();
            if (!text) return fail(`Give me the ${o.what} words.`);
            if (!useProjectStore.getState().project) return fail(NO_STORY);
            try { o.write(text); } catch (e) { return fail(`The ${o.field} was not saved: ${why(e)}`); }
            return ok(`${o.field[0].toUpperCase()}${o.field.slice(1)} is in ${o.where}.`, { [o.field.replace(/\s/g, '')]: text });
        },
    };
}

export const setLogline = fieldTool({
    key: 'setLogline', field: 'logline', what: 'logline (one sentence: who wants what, and what stands in the way)',
    where: 'Story → Logline', label: 'Write the logline', read: readStoryLogline, write: writeStoryLogline,
});
export const setSummary = fieldTool({
    key: 'setSummary', field: 'summary', what: 'narrative summary (the whole story in a paragraph or two)',
    where: 'Story → Narrative Summary', label: 'Write the summary', read: readStoryNarrative, write: writeStoryNarrative,
});
export const setStoryWorld = fieldTool({
    key: 'setStoryWorld', field: 'story world', what: 'story world (where and when, the rules of this world)',
    where: 'Story → Story World', label: 'Write the story world', read: readStoryWorld, write: writeStoryWorld,
});

/* ─── Beats ─── */

const beatIdParam = (id: string, description = 'The beat id (readProject story.beats[].id).') =>
    ({ id, type: 'string' as const, required: true, description });

function findBeat(id: string) {
    const doc = storyDoc();
    if (!doc) return { doc: null, idx: -1 } as const;
    return { doc, idx: doc.beats.findIndex((b) => b.id === id) } as const;
}
const noBeat = (id: string) => fail(`There is no beat with id "${id}" in the story. Re-read the project (readProject) for the real beat ids. Nothing changed.`);

export const addBeatTool: ADTool = {
    key: 'addBeat',
    area: 'story',
    label: 'Add a beat',
    description:
        'Add one story beat (a moment that moves the story) to Story → Beats — the same as the "Add beat" button. ' +
        'At the end, or right after another beat (afterBeat = its id). Free, instant.',
    classification: 'reversible',
    params: [
        { id: 'text', type: 'string', required: true, description: 'What happens in the beat, in one or two sentences.' },
        { id: 'afterBeat', type: 'string', required: false, description: 'Put it right after this beat id (readProject). Default: at the end.' },
    ],
    run: (args) => {
        const text = String(args.text ?? '').trim();
        if (!text) return fail('Give me the beat in words.');
        const doc = storyDoc();
        if (!doc) return fail(NO_STORY);
        let afterIndex: number | undefined;
        if (args.afterBeat) {
            const id = String(args.afterBeat).trim();
            afterIndex = doc.beats.findIndex((b) => b.id === id);
            if (afterIndex < 0) return noBeat(id);
        }
        const before = new Set(doc.beats.map((b) => b.id));
        useStoryStore.getState().addBeat(text, afterIndex);
        const after = useStoryStore.getState().document?.beats ?? [];
        const added = after.find((b) => !before.has(b.id));
        if (!added) return fail('The beat did not land in the story.');
        const pos = after.findIndex((b) => b.id === added.id) + 1;
        return ok(`Beat ${pos} is in Story → Beats: "${short(text)}".`, { beatId: added.id, text });
    },
};

export const editBeat: ADTool = {
    key: 'editBeat',
    area: 'story',
    label: 'Rewrite a beat',
    description: "Change a beat's words in Story → Beats (the same as typing in the beat). Beat by id (readProject). Free, instant.",
    classification: 'reversible',
    params: [beatIdParam('beat'), { id: 'text', type: 'string', required: true, description: 'The beat\'s new words.' }],
    run: (args) => {
        const id = String(args.beat ?? '').trim(), text = String(args.text ?? '').trim();
        if (!text) return fail('Give me the new words for the beat.');
        const { doc, idx } = findBeat(id);
        if (!doc) return fail(NO_STORY);
        if (idx < 0) return noBeat(id);
        useStoryStore.getState().updateBeat(id, text);
        return ok(`Beat ${idx + 1} in Story → Beats now reads "${short(text)}".`, { beatId: id, text });
    },
};

export const moveBeat: ADTool = {
    key: 'moveBeat',
    area: 'story',
    label: 'Move a beat',
    description: 'Move a beat to another place in Story → Beats (the same as dragging it). Beat by id; toPosition = 1 for first. Free, instant.',
    classification: 'reversible',
    params: [beatIdParam('beat'), { id: 'toPosition', type: 'number', required: true, description: 'Where it goes: 1 = first beat.' }],
    run: (args) => {
        const id = String(args.beat ?? '').trim();
        const { doc, idx } = findBeat(id);
        if (!doc) return fail(NO_STORY);
        if (idx < 0) return noBeat(id);
        const to = Math.round(Number(args.toPosition));
        if (!Number.isFinite(to) || to < 1 || to > doc.beats.length) return fail(`Position must be 1 to ${doc.beats.length}. Nothing moved.`);
        useStoryStore.getState().reorderBeats(idx, to - 1);
        return ok(`The beat is now beat ${to} in Story → Beats.`, { beatId: id, toPosition: to });
    },
};

export const deleteBeatTool: ADTool = {
    key: 'deleteBeat',
    area: 'story',
    label: 'Delete a beat',
    description: 'Take one beat out of Story → Beats (the same as its Delete button). Beat by id (readProject). Asks the director first.',
    classification: 'reversible',
    params: [beatIdParam('beat')],
    destroys: (args) => {
        const id = String(args.beat ?? '').trim();
        const { doc, idx } = findBeat(id);
        if (!doc || idx < 0) return null; // run() refuses loudly
        // leftovers-ad 6: beats live in the story store, outside every Ctrl+Z (docs/ad/write-doors.md trap 4) — say it.
        return `Delete beat ${idx + 1} — "${short(doc.beats[idx].text, 120)}" — from Story → Beats? Ctrl+Z cannot bring it back.`;
    },
    run: (args) => {
        const id = String(args.beat ?? '').trim();
        const { doc, idx } = findBeat(id);
        if (!doc) return fail(NO_STORY);
        if (idx < 0) return noBeat(id);
        useStoryStore.getState().deleteBeat(id);
        return ok(`Beat ${idx + 1} is gone from Story → Beats. Ctrl+Z cannot bring it back (beats are not on Ctrl+Z).`, { beatId: id });
    },
};

/* ─── Treatment ─── */

export const beatsToTreatment: ADTool = {
    key: 'beatsToTreatment',
    area: 'story',
    label: 'Expand beats into treatment',
    description:
        'Write beats out as treatment prose in Story → Treatment — the same as the beat\'s "Expand to treatment". ' +
        'beats = beat ids (comma-separated); leave it out for every beat not yet expanded. Adds one section; nothing already written changes. Free.',
    classification: 'reversible',
    params: [{ id: 'beats', type: 'string', required: false, description: 'Beat ids, comma-separated. Default: every beat not yet in the treatment.' }],
    run: (args) => {
        const doc = storyDoc();
        if (!doc) return fail(NO_STORY);
        if (!doc.beats.length) return fail('There are no beats yet. Write the beats first (Story → Beats).');
        const asked = String(args.beats ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        const missing = asked.filter((id) => !doc.beats.some((b) => b.id === id));
        if (missing.length) return noBeat(missing.join(', '));
        const ids = asked.length ? asked : doc.beats.filter((b) => !b.linkedTreatmentIds.length).map((b) => b.id);
        if (!ids.length) return fail('Every beat is already in the treatment. Name the beats to expand again.');
        const before = new Set(doc.treatment.map((s) => s.id));
        useStoryStore.getState().expandBeatsToTreatment(ids);
        const added = (useStoryStore.getState().document?.treatment ?? []).find((s) => !before.has(s.id));
        if (!added) return fail('The treatment section did not land.');
        return ok(`${ids.length} beat${ids.length === 1 ? '' : 's'} written out as a section in Story → Treatment.`, { sectionId: added.id, beatIds: ids });
    },
};

export const addTreatmentSectionTool: ADTool = {
    key: 'addTreatmentSection',
    area: 'story',
    label: 'Add a treatment section',
    description: 'Add a section of treatment prose (the story told as present-tense prose) to Story → Treatment — the same as "Add section". Free.',
    classification: 'reversible',
    params: [{ id: 'text', type: 'string', required: true, description: 'The prose for the section.' }],
    run: (args) => {
        const text = String(args.text ?? '').trim();
        if (!text) return fail('Give me the treatment words.');
        const doc = storyDoc();
        if (!doc) return fail(NO_STORY);
        const before = new Set(doc.treatment.map((s) => s.id));
        useStoryStore.getState().addTreatmentSection(text);
        const added = (useStoryStore.getState().document?.treatment ?? []).find((s) => !before.has(s.id));
        if (!added) return fail('The treatment section did not land.');
        return ok(`The section is in Story → Treatment: "${short(text)}".`, { sectionId: added.id, text });
    },
};

export const editTreatmentSection: ADTool = {
    key: 'editTreatmentSection',
    area: 'story',
    label: 'Rewrite a treatment section',
    description: "Change a treatment section's words in Story → Treatment (the same as typing in it). Section by id (readProject story.treatment[].id). Free.",
    classification: 'reversible',
    params: [
        { id: 'section', type: 'string', required: true, description: 'The treatment section id (readProject).' },
        { id: 'text', type: 'string', required: true, description: 'The new words.' },
    ],
    run: (args) => {
        const id = String(args.section ?? '').trim(), text = String(args.text ?? '').trim();
        if (!text) return fail('Give me the new words.');
        const doc = storyDoc();
        if (!doc) return fail(NO_STORY);
        if (!doc.treatment.some((s) => s.id === id)) return fail(`There is no treatment section "${id}". Re-read the project (readProject). Nothing changed.`);
        useStoryStore.getState().updateTreatmentSection(id, text);
        return ok(`The section in Story → Treatment now reads "${short(text)}".`, { sectionId: id, text });
    },
};

/* ─── Scenes ─── */

/* H-RUN-16: a new scene's heading names a real place — the one the director said, or a known place the words name
   (story-steps sceneHeadingFor). None of either → ask, never a "[LOCATION]" placeholder. */
const PLACE_PARAM = { id: 'place', type: 'string', required: false, description: 'Where the scene happens ("Rosie\'s Diner", or a full heading "EXT. PARKING LOT - NIGHT"). Leave out when the words already name a known place.' } as const;
const placeArg = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
function askPlace(words: string, place: unknown): ADToolResult | null {
    if (placeArg(place) || sceneHeadingFor(words)) return null;
    const known = knownPlaces();
    return fail(`Where does this scene happen? Its words name no place the project knows${known.length ? ` (known: ${known.slice(0, 8).join(', ')})` : ''}. Ask the director, then call again with place. Nothing changed.`);
}

export const treatmentToScene: ADTool = {
    key: 'treatmentToScene',
    area: 'story',
    label: 'Turn a treatment section into a scene',
    description:
        'Turn one treatment section into a scene at the END of the script (heading + the section as action) — the same as its ' +
        '"Convert to Scene". Never touches what is already written. Section by id (readProject). Free.',
    classification: 'reversible',
    params: [{ id: 'section', type: 'string', required: true, description: 'The treatment section id (readProject story.treatment[].id).' }, PLACE_PARAM],
    run: async (args) => {
        const id = String(args.section ?? '').trim();
        const doc = storyDoc();
        if (!doc) return fail(NO_STORY);
        const sec = doc.treatment.find((s) => s.id === id);
        if (!sec) return fail(`There is no treatment section "${id}". Re-read the project (readProject). Nothing changed.`);
        const ask = askPlace(sec.text, args.place); if (ask) return ask;
        try {
            const s = await convertTreatmentSectionToScene(id, placeArg(args.place));
            return ok(`New scene "${s.heading}" is at the end of the script (Write).`, { ...s, sectionId: id });
        } catch (e) { return fail(`The scene was not added to the script: ${why(e)}`); }
    },
};

export const beatToScene: ADTool = {
    key: 'beatToScene',
    area: 'story',
    label: 'Turn a beat into a scene',
    description:
        'Turn one beat into a scene at the END of the script (heading + the beat as the action line) — the same as the beat\'s ' +
        '"Convert to Scene". Never touches what is already written. Beat by id (readProject). Free.',
    classification: 'reversible',
    params: [beatIdParam('beat'), PLACE_PARAM],
    run: async (args) => {
        const id = String(args.beat ?? '').trim();
        const { doc, idx } = findBeat(id);
        if (!doc) return fail(NO_STORY);
        if (idx < 0) return noBeat(id);
        const ask = askPlace(doc.beats[idx].text, args.place); if (ask) return ask;
        try {
            const s = await convertBeatToSceneInScript(id, placeArg(args.place));
            return ok(`Beat ${idx + 1} is now scene "${s.heading}" at the end of the script (Write).`, { ...s, beatId: id });
        } catch (e) { return fail(`The scene was not added to the script: ${why(e)}`); }
    },
};

export const AD_STORY_TOOLS: readonly ADTool[] = [
    setLogline, setSummary, setStoryWorld,
    addBeatTool, editBeat, moveBeat, deleteBeatTool,
    beatsToTreatment, addTreatmentSectionTool, editTreatmentSection,
    treatmentToScene, beatToScene,
];
