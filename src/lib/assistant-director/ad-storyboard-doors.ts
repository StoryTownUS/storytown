/* ─── storyboard-doors-3 (owner GO 2026-11-25): AD doors for the Storyboard's KEPT hand actions ───
   ONE ACTION, TWO DOORS: each tool calls the SAME lib/storyboard-doors function the button calls.
     setSceneColor  = the scene header's colour dot        → setSceneColor
     editSceneNotes = the scene header's notes (add/change/✕) → setSceneNotes
     insertStoryboardShot = the "+" between cards         → insertStoryboardShot (lands right after the named shot)
     setShotShape   = the card's shape menu (or clear)     → setShotShape (options = ASPECTS)
     extractCharactersFromPicture = image editor Extras    → extractCharactersFromPicture (PAID: asks first)
   Targets by THE lookup (ad-target-check TARGET_PARAMS: scene / storyboard-shot / bin-item / bible-card); the AD
   names things by words / board codes, never ids. Read-backs: ad-change-check OWN_CONFIRMS (by id). */
import type { ADTool, ADToolResult } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import { storyboardShotName, sceneNotesWords } from './ad-plain-names';
import { ASPECTS } from '@/lib/aspect-options';
import { SCENE_COLORS, sceneColorNamed, setSceneColor, setSceneNotes, sceneNotesOf, insertStoryboardShot, setShotShape, extractCharactersFromPicture } from '@/lib/storyboard-doors';

const project = () => useProjectStore.getState().project;
const fail = (message: string, errorKind?: ADToolResult['errorKind']): ADToolResult => ({ ok: false, message, ...(errorKind ? { errorKind } : {}) });
const str = (v: unknown) => String(v ?? '').trim();
/** A scene in words: its heading (never its id). */
export const sceneWords = (sceneId: string) => {
    const sc = project()?.scenes.find((s) => s.id === sceneId);
    return sc ? `the scene "${sc.heading}"` : 'that scene';
};
const shotWords = (id: string) => storyboardShotName(id, project()) ?? 'the new Storyboard shot';
const SCENE_PARAM = { id: 'scene', type: 'string' as const, required: true, description: 'The scene: its number ("2"), its heading, or a readProject scenes[].id.' };
const COLOR_WORDS = SCENE_COLORS.map((c) => c.label).join(', ');
const SHAPE_WORDS = ASPECTS.map((a) => a.label).join(', ');

export const setSceneColorTool: ADTool = {
    key: 'setSceneColor',
    area: 'storyboard',
    label: "Set a scene's colour tag",
    description: `Tag a scene with a colour on the Storyboard — the same as the colour dot in the scene header (for organizing). ` +
        `Colours = the dot's list: ${COLOR_WORDS}. "None" = no tag. Nothing is made or spent.`,
    classification: 'reversible',
    params: [SCENE_PARAM, { id: 'color', type: 'enum', options: SCENE_COLORS.map((c) => c.label), required: true, description: `One of: ${COLOR_WORDS}.` }],
    run: (args) => {
        const sceneId = str(args.scene), c = sceneColorNamed(str(args.color));
        if (!c) return fail(`"${str(args.color)}" is not on the scene colour list (${COLOR_WORDS}). Nothing was changed.`);
        try { setSceneColor(sceneId, c.value); } catch (e) { return fail(`${e instanceof Error ? e.message : String(e)} Nothing was changed.`, 'wrong-target'); }
        const msg = c.value ? `Tagged ${sceneWords(sceneId)} ${c.label}.` : `Cleared the colour tag on ${sceneWords(sceneId)}.`;
        return { ok: true, message: msg, data: { sceneId, color: c.value || null, colorName: c.label } };
    },
};

/** The note the words point at: its number in the list ("2", "note 2") or words in it. one / none / several. */
export function noteNamed(notes: readonly { id: string; text: string; imageRef?: string }[], said: string): { id: string; n: number } | { error: string } {
    const num = /^(?:note\s*)?#?(\d+)$/i.exec(said.trim());
    const list = sceneNotesWords(notes);
    if (num) {
        const i = Number(num[1]) - 1;
        return notes[i] ? { id: notes[i].id, n: i + 1 } : { error: `There is no note ${num[1]} on that scene (its notes: ${list}). Nothing was changed.` };
    }
    const w = said.trim().toLowerCase();
    const hits = notes.map((x, i) => ({ x, i })).filter(({ x }) => w && x.text.toLowerCase().includes(w));
    if (hits.length === 1) return { id: hits[0].x.id, n: hits[0].i + 1 };
    if (!hits.length) return { error: `No note on that scene says "${said}" (its notes: ${list}). Nothing was changed.` };
    return { error: `Ask the director: "${said}" fits ${hits.length} notes — ${hits.map(({ x, i }) => `${i + 1}. "${x.text}"`).join(', ')}. Which one? Nothing was changed.` };
}

export const editSceneNotesTool: ADTool = {
    key: 'editSceneNotes',
    area: 'storyboard',
    label: "Edit a scene's notes",
    description: "Add, change or remove a text note in a scene's header on the Storyboard — the same notes as the header's \"+ note\". " +
        'action "add" needs text; "change" and "remove" name the note by its number in the list ("2") or words in it. ' +
        'Picture notes (a picture dropped on the header) ARE saved with the project: you see their words and "(a picture is attached)"; ' +
        'you can change their words or remove them, but you cannot add a picture. Nothing is made or spent.',
    classification: 'reversible',
    params: [
        SCENE_PARAM,
        { id: 'action', type: 'enum', options: ['add', 'change', 'remove'], required: true, description: 'add / change / remove.' },
        { id: 'note', type: 'string', required: false, description: 'change / remove: the note\'s number ("2") or words in it.' },
        { id: 'text', type: 'string', required: false, description: 'add / change: the note\'s new words.' },
    ],
    destroys: (args) => {
        if (str(args.action) !== 'remove') return null;
        const notes = sceneNotesOf(str(args.scene)), hit = noteNamed(notes, str(args.note));
        return 'error' in hit ? null : `Remove note ${hit.n} ("${notes[hit.n - 1].text}") from ${sceneWords(str(args.scene))}? Ctrl+Z brings it back.`;
    },
    run: (args) => {
        const sceneId = str(args.scene), action = str(args.action), text = str(args.text);
        if (!project()?.scenes.some((s) => s.id === sceneId)) return fail('That scene is not in this project. Nothing was changed.', 'wrong-target');
        const notes = sceneNotesOf(sceneId);
        if (action === 'add') {
            if (!text) return fail('Give the note\'s words (text). Nothing was changed.');
            const id = crypto.randomUUID();
            setSceneNotes(sceneId, [...notes, { id, text }]);
            return { ok: true, message: `Added note ${notes.length + 1} to ${sceneWords(sceneId)}: "${text}".`, data: { sceneId, action, noteId: id, text } };
        }
        if (action !== 'change' && action !== 'remove') return fail('action must be add, change or remove. Nothing was changed.');
        const hit = noteNamed(notes, str(args.note));
        if ('error' in hit) return fail(hit.error);
        if (action === 'change') {
            if (!text) return fail('Give the note\'s new words (text). Nothing was changed.');
            setSceneNotes(sceneId, notes.map((x) => (x.id === hit.id ? { ...x, text } : x)));
            return { ok: true, message: `Changed note ${hit.n} on ${sceneWords(sceneId)} to "${text}".`, data: { sceneId, action, noteId: hit.id, text } };
        }
        setSceneNotes(sceneId, notes.filter((x) => x.id !== hit.id));
        return { ok: true, message: `Removed note ${hit.n} ("${notes[hit.n - 1].text}") from ${sceneWords(sceneId)}.`, data: { sceneId, action, noteId: hit.id } };
    },
};

export const insertStoryboardShotTool: ADTool = {
    key: 'insertStoryboardShot',
    area: 'storyboard',
    label: 'Insert a Storyboard shot',
    description: 'Add a new, empty Storyboard shot (a card with no picture) — the same as the "+" between the cards. Name the shot it goes ' +
        'right AFTER ("1B" → the new shot becomes 1C and the old 1C becomes 1D), or only a scene to add it at that scene\'s end. ' +
        'words = what happens in the shot. Storyboard only (a Muybridge timeline shot is addShot). Nothing is made or spent.',
    classification: 'reversible',
    params: [
        { id: 'after', type: 'string', required: false, description: 'The Storyboard shot it goes right after ("1B" or its id).' },
        { ...SCENE_PARAM, required: false, description: 'Or: the scene (number / heading / id) — the shot goes at its end.' },
        { id: 'words', type: 'string', required: false, description: 'What happens in the new shot (its action words).' },
    ],
    run: (args) => {
        const after = str(args.after), sceneId = str(args.scene);
        if (!after && !sceneId) return fail('Say which shot it goes after ("1B"), or which scene. Nothing was added.');
        let row;
        try {
            row = insertStoryboardShot(after ? { afterShotId: after } : { sceneId }, str(args.words), { source: 'user', status: 'draft', screenplaySyncStatus: 'detached', durationSeconds: 3 });
        } catch (e) { return fail(`${e instanceof Error ? e.message : String(e)} Nothing was added.`, 'wrong-target'); }
        const where = after ? `right after ${shotWords(after)}` : `at the end of ${sceneWords(sceneId)}`;
        return { ok: true, message: `Added ${shotWords(row.id)} ${where} (no picture yet).`, data: { shotId: row.id, afterShotId: after || null, sceneId: row.sceneId } };
    },
};

export const setShotShapeTool: ADTool = {
    key: 'setShotShape',
    area: 'storyboard',
    label: "Set one Storyboard shot's shape",
    description: `Give ONE Storyboard shot its own picture shape — the same as the shape menu on the card. Shapes = the menu: ${SHAPE_WORDS}; ` +
        '"Auto" puts the shot back on the film\'s shape (setFrameShape). Changes the shape of its NEXT picture; nothing is made or spent.',
    classification: 'reversible',
    params: [
        { id: 'shot', type: 'string', required: true, description: 'The Storyboard shot ("1A" or its id).' },
        { id: 'shape', type: 'enum', options: ASPECTS.map((a) => a.label), required: true, description: `One of: ${SHAPE_WORDS}. Auto = back to the film's shape.` },
    ],
    run: (args) => {
        const shotId = str(args.shot), said = str(args.shape);
        const a = ASPECTS.find((x) => x.label.toLowerCase() === said.toLowerCase() || x.v === said);
        if (!a) return fail(`"${said}" is not on the shape menu (${SHAPE_WORDS}). Nothing was changed.`);
        try { setShotShape(shotId, a.v); } catch (e) { return fail(`${e instanceof Error ? e.message : String(e)} Nothing was changed.`, 'wrong-target'); }
        const msg = a.v === 'auto' ? `${shotWords(shotId)} uses the film's shape again.` : `${shotWords(shotId)} now has its own shape ${a.label}.`;
        return { ok: true, message: msg, data: { shotId, shape: a.v === 'auto' ? null : a.v } };
    },
};

/** The picture's MediaKey for a Bible card (its main picture). */
const cardPictureKey = (cardId: string) => project()?.bibleEntities.find((e) => e.id === cardId)?.media?.imageRef;

export const extractCharactersFromPictureTool: ADTool = {
    key: 'extractCharactersFromPicture',
    area: 'storyboard',
    label: 'Extract characters from a picture',
    description: 'Find each person in a picture (up to 5) and add each one to the Story Bible as their own character with a clean portrait — ' +
        'the image editor\'s Extras button (good for background actors and crowds). The picture: a Storyboard shot\'s current take (shot "1A"), ' +
        'a Bin picture (binId) or a Story Bible card\'s picture (card, by name). PAID (Google Gemini): the app asks the director first.',
    classification: 'costly',
    params: [
        { id: 'shot', type: 'string', required: false, description: 'A Storyboard shot ("1A" or its id): its current take.' },
        { id: 'binId', type: 'string', required: false, description: 'Or: a Bin picture (its name or id from listBin).' },
        { id: 'card', type: 'string', required: false, description: 'Or: a Story Bible card by name — its main picture.' },
    ],
    ask: (args) => {
        const card = str(args.card) ? project()?.bibleEntities.find((e) => e.id === str(args.card)) : undefined;
        const what = card ? `the picture of "${card.name}"` : str(args.shot) ? `the current take of ${shotWords(str(args.shot))}` : 'that Bin picture';
        return `Find the people in ${what} and add each one to the Story Bible as a character with a portrait? Uses Google Gemini.`;
    },
    run: async (args) => {
        const cardId = str(args.card);
        const pick: Record<string, unknown> = { shot: args.shot, binId: args.binId };
        if (cardId) {
            const key = cardPictureKey(cardId);
            if (!key) return fail('That Story Bible card has no picture yet. Nothing was added.');
            pick.mediaKey = key; pick.shot = undefined;
        }
        if (!pick.shot && !pick.binId && !pick.mediaKey) return fail('Say which picture: a Storyboard shot ("1A"), a Bin picture, or a Story Bible card. Nothing was added.');
        const { thePicture } = await import('./ad-picture-tools');
        const pic = await thePicture(pick);
        if ('error' in pic) return fail(pic.error);
        let people;
        try {
            const { imageUrlToDataUrlForApi } = await import('@/lib/image-utils');
            const groupName = cardId ? (project()?.bibleEntities.find((e) => e.id === cardId)?.name ?? 'Extra')
                : str(args.shot) ? (storyboardShotName(str(args.shot), project()) ?? 'Extra').replace(/^Storyboard /, '') : (pic.asset.label || 'Extra').split(' · ')[0].trim() || 'Extra';
            people = await extractCharactersFromPicture({ dataUrl: await imageUrlToDataUrlForApi(pic.url, 2048), groupName });
        } catch (e) {
            return fail(`Extract characters failed: ${e instanceof Error ? e.message : String(e)}. Nothing was added.`);
        } finally { pic.release(); }
        const lost = people.filter((p) => !p.portraitSaved);
        const names = people.map((p) => `"${p.name}"`).join(', ');
        return {
            ok: true,
            message: `Added ${people.length} character${people.length === 1 ? '' : 's'} to the Story Bible: ${names}.` +
                (lost.length ? ` ${lost.length} portrait(s) could not be saved: ${lost.map((p) => `"${p.name}"`).join(', ')}.` : ''),
            data: { people: people.map((p) => ({ id: p.id, name: p.name, portraitSaved: p.portraitSaved })) },
        };
    },
};

export const AD_STORYBOARD_DOOR_TOOLS: readonly ADTool[] = [setSceneColorTool, editSceneNotesTool, insertStoryboardShotTool, setShotShapeTool, extractCharactersFromPictureTool];
