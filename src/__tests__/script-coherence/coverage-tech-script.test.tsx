// @vitest-environment jsdom
/* LOCK (owner 2026-11-16, Step 3 of "Script → Coverage → Storyboard"): Coverage shows the TECHNICAL SCRIPT (the
   numbered lines Step 2's read made), not the screenplay, and shots are built ON TOP of whole lines.
   The stand-in script goes through the real import + the recorded AI answer (no paid call), then the page and the
   SAME actions the AD calls are driven here. */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = {
        getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
        setItem: (k: string, v: string) => { mem.set(k, String(v)); },
        removeItem: (k: string) => { mem.delete(k); },
        clear: () => mem.clear(),
        key: (i: number) => Array.from(mem.keys())[i] ?? null,
        get length() { return mem.size; },
    };
});
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
vi.mock('@/lib/studio-bridge', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge')>()),
    route: async () => {
        const { shelfRoute } = await import('./shelf');
        shelfRoute.calls++;
        if (shelfRoute.answer === null) throw new Error('no recorded answer for this script');
        return { provider: 'fal-llm', cost: 0, metadata: { text: shelfRoute.answer, model: 'recorded-fixture', inputTokens: 1, outputTokens: 1 } };
    },
}));
vi.mock('@/lib/usage-recorder', async (orig) => ({ ...(await orig<typeof import('@/lib/usage-recorder')>()), recordTextUsage: () => Promise.resolve() }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { importOnShelf, fixture, techFixtureOf, shelfRoute } from './shelf';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import {
    addInsertOnLine, editTechLine, joinTechLineWithNext, mergeShotWithNext, newShotOverLines, removeTechLine, rereadScene,
    setWhoIsOnLine, splitShotAtLine, splitTechLine, techLineIdsOf,
} from '@/components/coverage/tech-line-actions';
import { techLinesFromDom } from '@/components/coverage/script-selection';
import { keepIds, linesOfShot, presenceStrip, splitAtSentence, techNumbers } from '@/lib/technical-script/tech-lines';
import { rebuildShotsFromTechLines } from '@/lib/technical-script/apply';
import { undoCoverage, __resetCoverageUndo } from '@/lib/undo/coverage-undo';
import { createShotRow, type Scene, type TechLine } from '@/lib/schema';
import { sceneScripts } from '@/lib/coverage/lining';

const SCRIPT = 'standin-quarter.fountain';
const P = () => useProjectStore.getState().project!;
const scenes = () => [...P().scenes].filter((s) => !s.loose).sort((a, b) => a.order - b.order);
const tl = (sceneId: string) => P().scenes.find((s) => s.id === sceneId)!.techLines!;
const rowsOf = (sceneId: string) => P().shotRows.filter((r) => r.sceneId === sceneId);
const onLine = (sceneId: string, id: string) => rowsOf(sceneId).filter((r) => linesOfShot(r).includes(id));
const nth = (sceneId: string, n: number) => [...techNumbers(tl(sceneId))].find(([, k]) => k === n)![0];

const html = (sceneId: string) => renderToStaticMarkup(
    <CoverageWorkspace initialSceneId={sceneId} project={P()} lines={useScreenplayStore.getState().document?.lines ?? []}
        isHydrated hoveredShotId={null} shotSpans={new Map()} />,
);

let s1: string, s2: string;
beforeEach(async () => {
    __resetCoverageUndo();
    await importOnShelf(fixture(SCRIPT), SCRIPT);
    [s1, s2] = scenes().map((s) => s.id);
});

describe('the page shows the technical script', () => {
    it('numbered lines, no character description, the divider unnumbered, the speaker named', () => {
        const h = html(s1);
        expect(h).toContain('data-tech-script');
        expect(h).toContain('She pours a glass of red wine while looking at her graduation photo.');
        expect(h).not.toContain('Elegant.');                         // Maria's intro lives on her card, not on Coverage
        expect(h).not.toContain('Lipstick slightly smudged');
        const nums = [...h.matchAll(/data-tech-line="(\d+)"/g)].map((m) => Number(m[1]));
        expect(nums).toEqual(Array.from({ length: nums.length }, (_, i) => i + 1));
        expect(nums.length).toBe(tl(s1).filter((t) => t.kind !== 'divider').length);
        expect(h).toMatch(/data-tech-divider=""[^>]*>[\s\S]*?EPISODE 1:/);
        expect(h).toMatch(/class="spe-tech-speaker"[^>]*>Lucia</);   // the Bible name (shown in caps), a link to the card
        expect(h).toContain('Here: Maria · Daniel: in the photo');   // the strip only where presence changes
        expect(h).toContain('Lucia enters');
        expect((h.match(/data-tech-who=""/g) ?? []).length).toBeLessThan(nums.length);
        expect(h).not.toMatch(/<textarea|<input|contenteditable="true"/i); // read-only until a double-click
        // every shot draws its coverage line down its lines
        for (const r of rowsOf(s1)) expect(h).toContain(`data-tech-shot="${r.id}"`);
        expect(h).not.toContain("This scene hasn&#x27;t been read yet.");
    });

    it('Step 3b layout: a fixed number column + hanging indent on every numbered line; readable sizes (no 10px)', async () => {
        const h = html(s1);
        const numbered = (h.match(/data-tech-line="\d+"/g) ?? []).length;
        expect(numbered).toBeGreaterThan(0);
        expect((h.match(/class="spe-line spe-tech-line spe-tech-hang[^"]*"/g) ?? []).length).toBe(numbered);
        expect((h.match(/class="spe-tech-num"/g) ?? []).length).toBe(numbered);
        const { readFileSync } = await import('node:fs');
        const css = readFileSync('src/styles/screenplay.css', 'utf8');
        const rule = (sel: string) => new RegExp(`\\[data-coverage-page\\] \\.${sel} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
        expect(rule('spe-tech-hang')).toMatch(/padding-left: 36px; text-indent: -36px/);
        expect(rule('spe-tech-num')).toMatch(/width: 36px[\s\S]*font-size: 12px/);
        expect(rule('spe-tech-who')).toMatch(/text-indent: 0[\s\S]*font-size: 12px[\s\S]*muted-foreground/);
    });
    it('an unread scene keeps the real script + "This scene hasn\'t been read yet." + Read the script', () => {
        useProjectStore.getState().updateScene(s2, { techLines: undefined });
        const h = html(s2);
        expect(h).toContain('data-tech-unread');
        expect(h).toContain('This scene hasn&#x27;t been read yet.');
        expect(h).toContain('Read the script');
        expect(h).toContain('spe-line spe-line--dialogue');          // the screenplay, as before
        expect(h).not.toContain('data-tech-script');
    });
});

describe('shots on top of lines (the same actions as the AD)', () => {
    it('new shot over lines 2–4 = ONE shot with all three line ids; an insert on line 2 = a second shot there', () => {
        const ids = techLineIdsOf(s1, '2-4');
        expect(ids).toEqual([nth(s1, 2), nth(s1, 3), nth(s1, 4)]);
        const before = rowsOf(s1).length;
        const { shot } = newShotOverLines(s1, ids);
        expect(linesOfShot(shot)).toEqual(ids);
        expect(shot.techLineId).toBe(ids[0]);
        expect(shot.characterIds).not.toContain(P().bibleEntities.find((e) => e.name.toUpperCase() === 'DANIEL')?.id);
        const ins = addInsertOnLine(s1, ids[0]);
        expect(ins.shot.shotFraming).toBe('INS');
        expect(onLine(s1, ids[0]).length).toBe(3);                   // its read shot + the sequence + the insert
        expect(rowsOf(s1).length).toBe(before + 2);
        // the insert sits after the other shots of its line (script order)
        const order = rowsOf(s1).sort((a, b) => a.order - b.order).map((r) => r.id);
        expect(order.indexOf(ins.shot.id)).toBeGreaterThan(order.indexOf(shot.id));
    });

    it('a selection snaps to WHOLE lines (never inside a line)', () => {
        const lines = tl(s1);
        document.body.innerHTML = lines.map((t) => `<div data-line-id="${t.id}"><span class="spe-line-text">${t.text}</span></div>`).join('');
        const text = (id: string) => document.querySelector(`[data-line-id="${id}"] .spe-line-text`)!.firstChild!;
        const a = nth(s1, 2), b = nth(s1, 4), c = nth(s1, 5);
        const r = document.createRange();
        r.setStart(text(a), 5); r.setEnd(text(b), 3);               // mid-word to mid-word
        const sel = window.getSelection()!; sel.removeAllRanges(); sel.addRange(r);
        expect(techLinesFromDom(sel, lines)).toEqual([a, nth(s1, 3), b]);
        r.setEnd(text(c), 0);                                        // a drag ending at the very start of line 5
        sel.removeAllRanges(); sel.addRange(r);
        expect(techLinesFromDom(sel, lines)).toEqual([a, nth(s1, 3), b]);
        const dividerId = lines.find((t) => t.kind === 'divider')!.id;
        r.setStart(document.querySelector(`[data-line-id="${dividerId}"] .spe-line-text`)!.firstChild!, 0);
        sel.removeAllRanges(); sel.addRange(r);
        expect(techLinesFromDom(sel, lines)[0]).toBe(nth(s1, 1)); // the divider is never part of a shot
    });

    it('merge with next / split at a line keep ids; a split only at a line boundary', () => {
        const [l2, l3, l4] = techLineIdsOf(s1, '2-4');
        const a = onLine(s1, l2)[0], b = onLine(s1, l3)[0];
        const merged = mergeShotWithNext(a.id);
        expect(merged.shot.id).toBe(a.id);
        expect(linesOfShot(merged.shot)).toEqual([l2, l3]);
        expect(P().shotRows.some((r) => r.id === b.id)).toBe(false);
        expect(() => splitShotAtLine(a.id, l2)).toThrow(/starts on that line/);
        expect(() => splitShotAtLine(a.id, l4)).toThrow(/does not cover/);
        const sp = splitShotAtLine(a.id, l3);
        expect(linesOfShot(sp.first)).toEqual([l2]);
        expect(linesOfShot(sp.second)).toEqual([l3]);
        expect(undoCoverage().ok).toBe(true);                        // ONE Ctrl+Z per action
        expect(linesOfShot(P().shotRows.find((r) => r.id === a.id)!)).toEqual([l2, l3]);
    });
});

describe('two doors: the AD tools call the same actions and read back by id', () => {
    it('newShotOverLines / addInsertOnLine / editTechLine / setWhoIsOnLine run and confirm; removeTechLine asks first', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const { confirmChange } = await import('@/lib/assistant-director/ad-change-check');
        const { getADTool } = await import('@/lib/assistant-director/ad-tools');
        const run = async (tool: string, args: Record<string, unknown>) => {
            const r = await getADTool(tool)!.run(args);
            expect(r.ok, r.message).toBe(true);
            const v = await confirmChange(tool, args, r);
            expect(v.ok, v.message).toBe(true);
            return r;
        };
        const read = await executeADTool({ tool: 'readTechScript', args: { scene: '1' } });
        expect(read.status).toBe('done');
        const made = await run('newShotOverLines', { scene: '1', lines: '2-4' });
        expect(linesOfShot(P().shotRows.find((r) => r.id === (made.data as any).shotId)!)).toEqual(techLineIdsOf(s1, '2-4'));
        await run('addInsertOnLine', { scene: '1', line: '2' });
        await run('editTechLine', { scene: '1', line: '1', text: 'She pours a glass of red wine.' });
        await run('setWhoIsOnLine', { scene: '1', line: '1', person: 'Daniel', state: 'not here' });
        const rm = await executeADTool({ tool: 'removeTechLine', args: { scene: '1', line: '3' } });
        expect(rm.status).toBe('needs-approval');
        expect(tl(s1).some((t) => t.id === nth(s1, 3))).toBe(true);
    });
});

describe('editing lines keeps shots attached by id', () => {
    it('edit / split / join / who\'s here / remove — shot ids stay, nothing is deleted', () => {
        const l1 = nth(s1, 1), l2 = nth(s1, 2);
        const seq = newShotOverLines(s1, [l1]).shot;
        const read = onLine(s1, l1).find((r) => r.id !== seq.id)!;
        // edit: the read shot's words follow its line; ONE undo puts both back
        editTechLine(s1, l1, 'She pours red wine. She looks at her graduation photo.');
        expect(tl(s1).find((t) => t.id === l1)!.text).toBe('She pours red wine. She looks at her graduation photo.');
        expect(P().shotRows.find((r) => r.id === read.id)!.action).toBe('She pours red wine. She looks at her graduation photo.');
        // split only at a sentence end
        expect(() => splitTechLine(s1, l1, 5)).toThrow(/sentence ends/);
        const { second } = splitTechLine(s1, l1, 'She pours red wine. '.length);
        expect(second.text).toBe('She looks at her graduation photo.');
        for (const id of [seq.id, read.id]) expect(linesOfShot(P().shotRows.find((r) => r.id === id)!)).toEqual([l1, second.id]);
        // join back: both halves' shots cover the joined line; the second id is gone
        joinTechLineWithNext(s1, l1);
        expect(tl(s1).some((t) => t.id === second.id)).toBe(false);
        expect(linesOfShot(P().shotRows.find((r) => r.id === seq.id)!)).toEqual([l1]);
        // who's here: Daniel present → the read shot's cast follows (it was the lines' own)
        const daniel = P().bibleEntities.find((e) => e.type === 'character' && e.name.toUpperCase() === 'DANIEL')!;
        setWhoIsOnLine(s1, l1, daniel.id, 'present');
        expect(P().shotRows.find((r) => r.id === read.id)!.characterIds).toContain(daniel.id);
        setWhoIsOnLine(s1, l1, daniel.id, 'photo');
        expect(P().shotRows.find((r) => r.id === read.id)!.characterIds).not.toContain(daniel.id);
        // remove line 1: its shots move to the neighbour line — never deleted
        const ids = onLine(s1, l1).map((r) => r.id);
        removeTechLine(s1, l1);
        for (const id of ids) expect(linesOfShot(P().shotRows.find((r) => r.id === id)!)).toEqual([l2]);
        undoCoverage();
        expect(tl(s1).some((t) => t.id === l1)).toBe(true);
    });

    it('the user\'s own words and cast are kept when the line changes', () => {
        const l1 = nth(s1, 1);
        const r = onLine(s1, l1)[0];
        useProjectStore.getState().updateShotRow(r.id, { action: 'My own words', characterIds: ['someone'] });
        editTechLine(s1, l1, 'She pours a glass of red wine.');
        const after = P().shotRows.find((x) => x.id === r.id)!;
        expect(after.action).toBe('My own words');
        expect(after.characterIds).toEqual(['someone']);
    });
});

describe('the screenplay changed after the read → re-read this scene (ids kept)', () => {
    /** The recorded answer for scene 2 alone: its labels counted from the scene's heading (what the server sends). */
    const sceneTwoAnswer = (edit: (lines: any[]) => void) => {
        const all = JSON.parse(techFixtureOf(SCRIPT)!);
        const doc = useScreenplayStore.getState().document!.lines;
        const first = sceneScripts(scenes(), doc).find((x) => x.sceneId === s2)!.lines[0].id;
        const head = doc.findIndex((l) => l.id === first);           // the heading's place = what the server labels L1
        const shift = (lab: string) => `L${Number(lab.slice(1)) - head}`;
        const sc = all.scenes[1];
        const lines = sc.lines.filter((l: any) => l.kind !== 'divider' || Number(l.sourceLineIds[0].slice(1)) > head + 1)
            .map((l: any) => ({ ...l, sourceLineIds: l.sourceLineIds.map(shift) }));
        edit(lines);
        return JSON.stringify({ entities: all.entities, scenes: [{ sceneHeadingLineId: shift(sc.sceneHeadingLineId), lines }] });
    };

    it('banner when a source line changes; the re-read keeps matching shot ids and the user\'s sequence', async () => {
        expect(html(s2)).not.toContain('data-tech-changed');
        const buzz = tl(s2).find((t) => t.text === "Maria's phone buzzes.")!;
        const [youKnew, why, because] = techLineIdsOf(s2, '1-3');
        const seq = newShotOverLines(s2, [youKnew, why, because]).shot;
        const st = useScreenplayStore.getState();
        const doc = st.document!;
        const src = doc.lines.find((l) => l.id === buzz.sourceLineIds[0])!;
        useScreenplayStore.setState({ document: { ...doc, lines: doc.lines.map((l) => (l.id === src.id ? { ...l, text: l.text.replace("Maria's phone buzzes.", "Maria's phone buzzes twice.") } : l)) } });
        const h = html(s2);
        expect(h).toContain('data-tech-changed');
        expect(h).toContain('The script changed here since it was read.');
        expect(h).toContain('Re-read this scene');
        expect(html(s1)).not.toContain('data-tech-changed');        // only the changed scene says so

        const idsBefore = tl(s2).map((t) => t.id);
        const shotsBefore = rowsOf(s2).map((r) => r.id).sort();
        const s1Lines = JSON.stringify(tl(s1));
        shelfRoute.calls = 0;
        shelfRoute.answer = sceneTwoAnswer((lines) => { lines.find((l: any) => l.text === "Maria's phone buzzes.").text = "Maria's phone buzzes twice."; });
        const out = await rereadScene(s2);
        expect(out.ok, out.message).toBe(true);
        expect(shelfRoute.calls).toBe(1);                            // ONE call, that scene only
        expect(tl(s2).map((t) => t.id)).toEqual(idsBefore);          // every line kept its id (the changed one by place)
        expect(tl(s2).find((t) => t.id === buzz.id)!.text).toBe("Maria's phone buzzes twice.");
        expect(rowsOf(s2).map((r) => r.id).sort()).toEqual(shotsBefore); // no shot lost, none added
        expect(linesOfShot(P().shotRows.find((r) => r.id === seq.id)!)).toEqual([youKnew, why, because]);
        expect(JSON.stringify(tl(s1))).toBe(s1Lines);                // the other scene untouched
        expect(html(s2)).not.toContain('data-tech-changed');
    });
});

describe('pure rules', () => {
    const line = (id: string, text: string, kind: TechLine['kind'] = 'action'): TechLine => ({ id, kind, text, sourceLineIds: ['x'], presence: {} });

    it('keepIds: words first, then place inside the changed area; a vanished line hands its shots to the nearest kept line', () => {
        const old = [line('a', 'One.'), line('b', 'Two.'), line('c', 'Three.'), line('d', 'Four.')];
        const k = keepIds(old, [{ kind: 'action', text: 'One.' }, { kind: 'action', text: 'Two, rewritten.' }, { kind: 'action', text: 'Four.' }]);
        expect(k.ids).toEqual(['a', 'b', 'd']);
        expect(k.moved.get('c')).toBe('b');
    });

    it('a shot WITH THE USER\'S WORK on a vanished line moves to the nearest line, marked "check this shot" — never deleted', () => {
        const scene = { id: 's', heading: 'INT. ROOM - DAY', techLines: [line('a', 'One.'), line('d', 'Four.')] } as unknown as Scene;
        // read-gone-shot-dup: a MACHINE shot on a vanished line goes (read-gone-shot-dup.test.tsx)
        const shot = createShotRow('s', 0, 'Three.', { id: 'sh', techLineId: 'c', techLineIds: ['c'], notes: 'my note' });
        const keep = createShotRow('s', 1, 'One.', { id: 'k', techLineIds: ['a'] });
        const out = rebuildShotsFromTechLines({ scenes: [scene], shotRows: [shot, keep], bibleEntities: [] }, ['s'], [],
            new Map([['s', { before: [line('a', 'One.'), line('c', 'Three.'), line('d', 'Four.')], moved: new Map([['c', 'a']]) }]]));
        const moved = out.shotRows.find((r) => r.id === 'sh')!;
        expect(linesOfShot(moved)).toEqual(['a']);
        expect(moved.screenplaySyncStatus).toBe('needs_review');
        expect(out.shotRows.some((r) => linesOfShot(r).includes('d'))).toBe(true); // every line covered
    });

    it('split only at a sentence end; presence strip only on change', () => {
        expect(splitAtSentence('He runs. She waits.', 9)).toEqual({ ok: true, parts: ['He runs.', 'She waits.'] });
        expect(splitAtSentence('He runs fast.', 4).ok).toBe(false);
        const a = { ...line('a', 'x'), presence: { m: 'present' as const } };
        const b = { ...line('b', 'y'), presence: { m: 'present' as const } };
        const c = { ...line('c', 'z'), presence: { m: 'present' as const, j: 'photo' as const } };
        const nm = (id: string) => (id === 'm' ? 'Maria' : 'Josh');
        expect(presenceStrip(null, a, nm)).toBe('Here: Maria');
        expect(presenceStrip(a, b, nm)).toBeNull();
        expect(presenceStrip(b, c, nm)).toBe('Josh: in the photo');
    });
});
