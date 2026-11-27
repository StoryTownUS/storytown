/* storyboard-doors-3 read-backs (CONFIRMS): each re-reads the PROJECT after the tool, by id — never the tool's own words.
   setSceneColor / editSceneNotes → the saved scene; insertStoryboardShot → the new row sits right after the named shot in
   board order; setShotShape → the row's own shape; extractCharactersFromPicture → each new Bible character exists with a
   saved portrait (a MediaKey, never a blob:/data: URL). */
import { yes, no, data, str, project, plural, type Confirm } from './ad-read-back-kit';
import { storyboardShotName } from './ad-plain-names';

const sceneOf = (id: unknown) => project()?.scenes.find((s) => s.id === str(id));

export const STORYBOARD_READ_BACKS: Readonly<Record<string, Confirm>> = {
    setSceneColor: (_a, r) => {
        const d = data(r), sc = sceneOf(d.sceneId);
        if (!sc) return no('the scene is not in the project');
        const want = (d.color as string | null) || undefined;
        return sc.color === want ? yes(want ? `the scene "${sc.heading}" is saved as ${str(d.colorName)}` : `the scene "${sc.heading}" has no colour tag`)
            : no(`the scene's saved colour is ${sc.color ?? 'none'}`);
    },
    editSceneNotes: (_a, r) => {
        const d = data(r), sc = sceneOf(d.sceneId);
        if (!sc) return no('the scene is not in the project');
        const notes = sc.notes ?? [], i = notes.findIndex((n) => n.id === d.noteId);
        if (d.action === 'remove') return i < 0 ? yes(`the note is gone; the scene has ${plural(notes.length, 'note')}`) : no('the note is still there');
        if (i < 0) return no('the note is not saved on the scene');
        return notes[i].text === d.text ? yes(`note ${i + 1} reads "${notes[i].text}"`) : no(`note ${i + 1} reads "${notes[i].text}"`);
    },
    insertStoryboardShot: (_a, r) => {
        const d = data(r), p = project(), row = p?.shotRows.find((x) => x.id === d.shotId);
        if (!p || !row) return no('the new shot is not on the Storyboard');
        if (d.afterShotId) {
            const board = p.shotRows.filter((x) => x.sceneId === row.sceneId).sort((a, b) => a.order - b.order);
            const at = board.findIndex((x) => x.id === row.id), before = board.findIndex((x) => x.id === d.afterShotId);
            if (before < 0 || at !== before + 1) return no('the new shot is not right after the named shot');
        }
        return yes(`${storyboardShotName(row.id, p) ?? 'the new shot'} is on the Storyboard${d.afterShotId ? `, right after ${storyboardShotName(str(d.afterShotId), p)}` : ''}`);
    },
    setShotShape: (_a, r) => {
        const d = data(r), row = project()?.shotRows.find((x) => x.id === d.shotId);
        if (!row) return no('the shot is not on the Storyboard');
        const want = (d.shape as string | null) || undefined;
        return row.aspectRatioOverride === want ? yes(want ? `the shot's own shape is ${want}` : 'the shot uses the film\'s shape')
            : no(`the shot's saved shape is ${row.aspectRatioOverride ?? "the film's"}`);
    },
    extractCharactersFromPicture: (_a, r) => {
        const people = (data(r).people ?? []) as { id: string; name: string }[];
        const ents = project()?.bibleEntities ?? [];
        if (!people.length) return no('no new character came back');
        const missing = people.filter((p) => !ents.some((e) => e.id === p.id && e.type === 'character'));
        if (missing.length) return no(`${plural(missing.length, 'character')} not in the Story Bible (${missing.map((p) => `"${p.name}"`).join(', ')})`);
        const bare = people.filter((p) => { const k = ents.find((e) => e.id === p.id)?.media?.imageRef; return !k || /^(blob|data):/.test(k); });
        const names = people.map((p) => `"${p.name}"`).join(', ');
        return bare.length ? yes(`${names} are in the Story Bible`, `${bare.map((p) => `"${p.name}"`).join(', ')} ha${bare.length === 1 ? 's' : 've'} no saved portrait`)
            : yes(`${names} are in the Story Bible, each with a saved portrait`);
    },
};
