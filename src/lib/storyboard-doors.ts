/* ═══════════════════════════════════════════════════════════════
   storyboard-doors — the Storyboard's kept hand actions as ONE function each (storyboard-doors-3, owner GO 2026-11-25).
   ONE ACTION, TWO DOORS: the button and the AD tool (assistant-director/ad-storyboard-doors.ts) call the SAME function.
     setSceneColor     ← scene header colour dot (SceneHeader → VisualPromptBuilder handleUpdateScene)
     setSceneNotes     ← scene header "+ note" / edit / ✕ (same path); addPictureNote ← a picture dropped on the header
     insertStoryboardShot ← the "+" between cards (VpbInsertButton → handleInsertShot)
     setShotShape      ← the card's shape menu (VpbShotCard)
     extractCharactersFromPicture ← image editor Extras (ImageEditLightbox handleExtras) + the editor top bar
                         "Extract characters" (lib/extract-shot-characters)
   Each throws a plain error when it can't do the job (loud), and returns what it changed (by id).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import type { Scene, ShotRow } from '@/lib/schema';
import { ASPECTS } from '@/lib/aspect-options';
import { findEntryByName } from '@/lib/entity-name-key';

const project = () => useProjectStore.getState().project;
function sceneOf(sceneId: string): Scene {
    const sc = project()?.scenes.find((s) => s.id === sceneId);
    if (!sc) throw new Error('That scene is not in this project.');
    return sc;
}

/* ── Scene colour tag ── */
/** The scene header's colour list (the popup shows exactly these). '' = None. */
export const SCENE_COLORS = [
    { value: '', label: 'None', css: 'transparent' },
    { value: '#ef4444', label: 'Red', css: '#ef4444' },
    { value: '#f59e0b', label: 'Amber', css: '#f59e0b' },
    { value: '#22c55e', label: 'Green', css: '#22c55e' },
    { value: '#3b82f6', label: 'Blue', css: '#3b82f6' },
    { value: '#a855f7', label: 'Purple', css: '#a855f7' },
    { value: '#ec4899', label: 'Pink', css: '#ec4899' },
    { value: '#14b8a6', label: 'Teal', css: '#14b8a6' },
    { value: '#d4954a', label: 'Gold', css: '#d4954a' },
] as const;

/** The colour by its popup name ("red", "None") or value ("#ef4444"). null = not on the list. */
export function sceneColorNamed(words: string): (typeof SCENE_COLORS)[number] | null {
    const w = String(words ?? '').trim().toLowerCase();
    if (!w || w === 'none' || w === 'no colour' || w === 'no color' || w === 'clear') return SCENE_COLORS[0];
    return SCENE_COLORS.find((c) => c.label.toLowerCase() === w || (c.value && c.value === w)) ?? null;
}

/** Set (value) or clear ('' / undefined) a scene's colour tag. Returns the saved value. */
export function setSceneColor(sceneId: string, value: string | undefined): string | undefined {
    sceneOf(sceneId);
    const v = value || undefined;
    if (v && !SCENE_COLORS.some((c) => c.value === v)) throw new Error(`"${value}" is not on the colour list.`);
    useProjectStore.getState().updateScene(sceneId, { color: v });
    return v;
}

/* ── Scene notes (text + picture) ── */
/** A saved note: words, and for a PICTURE note its picture as a MediaKey (`imageRef`, never a data:/blob: URL). */
export type SceneTextNote = { id: string; text: string; imageRef?: string };
/** A scene's saved notes, in the header's order. */
export const sceneNotesOf = (sceneId: string): SceneTextNote[] => [...(project()?.scenes.find((s) => s.id === sceneId)?.notes ?? [])];

/** Save a scene's whole note list (the header's add / change / remove and the AD's editSceneNotes all land here).
 *  A picture note is saved by its `imageRef` (a Bin key — `addPictureNote` makes it). A note with only an `imageUrl`
 *  (an old project's data: picture note, kept in its old concept) is NOT saved here — a temporary address never is. */
export function setSceneNotes(sceneId: string, notes: ReadonlyArray<{ id: string; text: string; imageUrl?: string; imageRef?: string }>): SceneTextNote[] {
    sceneOf(sceneId);
    const bad = notes.find((n) => n.imageRef && /^(data:|blob:)/.test(n.imageRef));
    if (bad) throw new Error(`The picture on note "${bad.text}" is not saved to the Bin yet — nothing was changed.`);
    const saved = notes.filter((n) => n.imageRef || !n.imageUrl).map((n) => (n.imageRef ? { id: n.id, text: n.text, imageRef: n.imageRef } : { id: n.id, text: n.text }));
    useProjectStore.getState().updateScene(sceneId, { notes: saved });
    return saved;
}

/** A picture dropped on a scene header → saved to the Bin (putMediaToBin + MediaKey.sceneNote), then added as a note
 *  by setSceneNotes. Throws in plain words when the picture can't be saved (nothing is added). */
export async function addPictureNote(sceneId: string, picture: Blob, text: string): Promise<SceneTextNote> {
    sceneOf(sceneId);
    const pid = project()?.id;
    if (!pid) throw new Error('Open a project first.');
    const [{ putMediaToBin }, { MediaKey }] = await Promise.all([import('@/lib/bin-media'), import('@/lib/schema')]);
    const id = crypto.randomUUID();
    const imageRef = MediaKey.sceneNote(pid, sceneId, id);
    await putMediaToBin(picture, { mediaKey: imageRef, type: 'import', label: `Scene note — ${text}` });
    const note = { id, text, imageRef };
    setSceneNotes(sceneId, [...sceneNotesOf(sceneId), note]);
    return note;
}

/* ── "+" insert a shot ── */
/** Insert a new Storyboard shot right AFTER `afterShotId` (its scene), or at the end of `sceneId` when no shot is named.
 *  Trap (storyboard-doors-3): the "+" used to call addShotRow, which always appends — the asked place was lost. */
export function insertStoryboardShot(where: { afterShotId?: string; sceneId?: string }, action: string, opts?: Partial<ShotRow>): ShotRow {
    const st = useProjectStore.getState();
    if (where.afterShotId) {
        const after = st.project?.shotRows.find((r) => r.id === where.afterShotId);
        if (!after) throw new Error('That shot is not on the Storyboard any more.');
        return st.insertShotRowAt(after.sceneId, after.order + 1, action, opts);
    }
    if (!where.sceneId) throw new Error('Say which scene, or which shot to put it after.');
    sceneOf(where.sceneId);
    const rows = (st.project?.shotRows ?? []).filter((r) => r.sceneId === where.sceneId);
    const end = rows.length ? Math.max(...rows.map((r) => r.order)) + 1 : 0;
    return st.insertShotRowAt(where.sceneId, end, action, opts);
}

/* ── Per-shot shape ── */
/** Set the shot's own shape (an ASPECTS value), or clear it back to the film's shape ('auto' / undefined). */
export function setShotShape(shotId: string, shape: string | undefined): string | undefined {
    const st = useProjectStore.getState();
    if (!st.project?.shotRows.some((r) => r.id === shotId)) throw new Error('That shot is not on the Storyboard any more.');
    const v = !shape || shape === 'auto' ? undefined : shape;
    if (v && !ASPECTS.some((a) => a.v === v)) throw new Error(`"${shape}" is not on the shape menu (${ASPECTS.map((a) => a.label).join(', ')}).`);
    st.updateShotRow(shotId, { aspectRatioOverride: v });
    return v;
}

/* ── Extract characters from a picture (PAID: /api/bible/extract-individuals, Google Gemini) ── */
export interface ExtractedPerson { id: string; name: string; portraitSaved: boolean }

/** Find each person in a picture and add each one to the Story Bible as their own character with a saved portrait
 *  (persistBibleImage → putMediaToBin + MediaKey). Names follow the one name rule (entityNameKey): a name already in the
 *  Bible gets " 2", " 3"… so no entry is matched twice. Throws on a failed call or no people. */
export async function extractCharactersFromPicture({ dataUrl, groupName, worldContext, fetchImpl = fetch }: {
    /** The picture as a data: URL (callers downscale it for the API). */
    dataUrl: string; groupName: string; worldContext?: string; fetchImpl?: typeof fetch;
}): Promise<ExtractedPerson[]> {
    const [{ getAuthHeaders }, { getLLMKeyBag, getSelectedBrain }, { offerFromBody, saySwitched }] = await Promise.all([import('@/lib/getAuthHeaders'), import('@/lib/llm/llm-keys-client'), import('@/lib/llm/brain-offer')]);
    const res = await fetchImpl('/api/bible/extract-individuals', {
        method: 'POST',
        headers: await getAuthHeaders(),
        // BRIDGE-S5d: the whole LLM key bag — the route reads it with llmKeysFromBody.
        body: JSON.stringify({ imageUrl: dataUrl, groupName, worldContext, llmKeys: getLLMKeyBag(), brain: getSelectedBrain() }),
    });
    const data = await res.json().catch(() => ({})) as { error?: string; individuals?: { name: string; description: string; imageUrl: string }[] };
    // ai-switch-offer: the look's brain can't answer → the pop-up; [Use X] runs this SAME extract again on that brain.
    if (!res.ok) throw new Error(offerFromBody(data, 'Split into characters failed', () => { void extractCharactersFromPicture({ dataUrl, groupName, worldContext, fetchImpl }).catch((e) => { void import('@/hooks/use-app-toast').then(({ appToast }) => appToast.error('Split into characters failed', e instanceof Error ? e.message : String(e), 'Story Bible')); }); }) || data.error || `Split into characters failed (${res.status})`);
    saySwitched(data);
    const people = data.individuals ?? [];
    if (!people.length) throw new Error('No people were found in this picture.');
    // The editor's own write (bible-store addCharacterBible: the project's Bible entry + the legacy list), then the portrait.
    const [{ useBibleStore }, { persistBibleImage }] = await Promise.all([import('@/stores/bible-store'), import('@/lib/bible-media')]);
    const addCharacter = useBibleStore.getState().addCharacterBible;
    const out: ExtractedPerson[] = [];
    for (const p of people) {
        const entries = project()?.bibleEntities ?? [];
        let name = p.name.trim() || groupName, n = 1;
        while (findEntryByName(entries, 'character', name)) name = `${p.name.trim() || groupName} ${++n}`;
        const id = `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        addCharacter({
            id, name, description: p.description, shotIds: [],
            appearance: { raceOrSpecies: '', gender: 'Unspecified', age: '', hair: '', clothing: p.description, distinguishing: '' },
            personality: '', firstAppearanceShotId: '',
        } as Parameters<typeof addCharacter>[0]);
        out.push({ id, name, portraitSaved: await persistBibleImage('character', id, p.imageUrl) });
    }
    return out;
}
