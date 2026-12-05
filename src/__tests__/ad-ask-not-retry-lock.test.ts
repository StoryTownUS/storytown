// @vitest-environment jsdom
/* ad-ask-not-retry LOCK (owner, 2026-12-01 — AD failure study 2, fixes 1–3). Real cases from the owner's Run map:
   1. "Make the picture for the Large Glorious Symphony Hall card." → makeBiblePicture {card:"wand"} refused "Which card?"
      3× (the brain HAD named wand); a question about the diner → seeShotInRoom {shot:"1A"} 3×. Now: the stop says the pick
      was the brain's and gives ONE question; after an ask-director stop the same tool never runs again in that message.
   2. makeBiblePicture's success said "Still to do: CONDUCTOR, CELLIST…" (an order) → the next paid card; turn 121 made
      shot 1A's picture twice (paid twice). Now: no to-do list in a tool message; a second identical paid make is refused.
   3. The Storyboard shot is `shot` / `shotId` / `shots` / `shotIds` across tools → every tool takes both spellings.
   Everything stubbed: no network, no paid call. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import type { ADTool } from '@/lib/assistant-director/ad-types';

const { fakeRun, FAKE } = vi.hoisted(() => {
    const fakeRun = vi.fn(async (args: Record<string, unknown>) => ({ ok: true, message: 'Done.', data: { shotId: String(args.shotId ?? 'sr-a') } }));
    const FAKE = {
        key: 'zzPaidShotMake', area: 'storyboard', label: "Make a shot's picture", description: 'test only', classification: 'costly',
        params: [{ id: 'shot', type: 'string', required: false, description: '' }, { id: 'shotId', type: 'string', required: false, description: '' }],
        run: fakeRun,
    } as unknown as ADTool;
    return { fakeRun, FAKE };
});
vi.mock('@/lib/assistant-director/ad-tools', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-tools')>();
    return { ...real, AD_TOOLS: [...real.AD_TOOLS, FAKE], getADTool: (k: string) => (k === FAKE.key ? FAKE : real.getADTool(k)) };
});
vi.mock('@/lib/assistant-director/ad-executor', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-executor')>();
    return { ...real, executeADTool: vi.fn(real.executeADTool) };
});
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-recorder')>();
    return { ...real, recordAD: vi.fn(() => null) };
});

import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { createProject, createScene, createShotRow } from '@/lib/schema';
import { groundTarget, candidatesOf, type LookupWorld } from '@/lib/assistant-director/ad-lookup';
import { askDirectorSay, NEXT_MOVE } from '@/lib/assistant-director/ad-errors';
import { checkArgNames, executeADTool, asksForMore, SHOT_PAIRS } from '@/lib/assistant-director/ad-executor';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { runADLoop, type ADLoopTurn, type ADLoopIO } from '@/lib/assistant-director/ad-loop';
import { beginADRun, endADRun, adStopRequested } from '@/lib/assistant-director/ad-stop';
import { beginADMove } from '@/lib/undo/ad-step-undo';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { checkGrounded } from '@/lib/assistant-director/ad-honesty-grounded';

const block = (tool: string, args: Record<string, unknown> = {}) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
const talk = (latest: string) => ({ latest, recent: '', recentAD: '', onScreen: [] });

function shotWorld(): LookupWorld {
    const p = createProject('Diner');
    const sc = createScene('INT. DINER - NIGHT', 0); sc.id = 'sc1';
    p.scenes = [sc];
    p.shotRows = ['a', 'b', 'c'].map((k, i) => createShotRow('sc1', i, `Beat ${k}.`, { id: `sr-${k}` }));
    return { project: p, segments: [], timeline: null, canvas: [], scenes: [] } as unknown as LookupWorld;
}
const bibleWorld = (): LookupWorld => ({
    project: { scenes: [], shotRows: [], bibleEntities: [
        { id: 'b-hall', name: 'Large Glorious Symphony Hall', type: 'location' },
        { id: 'b-wand', name: 'wand', type: 'prop' },
        { id: 'b-cond', name: 'CONDUCTOR', type: 'character' },
    ] }, segments: [], timeline: null, canvas: [], scenes: [],
} as unknown as LookupWorld);

describe('FIX 1a — a brain-picked target gets "the director asked for X, not Y" + ONE question', () => {
    it('Symphony Hall card asked, wand picked → names both, asks about wand, nothing made', () => {
        const w = bibleWorld();
        const wand = candidatesOf('bible-card', w)!.find((c) => c.id === 'b-wand')!;
        const g = groundTarget('bible-card', wand, w, talk('Make the picture for the Large Glorious Symphony Hall card.'), "Make a Bible card's picture")!;
        expect(g.grounded).toBe('asked');
        expect(g.stop).toMatch(/^Ask the director first: the director asked for Large Glorious Symphony Hall \([^)]+\) — not wand \(prop\)\./);
        expect(g.stop).toMatch(/Ask: "Do you want “Make a Bible card's picture” for wand \(prop\) too\?" and wait\. Nothing was changed\.$/);
        expect(g.stop).not.toMatch(/didn't say which/);
        expect(askDirectorSay(g.stop!)).toBe("Do you want “Make a Bible card's picture” for wand (prop) too?");
    });
    it('a question about the diner, shot 1A picked → "named no shot — your own pick"', () => {
        const w = shotWorld();
        const a = candidatesOf('storyboard-shot', w)!.find((c) => c.id === 'sr-a')!;
        const g = groundTarget('storyboard-shot', a, w, talk('What does the diner look like from the counter?'), 'See a shot inside the 3D set')!;
        expect(g.stop).toMatch(/^Ask the director first: the director's message named no shot — .*1A was your own pick\. Ask: "Do you want “See a shot inside the 3D set” for .*1A\?" and wait\./);
    });
    it('the truly vague ask ("move the shot") keeps "Which shot? The shots are …"', () => {
        const w = shotWorld();
        const a = candidatesOf('storyboard-shot', w)!.find((c) => c.id === 'sr-a')!;
        expect(groundTarget('storyboard-shot', a, w, talk('Move the shot one second later'))!.stop).toMatch(/^Ask the director: Which shot\? .*The shots are: /);
    });
    it('the NEXT_MOVE line for ask-director is unchanged in meaning (do not call again)', () => {
        expect(NEXT_MOVE['ask-director']).toMatch(/Do not call this tool again/);
    });
});

describe('FIX 1b — after an ask-director stop the same tool never runs again in that message', () => {
    beforeEach(() => { endADRun(); beginADRun(); beginADMove(); });
    it('the brain re-sends the refused call → not run; the turn ends with the question', async () => {
        const spy = vi.mocked(executeADTool);
        spy.mockClear();
        spy.mockImplementationOnce(async () => ({ status: 'error', result: {
            ok: false, message: 'Ask the director first: x. Ask: "Do you want “Move clips” for Shot 1A?" and wait. Nothing was changed.',
            say: 'Do you want “Move clips” for Shot 1A?', errorKind: 'ask-director' } }));
        const turns: ADLoopTurn[] = [{ role: 'user', content: 'please help' }];
        const replies = [block('moveClips', { clipId: 'Shot 1A', time: 1 }), block('moveClips', { clipId: 'Shot 1A', time: 1 }), 'never asked'];
        let asked = 0;
        const io: ADLoopIO = {
            askModel: async () => { const r = replies[asked++]; if (r === undefined) throw new Error('asked more than scripted'); return r; },
            addTurn: (t) => turns.push(t), getTurns: () => turns,
            onApproval: () => { throw new Error('no approval expected'); }, shouldStop: adStopRequested, wait: async () => {},
        };
        expect(await runADLoop(io)).toBe('talked');
        expect(spy).toHaveBeenCalledTimes(1); // the second identical call never reached the executor
        expect(asked).toBe(2);
        const shown = turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant');
        expect(shown.at(-1)!.content).toBe('Do you want “Move clips” for Shot 1A?');
    });
});

describe('FIX 2 — no to-do order in a tool message; one paid make per target per message', () => {
    it('no AD tool source puts an instruction-shaped to-do list in a message', () => {
        const dir = path.join(process.cwd(), 'src/lib/assistant-director');
        const SHAPES = /\b(?:Still to do|Left to do|To do|Next up|Up next|Do next|Remaining to make)\s*:/i;
        const bad = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.includes('.test.')).filter((f) => {
            const code = readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
            return SHAPES.test(code);
        });
        expect(bad).toEqual([]);
    });
    it('the honesty list check reads data.stillNeedPictures (not the message words)', () => {
        const note = 'Made the picture for wand. (2 other cards have no picture yet — only make them if the director asks.)\n{"cardId":"b","stillNeedPictures":["CONDUCTOR","CELLIST"]}';
        const c = checkGrounded('3 cards still need a picture.', [{ tool: 'makeBiblePicture', ok: true, message: note.split('\n')[0], full: note }], {} as never);
        expect(c?.reason).toMatch(/counts 3 cards, but the tool's list has 2/);
    });
    it('asksForMore: "again" / "another" / "3 takes" yes; a plain one-shot ask no', () => {
        for (const w of ['Make 1A again', 'another take of 1A', 'make 3 takes of shot 1A', 'two versions please']) expect(asksForMore(w), w).toBe(true);
        for (const w of ['Make the storyboard picture for shot 1A.', 'Make the picture for scene 2 shot 1A']) expect(asksForMore(w), w).toBe(false);
    });
    describe('turn 121 replay', () => {
        beforeEach(() => {
            (TARGET_PARAMS as Record<string, unknown>)[FAKE.key] = { shotId: 'storyboard-shot', shot: 'not-yet' };
            useProjectStore.setState({ project: (shotWorld().project as never) } as never);
            fakeRun.mockClear();
            beginADMove();
        });
        const said = (content: string) => useADConversationStore.setState({ turns: [{ role: 'user', content }], jobProjectId: null, shotFocus: null } as never);
        it('the 1A make worked (approved click) → the brain\'s second 1A make (by id) is refused, nothing spent', async () => {
            said('Make the storyboard picture for shot 1A.');
            const first = await executeADTool({ tool: FAKE.key, args: { shot: '1A' } }, { approved: true });
            expect(first.status).toBe('done');
            const second = await executeADTool({ tool: FAKE.key, args: { shotId: 'sr-a' } }, { fromModel: true });
            expect(second.status).toBe('error');
            if (second.status === 'error') {
                expect(second.result.errorKind).toBe('ask-director');
                expect(second.result.message).toMatch(/already worked in this request\. Ask: "Do you want another take of .*1A\?" and wait\. Nothing was spent\./);
            }
            expect(fakeRun).toHaveBeenCalledTimes(1);
        });
        it('the director asked for another take → the second make is not refused by this guard', async () => {
            said('Make shot 1A again, another take.');
            await executeADTool({ tool: FAKE.key, args: { shot: '1A' } }, { approved: true });
            const second = await executeADTool({ tool: FAKE.key, args: { shotId: 'sr-a' } }, { fromModel: true });
            expect(JSON.stringify(second)).not.toMatch(/already worked in this request/);
        });
        it('a new director message (a new move) starts fresh', async () => {
            said('Make the storyboard picture for shot 1A.');
            await executeADTool({ tool: FAKE.key, args: { shot: '1A' } }, { approved: true });
            beginADMove();
            const next = await executeADTool({ tool: FAKE.key, args: { shotId: 'sr-a' } }, { fromModel: true });
            expect(JSON.stringify(next)).not.toMatch(/already worked in this request/);
        });
    });
});

describe('FIX 3 — every shot / shotId / shots / shotIds tool takes both spellings of its pair (generated over AD_TOOLS)', () => {
    const withShot = AD_TOOLS.filter((t) => t.params.some((p) => p.id in SHOT_PAIRS));
    it('there are such tools (the generator sees them)', () => expect(withShot.length).toBeGreaterThan(40));
    it.each(withShot.map((t) => [t.key, t] as const))('%s', (_k, tool) => {
        const ids = tool.params.map((p) => p.id);
        for (const own of ids.filter((p) => p in SHOT_PAIRS)) {
            const other = SHOT_PAIRS[own];
            if (ids.includes(other)) continue; // the tool takes both already
            const r = checkArgNames(tool, { [other]: '1A' });
            expect('args' in r, `${tool.key}: "${other}" should read as "${own}"`).toBe(true);
            if ('args' in r) expect(r.args[own]).toBe('1A');
        }
    });
    it('never to / from segmentId or clipId (a timeline shot is a different thing)', () => {
        expect(Object.entries(SHOT_PAIRS).flat()).not.toEqual(expect.arrayContaining(['segmentId']));
        expect(Object.entries(SHOT_PAIRS).flat()).not.toEqual(expect.arrayContaining(['clipId']));
        const seg = AD_TOOLS.find((t) => t.params.some((p) => p.id === 'segmentId') && !t.params.some((p) => p.id in SHOT_PAIRS) && !t.argAliases?.shotId)!;
        expect('refused' in checkArgNames(seg, { shotId: '1A' })).toBe(true);
    });
    it('scene "1" + setup "1A" → shot "1A" on a shot tool with no scene param; a tool WITH scene keeps refusing', () => {
        const see = AD_TOOLS.find((t) => t.key === 'seeShotInRoom')!;
        const r = checkArgNames(see, { scene: '1', setup: '1A' });
        expect('args' in r && r.args).toEqual({ shot: '1A' });
        const r2 = checkArgNames(see, { scene: '1', setup: 'A' });
        expect('args' in r2 && r2.args.shot).toBe('1A');
        const scened = AD_TOOLS.find((t) => t.params.some((p) => p.id === 'scene') && t.params.some((p) => p.id === 'shot') && !t.params.some((p) => p.id === 'setup'))!;
        expect('refused' in checkArgNames(scened, { scene: '1', setup: '1A' })).toBe(true);
    });
});
