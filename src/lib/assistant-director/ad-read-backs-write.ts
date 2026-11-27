/* write-page read-backs (CONFIRMS): each re-reads the app after the tool, by id — never the tool's own words.
   setWriteFormat → the project's sequenceMode; setBeatAct → the beat's saved act; moveTreatmentSection → the section's
   place; deleteTreatmentSection → the section is gone and every other section is still there. */
import { yes, no, data, str, project, type Confirm } from './ad-read-back-kit';
import { writeFormatOf } from '@/lib/write-format';

/** The story store, loaded lazily (it subscribes to the project store on load — tests that mock that store must not pull it in). */
const storyNow = async () => (await import('@/stores/story-store')).useStoryStore.getState().document;
const treatment = async () => (await storyNow())?.treatment ?? [];

export const WRITE_READ_BACKS: Readonly<Record<string, Confirm>> = {
    setWriteFormat: (_a, r) => {
        const p = project();
        if (!p) return no('no project is open');
        const now = writeFormatOf(p.sequenceMode);
        return now === str(data(r).format) ? yes(`Write is saved as ${now === 'script' ? 'Script' : 'Freeform'}`) : no(`Write is still ${now}`);
    },
    setBeatAct: async (_a, r) => {
        const d = data(r), b = ((await storyNow())?.beats ?? []).find((x) => x.id === str(d.beatId));
        if (!b) return no('the beat is not in Story → Beats any more');
        const want = str(d.act) === 'No Act' ? undefined : str(d.act);
        return b.actLabel === want ? yes(`the beat is saved as ${want ?? 'no act'}`) : no(`the beat is saved as ${b.actLabel ?? 'no act'}`);
    },
    moveTreatmentSection: async (_a, r) => {
        const d = data(r), at = (await treatment()).findIndex((x) => x.id === str(d.sectionId)) + 1;
        return at === Number(d.toPosition) ? yes(`the section is section ${at}`) : no(`the section is at ${at || 'nowhere'}, not ${d.toPosition}`);
    },
    deleteTreatmentSection: async (_a, r) => {
        const d = data(r), ids = new Set((await treatment()).map((x) => x.id));
        if (ids.has(str(d.sectionId))) return no('the section is still in Story → Treatment');
        const lost = ((d.left ?? []) as string[]).filter((id) => !ids.has(id));
        return lost.length ? no(`${lost.length} other section(s) went too`) : yes(`the section is gone; ${ids.size} left`);
    },
};
