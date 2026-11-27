/* ─── write-page (owner GO 2026-11-25 autopilot): AD doors for the Write page's kept actions that had none ───
   (audit docs/ad/write-doors.md). ONE ACTION, TWO DOORS — each tool calls the SAME function the button calls:
     setWriteFormat         = the mode menu Script / Freeform + the Story tab's Script ✓ / Freeform ✓ → lib/write-format setWriteFormat
     setBeatAct             = a beat's Act tag (No Act / Act 1 / Act 2 / Act 3)                     → story-store setBeatActLabel
     moveTreatmentSection   = dragging a Story → Treatment section                                  → story-store reorderTreatment
     deleteTreatmentSection = a section's ⋯ Delete (asks first via destroys)                         → story-store deleteTreatmentSection
   Beats and sections by the director's words: their number ("beat 3", "2"), words they contain, or the id; `says` =
   words the row must contain (a mismatch is refused with the rows listed). Script / Freeform is a project field = one
   Ctrl+Z; beats and treatment live in the story store (outside the project's undo) — the tools say so.
   Read-backs: ad-read-backs-write (WRITE_READ_BACKS, in CONFIRMS) read the project / story store by id. */
import type { ADTool, ADToolResult } from './ad-types';
import { storyDoc } from './ad-story-tools';
import { useStoryStore } from '@/stores/story-store';
import { setWriteFormat as setWriteFormatLib, getWriteFormat } from '@/lib/write-format';
import { pickRow } from './ad-story-rows';

const fail = (message: string, errorKind?: ADToolResult['errorKind']): ADToolResult => ({ ok: false, message, ...(errorKind ? { errorKind } : {}) });
const short = (t: string, n = 60) => (t.length > n ? `${t.slice(0, n)}…` : t);
const NO_STORY = 'No project is open — open or start one first. Nothing was changed.';
const NO_UNDO = 'Beats and treatment are not on Ctrl+Z.';

const SAYS = { id: 'says', type: 'string' as const, required: false, description: 'Optional: words the row must contain (a check — a mismatch is refused).' };

export const setWriteFormat: ADTool = {
    key: 'setWriteFormat',
    area: 'write',
    label: 'Switch Write between Script and Freeform',
    description: 'The Writer\'s Room mode menu Script / Freeform (= the Story tab\'s Script ✓ / Freeform ✓ buttons): ' +
        '`script` = the screenplay page (scene headings, action, dialogue); `freeform` = the visual script page (picture + sound rows). ' +
        'The words already written stay as they are. Free; one Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [{ id: 'format', type: 'enum', required: true, options: ['script', 'freeform'], description: 'script or freeform.' }],
    argAliases: { mode: 'format' },
    run: (args) => {
        const want = String(args.format ?? '').trim().toLowerCase();
        if (want !== 'script' && want !== 'freeform') return fail('Say script or freeform. Nothing was changed.', 'bad-params');
        const was = getWriteFormat();
        if (!setWriteFormatLib(want)) return fail(NO_STORY);
        const word = want === 'script' ? 'Script' : 'Freeform';
        return { ok: true, message: was === want ? `Write is already ${word}.` : `Write is ${word} now.`, data: { format: want, was } };
    },
};

const ACTS = ['Act 1', 'Act 2', 'Act 3', 'No Act'] as const;
export const setBeatAct: ADTool = {
    key: 'setBeatAct',
    area: 'story',
    label: "Set a beat's act",
    description: "A beat's Act tag in Story → Beats (No Act / Act 1 / Act 2 / Act 3) — the same tag menu. " +
        '`beat` = its number ("3"), words it contains, or its id. Free. ' + NO_UNDO,
    classification: 'reversible',
    params: [
        { id: 'beat', type: 'string', required: true, description: 'The beat: its number in Story → Beats, words from it, or its id.' },
        { id: 'act', type: 'enum', required: true, options: [...ACTS], description: 'Act 1, Act 2, Act 3 or No Act.' },
        SAYS,
    ],
    run: (args) => {
        const doc = storyDoc();
        if (!doc) return fail(NO_STORY);
        const act = ACTS.find((a) => a.toLowerCase() === String(args.act ?? '').trim().toLowerCase());
        if (!act) return fail(`Say ${ACTS.join(', ')}. Nothing was changed.`, 'bad-params');
        const p = pickRow(doc.beats, args.beat, 'beat', args.says);
        if ('error' in p) return fail(`${p.error} Nothing was changed.`, 'wrong-target');
        useStoryStore.getState().setBeatActLabel(p.row.id, act === 'No Act' ? undefined : act);
        return { ok: true, message: `Beat ${p.n} ("${short(p.row.text)}") is ${act === 'No Act' ? 'in no act' : act} now.`, data: { beatId: p.row.id, act } };
    },
};

export const moveTreatmentSection: ADTool = {
    key: 'moveTreatmentSection',
    area: 'story',
    label: 'Move a treatment section',
    description: 'Move a section to another place in Story → Treatment (the same as dragging it). `section` = its number, words it ' +
        'contains, or its id; `toPosition` 1 = first. Its words stay as they are. Free. ' + NO_UNDO,
    classification: 'reversible',
    params: [
        { id: 'section', type: 'string', required: true, description: 'The section: its number in Story → Treatment, words from it, or its id.' },
        { id: 'toPosition', type: 'number', required: true, description: 'Where it goes: 1 = first.' },
        SAYS,
    ],
    run: (args) => {
        const doc = storyDoc();
        if (!doc) return fail(NO_STORY);
        const p = pickRow(doc.treatment, args.section, 'section', args.says);
        if ('error' in p) return fail(`${p.error} Nothing was changed.`, 'wrong-target');
        const to = Math.round(Number(args.toPosition));
        if (!Number.isFinite(to) || to < 1 || to > doc.treatment.length) return fail(`Position must be 1 to ${doc.treatment.length}. Nothing moved.`, 'bad-params');
        if (to !== p.n) useStoryStore.getState().reorderTreatment(p.n - 1, to - 1);
        return { ok: true, message: to === p.n ? `Section ${p.n} is already there.` : `Section "${short(p.row.text)}" is section ${to} now in Story → Treatment.`, data: { sectionId: p.row.id, toPosition: to } };
    },
};

export const deleteTreatmentSection: ADTool = {
    key: 'deleteTreatmentSection',
    area: 'story',
    label: 'Delete a treatment section',
    description: 'Take one section out of Story → Treatment (the same as its ⋯ Delete). `section` = its number, words it contains, or ' +
        'its id. The script is not touched; beats linked to it stay. Asks the director first — ' + NO_UNDO,
    classification: 'reversible',
    params: [
        { id: 'section', type: 'string', required: true, description: 'The section: its number in Story → Treatment, words from it, or its id.' },
        SAYS,
    ],
    destroys: (args) => {
        const doc = storyDoc();
        const p = doc ? pickRow(doc.treatment, args.section, 'section', args.says) : null;
        if (!p || 'error' in p) return null; // run() refuses loudly
        return `Delete treatment section ${p.n} — "${short(p.row.text, 140)}" — from Story → Treatment? Ctrl+Z cannot bring it back.`;
    },
    run: (args) => {
        const doc = storyDoc();
        if (!doc) return fail(NO_STORY);
        const p = pickRow(doc.treatment, args.section, 'section', args.says);
        if ('error' in p) return fail(`${p.error} Nothing was changed.`, 'wrong-target');
        useStoryStore.getState().deleteTreatmentSection(p.row.id);
        return { ok: true, message: `Treatment section ${p.n} ("${short(p.row.text)}") is gone from Story → Treatment. Ctrl+Z cannot bring it back (${NO_UNDO.replace(/\.$/, '').toLowerCase()}).`, data: { sectionId: p.row.id, left: doc.treatment.filter((s) => s.id !== p.row.id).map((s) => s.id) } };
    },
};

export const AD_WRITE_DOOR_TOOLS: readonly ADTool[] = [setWriteFormat, setBeatAct, moveTreatmentSection, deleteTreatmentSection];
