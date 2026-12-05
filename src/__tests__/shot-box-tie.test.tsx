// @vitest-environment jsdom
/* LOCK (owner 2026-11-30, shot-box-tie — "Tie each box to the writer's words, not the AI's notes. The AI may re-read
   as much as it likes; it only updates what is written INSIDE the box. A box is only added/removed when the writer's
   words gain or lose a line — and the app asks first."). Live bug: adding ONE action line re-sent the whole scene, the
   model cut it differently (12 lines, not 14) → "1 new shot, 3 gone" + a new Bible card "key".
   Part 1 only the changed lines are read · Part 2 the box lives by its screenplay lines · Part 3 the name is stored ·
   Part 4 Muybridge holds the box by id. No paid call: the transport is a fake (as script-read-locks). */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/develop' }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { parseScreenplayTextToLines, type ScreenplayLine } from '@/lib/screenplay-model';
import { readIfScriptChanged, _setTechPostForTests, _setReadAskForTests, type TechPost } from '@/lib/technical-script/run';
import { linesOfShot, wordsOfLines } from '@/lib/technical-script/tech-lines';
import { CANT_FIND_WORDS, WORDS_CHANGED } from '@/lib/technical-script/apply';
import { storyboardShotName } from '@/lib/assistant-director/ad-plain-names';
import { stampShotLetters } from '@/lib/shot-letters';
import { linkPictureToSegment, type Segment } from '@/lib/segments';
import type { BinAsset, ShotRow } from '@/lib/schema';

type FakeLine = { kind: 'action'; text: string; sourceLineIds: string[]; presence: Record<string, never> };

/** The fake model. 'changing' = a DIFFERENT cut every call (odd: one line per sentence; even: two screenplay lines
 *  joined into one) and, on even calls, a "KEY" card from ANY words it was shown (context too) — the live bug.
 *  'sentence' = one technical line per sentence; 'line' = one per screenplay line. Records every call. */
let mode: 'changing' | 'sentence' | 'line' = 'sentence';
let n = 0;
const calls: Array<{ lines: string[]; context: boolean }> = [];
const sentences = (t: string) => t.match(/[^.!?]+[.!?]+/g)?.map((x) => x.trim()) ?? [t.trim()];
const fakePost: TechPost = async ({ lines, context }) => {
    n++;
    calls.push({ lines: lines.map((l) => l.text), context: !!context });
    const scenes: Array<{ sceneHeadingLineId: string; lines: FakeLine[] }> = [];
    const acts: ScreenplayLine[][] = [];
    for (const l of lines) {
        if (l.type === 'scene-heading') { scenes.push({ sceneHeadingLineId: l.id, lines: [] }); acts.push([]); }
        else if (l.type === 'action' && l.text.trim()) acts[acts.length - 1]?.push(l);
    }
    const join = mode === 'changing' && n % 2 === 0;
    acts.forEach((as, s) => {
        for (let i = 0; i < as.length; i += join ? 2 : 1) {
            const group = join ? as.slice(i, i + 2) : [as[i]];
            const texts = join || mode === 'line' ? [group.map((g) => g.text.trim()).join(' ')] : sentences(as[i].text);
            for (const text of texts) scenes[s].lines.push({ kind: 'action', text, sourceLineIds: group.map((g) => g.id), presence: {} });
        }
    });
    const shown = [...lines, ...(context ?? [])].map((l) => l.text).join(' ');
    const entities = join && /key/i.test(shown) ? [{ kind: 'prop' as const, name: 'KEY' }] : [];
    return { answer: { entities, scenes }, model: 'fake', provider: 'fake' };
};
const asked: string[] = [];
let keepIt = true;

const SCRIPT = 'INT. KITCHEN - DAY\n\nMaya pours coffee.\n\nSal flips eggs.\n\nDeke reads.\n\nINT. HALL - DAY\n\nMaya walks out.\n';
const lines = () => useScreenplayStore.getState().document!.lines;
const setLines = (l: ScreenplayLine[]) => useScreenplayStore.getState().updateLines(l);
const drop = (text: string) => setLines(lines().filter((l) => l.text.trim() !== text));
const edit = (find: string, to: string) => setLines(lines().map((l) => (l.text.trim() === find ? { ...l, text: to } : l)));
const addAfter = (find: string, text: string, id = `x-${text}`) => { const i = lines().findIndex((x) => x.text.trim() === find) + 1; setLines([...lines().slice(0, i), { id, type: 'action', text }, ...lines().slice(i)]); };
const project = () => useProjectStore.getState().project!;
const scene1 = () => [...project().scenes].sort((a, b) => a.order - b.order)[0];
const shots = () => project().shotRows.filter((r) => r.sceneId === scene1().id).sort((a, b) => a.order - b.order);
const shotOf = (action: string) => shots().find((s) => s.action === action)!;
const code = (id: string) => storyboardShotName(id, project())?.replace('Storyboard Shot ', '');
const patch = (id: string, p: Partial<ShotRow>) => useProjectStore.getState().restoreProjectFields({ shotRows: project().shotRows.map((r) => (r.id === id ? { ...r, ...p } : r)) });
const snap = () => shots().map((s) => ({ id: s.id, action: s.action, techLineIds: s.techLineIds }));

async function readOnce(text = SCRIPT) {
    useProjectStore.getState().newProject('Box');
    useScreenplayStore.getState().reset?.();
    setLines(parseScreenplayTextToLines(text));
    const r = await readIfScriptChanged();
    expect(r?.ok, r?.message).toBe(true);
    asked.length = 0;
    calls.length = 0;
}
async function readAgain() {
    const ids = new Set(shots().map((s) => s.id));
    const r = await readIfScriptChanged();
    const now = shots().map((s) => s.id);
    return { r, said: asked.splice(0), added: now.filter((id) => !ids.has(id)), gone: [...ids].filter((id) => !now.includes(id)) };
}

beforeEach(() => {
    mode = 'sentence';
    n = 0;
    keepIt = true;
    _setTechPostForTests(fakePost);
    _setReadAskForTests(async (_t, message) => { asked.push(message); return /Remove shot \w+, or keep it\?/.test(message) ? !keepIt : true; });
});
afterAll(() => { _setTechPostForTests(null); _setReadAskForTests(null); });

describe('Part 1 — only the lines the writer changed are read', () => {
    it('add one line to a 3-line scene (a model that cuts differently every call) → exactly 1 new shot, the rest untouched, no new card', async () => {
        mode = 'changing';
        await readOnce('INT. KITCHEN - DAY\n\nMaya pours coffee.\n\nSal hides the key.\n\nDeke reads.\n');
        const before = snap();
        const cards = project().bibleEntities.map((e) => e.name).sort();
        expect(before).toHaveLength(3);
        addAfter('Deke reads.', 'June leaves.');
        const { r, said, added, gone } = await readAgain();
        expect(r?.ok, r?.message).toBe(true);
        // the model was sent ONLY the heading + the new line (the scene came as read-only context)
        expect(calls).toHaveLength(1);
        expect(calls[0].lines).toEqual(['INT. KITCHEN - DAY', 'June leaves.']);
        expect(calls[0].context).toBe(true);
        expect(said).toEqual(['Scene 1 · new line “June leaves.” → new shot 1D, after 1C']);
        expect({ added: added.length, gone: gone.length }).toEqual({ added: 1, gone: 0 });
        expect(snap().filter((s) => !added.includes(s.id))).toEqual(before);
        expect(shotOf('June leaves.')).toBeTruthy();
        expect(project().bibleEntities.map((e) => e.name).sort()).toEqual(cards);
    });

    it('a deleted line or a pasted line (same words, new id) calls no model at all', async () => {
        await readOnce();
        const sal = shotOf('Sal flips eggs.').id;
        drop('Sal flips eggs.');
        addAfter('Deke reads.', 'Sal flips eggs.', 'pasted');
        const { said, added, gone } = await readAgain();
        expect(calls).toHaveLength(0);
        expect(said).toEqual([]);
        expect({ added, gone }).toEqual({ added: [], gone: [] });
        // the box followed its line
        expect(project().shotRows.find((s) => s.id === sal)!.sourceLineIds).toEqual(['pasted']);
    });
});

describe('Part 2 — the box lives by the writer\'s lines (the owner\'s table)', () => {
    it('edits some words of a line → the box stays (same id), its words refresh, no flag', async () => {
        await readOnce();
        const sal = shotOf('Sal flips eggs.').id;
        edit('Sal flips eggs.', 'Sal flips two eggs.');
        const { said, added, gone } = await readAgain();
        expect(said).toEqual(['Scene 1 · line changed “Sal flips two eggs.” → shot 1B is updated']);
        expect({ added, gone }).toEqual({ added: [], gone: [] });
        const box = project().shotRows.find((s) => s.id === sal)!;
        expect(box.action).toBe('Sal flips two eggs.');
        expect(box.screenplaySyncStatus).not.toBe('needs_review');
    });

    it('rewrites a line completely under a box with a picture → the box stays, flagged "its words changed"', async () => {
        await readOnce();
        const sal = shotOf('Sal flips eggs.').id;
        patch(sal, { media: { imageRef: 'media:pic-1' } as ShotRow['media'] });
        edit('Sal flips eggs.', 'The kettle screams.');
        const { added, gone } = await readAgain();
        expect({ added, gone }).toEqual({ added: [], gone: [] });
        const box = project().shotRows.find((s) => s.id === sal)!;
        expect(box.screenplaySyncStatus).toBe('needs_review');
        expect(box.reviewNote).toBe(WORDS_CHANGED);
        expect(box.media?.imageRef).toBe('media:pic-1');
    });

    it('deletes the line, the box has NO work → the box goes', async () => {
        await readOnce();
        const sal = shotOf('Sal flips eggs.').id;
        drop('Sal flips eggs.');
        const { said, gone } = await readAgain();
        expect(said).toEqual(['Scene 1 · line deleted “Sal flips eggs.” → shot 1B is removed (nothing was made for it yet)']);
        expect(gone).toEqual([sal]);
    });

    for (const keep of [true, false]) {
        it(`deletes the line, the box HAS work → asked per box; ${keep ? 'Keep = stays, "can\'t find its words"' : 'Remove = the row goes, its takes stay in the Bin'}`, async () => {
            await readOnce();
            const sal = shotOf('Sal flips eggs.').id;
            expect(code(sal)).toBe('1B');
            patch(sal, { media: { imageRef: 'media:pic-1', videoRef: 'media:vid-1' } as ShotRow['media'] });
            const bin: BinAsset[] = [{ id: 'b1', mediaKey: 'media:pic-1', type: 'image', usedOnTimeline: false } as BinAsset, { id: 'b2', mediaKey: 'media:vid-1', type: 'video', usedOnTimeline: false } as BinAsset];
            useProjectStore.getState().restoreProjectFields({ binAssets: bin });
            keepIt = keep;
            drop('Sal flips eggs.');
            const { said } = await readAgain();
            expect(said).toEqual([
                'Scene 1 · line deleted “Sal flips eggs.” → 1B has a picture and a video: you choose next to keep or remove it',
                'The line for 1B was deleted. 1B has a picture and a video. Remove shot 1B, or keep it?',
            ]);
            const box = project().shotRows.find((s) => s.id === sal);
            if (keep) {
                expect(box?.screenplaySyncStatus).toBe('needs_review');
                expect(box?.reviewNote).toBe(CANT_FIND_WORDS);
                expect(code(sal)).toBe('1B');
            } else expect(box).toBeUndefined();
            expect(project().binAssets?.map((b) => b.id)).toEqual(['b1', 'b2']); // takes are never deleted
        });
    }

    it('moves a line (cut + paste, new id, same words) → the box follows it; nothing added or gone', async () => {
        await readOnce();
        const before = snap();
        const maya = shotOf('Maya pours coffee.').id;
        drop('Maya pours coffee.');
        addAfter('Deke reads.', 'Maya pours coffee.', 'moved-maya');
        const { added, gone } = await readAgain();
        expect({ added, gone }).toEqual({ added: [], gone: [] });
        expect(project().shotRows.find((s) => s.id === maya)!.sourceLineIds).toEqual(['moved-maya']);
        expect(snap().map((s) => s.id).sort()).toEqual(before.map((s) => s.id).sort());
    });

    it('adds a line → a new box, only after the question\'s OK', async () => {
        await readOnce();
        addAfter('Maya pours coffee.', 'Sal sneezes.');
        const { said, added } = await readAgain();
        expect(said).toEqual(['Scene 1 · new line “Sal sneezes.” → new shot 1D, after 1A']);
        expect(added).toHaveLength(1);
        expect(project().shotRows.find((s) => s.id === added[0])!.action).toBe('Sal sneezes.');
    });

    it('one line → several boxes (coverage): an edit keeps both; a model that now cuts it as ONE line still keeps both', async () => {
        await readOnce('INT. KITCHEN - DAY\n\nMaya pours coffee.\n\nSal flips eggs. He burns them.\n');
        const two = [shotOf('Sal flips eggs.').id, shotOf('He burns them.').id];
        edit('Sal flips eggs. He burns them.', 'Sal flips eggs. He burns them all.');
        let r = await readAgain();
        expect({ added: r.added, gone: r.gone }).toEqual({ added: [], gone: [] });
        expect(project().shotRows.find((s) => s.id === two[1])!.action).toBe('He burns them all.');
        mode = 'line';
        edit('Sal flips eggs. He burns them all.', 'Sal flips eggs. He burns them all again.');
        r = await readAgain();
        expect({ added: r.added, gone: r.gone }).toEqual({ added: [], gone: [] });
        for (const id of two) expect(linesOfShot(project().shotRows.find((s) => s.id === id)!)).toHaveLength(1);
    });

    it('one box → several lines: an edit of one of them keeps the box on both', async () => {
        await readOnce();
        const maya = shotOf('Maya pours coffee.');
        const sal = shotOf('Sal flips eggs.');
        const tls = scene1().techLines!.filter((t) => [...linesOfShot(maya), ...linesOfShot(sal)].includes(t.id));
        useProjectStore.getState().restoreProjectFields({
            shotRows: project().shotRows.filter((r) => r.id !== sal.id).map((r) => (r.id === maya.id ? { ...r, techLineIds: tls.map((t) => t.id), techLineId: tls[0].id, sourceLineIds: tls.flatMap((t) => t.sourceLineIds), action: wordsOfLines(tls) } : r)),
        });
        edit('Sal flips eggs.', 'Sal flips two eggs.');
        const { added, gone } = await readAgain();
        expect({ added, gone }).toEqual({ added: [], gone: [] });
        const box = project().shotRows.find((s) => s.id === maya.id)!;
        expect(linesOfShot(box)).toHaveLength(2);
        expect(box.action).toBe('Maya pours coffee. · Sal flips two eggs.');
    });
});

describe('Part 3 — the name is stored in the box', () => {
    const fresh = () => {
        useProjectStore.getState().newProject('Names');
        const sc = useProjectStore.getState().addScene('INT. KITCHEN - DAY');
        const ids = ['One', 'Two', 'Three'].map((a) => useProjectStore.getState().addShotRow(sc.id, a).id);
        return { sc, ids };
    };
    it('delete 1B → 1C stays 1C', () => {
        const { ids } = fresh();
        expect(ids.map(code)).toEqual(['1A', '1B', '1C']);
        useProjectStore.getState().deleteShotRow(ids[1]);
        expect([code(ids[0]), code(ids[2])]).toEqual(['1A', '1C']);
    });
    it('add a shot before 1A → 1A stays 1A (the new one takes the next free letter)', () => {
        const { sc, ids } = fresh();
        const first = useProjectStore.getState().insertShotRowAt(sc.id, 0, 'Zero');
        expect(ids.map(code)).toEqual(['1A', '1B', '1C']);
        expect(code(first.id)).toBe('1D');
    });
    it('an old project (no stored letters) stores the letters it shows today', () => {
        const rows = [2, 0, 1].map((o) => ({ id: `r${o}`, sceneId: 's', order: o })) as ShotRow[];
        expect(stampShotLetters(rows).map((r) => [r.id, r.shotLetter])).toEqual([['r2', 'C'], ['r0', 'A'], ['r1', 'B']]);
        const stamped = stampShotLetters(rows);
        expect(stampShotLetters(stamped)).toBe(stamped); // nothing to do = the same array
    });
});

describe('Part 4 — Muybridge holds the box by id', () => {
    it('wiring a storyboard picture onto a shot stores the storyboard shot id', () => {
        const seg = { id: 'seg-1', updatedAt: 0 } as Segment;
        expect(linkPictureToSegment(seg, { id: 'pic', key: 'media:k', rowId: 'row-1' }).shotRowId).toBe('row-1');
        expect(linkPictureToSegment(seg, { id: 'pic', key: 'media:k' }).shotRowId).toBeUndefined();
    });
    it('"Animate → Video" from a storyboard card stores the storyboard shot id at creation', () => {
        const src = readFileSync(resolve(__dirname, '../components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');
        expect(src).toMatch(/const seg = draftSegment\(\{ job: 'image-to-video' \}\);\s+seg\.prompt = seedPrompt;\s+if \(srcShotId\) seg\.shotRowId = srcShotId;/);
    });
    it('the AD\'s placeNewShot (makeSegment / addShot / sendShotsToTimeline) stores it', () => {
        const src = readFileSync(resolve(__dirname, '../lib/assistant-director/ad-muybridge-tools.ts'), 'utf8');
        expect(src).toMatch(/update\(segmentId, \{ shotRowId: row\.id \}\)/);
    });
});
