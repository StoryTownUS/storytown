/* Shot plan Step 9 (decision 5): LOOK at a shot's picture — who is in it left to right, which side the doors and windows are —
   against what the shot expects. ONE function: the card's "Check" button, the AD's lookAtPicture { shot }, and one step of a paid
   video send. The look itself = ad-continuity lookWithEye (Studio Bridge, the 'continuity-eye' task, the director's keys, its usage
   record). Nothing is saved. A failed look is said loudly and never blocks.
   ponytail: the eye gets the Bible's words, not its pictures (lookWithEye takes one picture); send them too if it mixes people up. */
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { lookWords, pictureOrder, type LookSeen } from '@/lib/shot-picture-agreement';
import { readShot } from '@/lib/shot-read';

export interface PictureCheck { ok: boolean; /** The look ran and its answer was read. */ looked: boolean; message: string }

const failed = (message: string): PictureCheck => ({ ok: false, looked: false, message });

/** "PEOPLE: Sal, Maya | LEFT: window | MIDDLE: none | RIGHT: door" → what was seen; null = not that form. Pure. */
export function readLook(answer: string): LookSeen | null {
    const part = (k: string) => new RegExp(`${k}:\\s*([^|\\n]*)`, 'i').exec(answer)?.[1];
    const people = part('PEOPLE');
    if (people === undefined || ['LEFT', 'MIDDLE', 'RIGHT'].some((k) => part(k) === undefined)) return null;
    const list = (t: string) => t.split(',').map((x) => x.trim().replace(/[.;]+$/, '')).filter((x) => x && !/^(none|nobody|no one|nothing|-)$/i.test(x));
    return { people: list(people), sides: (['left', 'middle', 'right'] as const).flatMap((side) => list(part(side)!).map((name) => ({ name, side }))) };
}

export async function checkShotPicture(shotId: string): Promise<PictureCheck> {
    const p = useProjectStore.getState().project, row = p?.shotRows.find((r) => r.id === shotId);
    const mediaKey = row?.media?.imageRef;
    if (!p || !row || !mediaKey) return failed('That shot has no picture to check.');
    const read = readShot(p, shotId, useScreenplayStore.getState().document?.lines ?? []);
    if (!read?.start) return failed('That shot has no camera yet, so there is nothing to compare its picture with.');
    const [{ entryWords }, { lookWithEye }, { currentShotNames }] = await Promise.all([
        import('@/lib/bible-actions'), import('@/lib/assistant-director/ad-continuity'), import('@/components/coverage/coverage-actions')]);
    const people = pictureOrder(read).flatMap((id) => p.bibleEntities.filter((e) => e.id === id));
    const openings = new Set((p.coverage?.[read.sceneId]?.floorPlan.openings ?? []).map((o) => o.name.trim().toLowerCase().replace(/^the /, '')));
    const sides = read.start.room.filter((r) => openings.has(r.name)).map((r) => ({ name: r.name, side: r.third === 'centre' ? 'middle' as const : r.third }));
    const question = 'Who is in this picture, from left to right, and where are the doors and windows? '
        + `The people it should show: ${people.map((e) => { const w = entryWords(e); return `${e.name}${w.look || w.wardrobe ? ` (${[w.look, w.wardrobe].filter(Boolean).join('; ').slice(0, 200)})` : ''}`; }).join('; ') || 'nobody'}. `
        + `The doors and windows: ${[...new Set(sides.map((x) => x.name))].join(', ') || 'none'}. `
        + 'Use those names only; someone you cannot match = "someone". Left and right are the viewer\'s. '
        + 'Answer in exactly this form, one line: PEOPLE: names left to right, or none | LEFT: doors and windows in the left third, or none | MIDDLE: the same | RIGHT: the same';
    const name = currentShotNames().get(shotId) ?? 'this shot';
    const r = await lookWithEye({ mediaKey }, `${name}'s picture`, question);
    if (!r.ok) return failed(`${name}'s picture was not checked. ${r.message}`);
    const seen = readLook(r.answer ?? '');
    if (!seen) return failed(`${name}'s picture was looked at, but the answer could not be read: ${r.answer || r.seen || 'it was empty'}`);
    const said = lookWords(seen, { people: people.map((e) => e.name), sides });
    return { ok: said.ok, looked: true, message: `${name}: ${said.words}${r.model ? ` (${r.model})` : ''}` };
}

/** The one step of a paid video send: the look's answer, shown before the video goes. Never throws, never blocks; null = the shot has
 *  no picture or no camera to compare with (nothing was looked at). */
export async function lookBeforeVideo(shotId: string): Promise<{ message: string; kind: 'info' | 'warning' | 'error' } | null> {
    const p = useProjectStore.getState().project, row = p?.shotRows.find((r) => r.id === shotId);
    if (!p || !row?.media?.imageRef || !readShot(p, shotId, useScreenplayStore.getState().document?.lines ?? [])?.start) return null;
    try {
        const c = await checkShotPicture(shotId);
        return { message: c.looked ? c.message : `${c.message} The video goes ahead without it.`, kind: c.ok ? 'info' : c.looked ? 'warning' : 'error' };
    } catch (e) {
        return { message: `The picture was not checked: ${e instanceof Error ? e.message : String(e)}. The video goes ahead without it.`, kind: 'error' };
    }
}
