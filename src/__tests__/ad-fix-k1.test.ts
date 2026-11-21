// @vitest-environment jsdom
/* LOCK — AD-FIX K1 (Klotho check 6, 2026-11-17): the check-6 leftovers. No paid calls (videoCell prices, nothing is sent).
     KC6-1  "cheapest" / "best" rank by the job the shot's Start from tool really runs (First frame | Ingredients)
     KC6-2  an approved video make opens Muybridge itself — never "Muybridge is not open" after a Go ahead
     KC6-5  "Make shot 1B's video" while 1B has a take → a NEW TAKE card, never "already made"
     KC6-3 / KC6-6  app state said with no read step (a voice on a card, cards that need pictures) → held with the real state
     KC6-4 / KR5-6  a finished "make a new project called X" is marked done in the history the brain gets
     KR5-7  a step whose retry worked counts as done
     J2     a bare "picture" is not a Start from choice */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/capability-keys', async (orig) => ({ ...(await orig<object>()), userKeySet: () => new Set(['fal', 'runway']) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey', 'runwayKey']), gpuReachable: false, today: '2026-11-17' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { createProject as newProject, createScene, createShotRow, type BibleEntity, type TechLine, type Project } from '@/lib/schema';
import { START_MODES } from '@/lib/studio-bridge/reference-images';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';
import { listVideoEngines, sortPrecheck, startFromAskedIn, openMuybridgeForRun } from '@/lib/assistant-director/ad-muybridge-tools';
import { registerADNavigator } from '@/lib/assistant-director/ad-page-wait';
import { registerSegmentMaker, registerSegmentAdder, registerMuybridgeReader } from '@/components/vpb/ltx/muybridge-handle';
import { checkReply, sendBackNote, giveUpMessage } from '@/lib/assistant-director/ad-honesty';
import { checkGrounded, gatherAppFacts, NEW_TAKE_FACT } from '@/lib/assistant-director/ad-honesty-grounded';
import { foldForModel, runADLoop, doneProjectMark, projectMadeAway, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { tickJob, jobOf, jobLine, unfinishedLine, planJobFor, __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-17T12:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

const ent = (id: string, name: string, type: BibleEntity['type'], pic?: string, voice?: string) =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...(pic ? { media: { imageRef: pic } } : {}), ...(voice ? { voice: { id: voice } } : {}) } as BibleEntity);

/** Klotho 1C: CONDUCTOR (no voice yet) + ORCHESTRA + the Hall with pictures, Voice Over voiced Brian, a Wand and a Podium
 *  with NO picture, and 1C's own storyboard picture. */
function klotho(): Project {
    const p = newProject('Klotho Rerun 5');
    p.id = 'proj-k1';
    const sc = createScene('INT. CONCERT HALL - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [{ id: 'tl-1', kind: 'action', text: 'The CONDUCTOR raises the wand before the ORCHESTRA.', sourceLineIds: [], presence: { cond: 'present' } } as TechLine];
    p.scenes = [sc];
    p.bibleEntities = [ent('cond', 'CONDUCTOR', 'character', 'bible-img:cond'), ent('vo', 'Voice Over', 'character', undefined, 'Brian'), ent('orch', 'ORCHESTRA', 'object', 'bible-img:orch'),
        ent('hall', 'Hall', 'location', 'bible-img:hall'), ent('wand', "CONDUCTOR'S WAND", 'object'), ent('pod', "CONDUCTOR'S PODIUM", 'object')];
    p.shotRows = [createShotRow('sc1', 0, 'x', { id: 'sr-1c', techLineIds: ['tl-1'], techLineId: 'tl-1', locationId: 'hall', media: { imageRef: 'shot-img:1c' } } as never)];
    return p;
}
const SEG = { id: 'seg-1c', timelineId: 'tl-1', trackId: 'V1', start: 0, duration: 5, job: 'image-to-video', source: { kind: 'words' }, prompt: 'The conductor motions.',
    modelPick: 'fal-minimax-h3|minimax-h3', firstKey: 'shot-img:1c', shotRowId: 'sr-1c', status: 'draft', createdAt: 0, updatedAt: 0 };
const said = (words: string) => useADConversationStore.setState({ turns: [{ role: 'user', content: words }] as never, jobProjectId: null } as never);
const seed = (seg: Record<string, unknown> = {}) => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'proj-k1');
    useProjectStore.setState({ project: klotho() } as never);
    useSegments.setState({ projectId: 'proj-k1', segments: [{ ...SEG, ...seg } as never] });
};
type ByTool = Array<{ startFrom: string; ranked: Array<{ id: string; usd?: number | null }>; leftOut: Array<{ name: string; why: string }> }>;
const byToolOf = (r: { data?: unknown }) => (r.data as { byTool?: ByTool }).byTool;

describe('KC6-1 — "cheapest" / "best" rank the job the shot\'s Start from tool really runs', () => {
    beforeEach(() => seed());
    it('First frame: only engines with a First frame endpoint, priced at it — picture-only engines (Gen-4 Turbo) included', async () => {
        useSegments.getState().update('seg-1c', { startFrom: 'first-frame' });
        const list = await listVideoEngines.run({ forShot: 'seg-1c', sort: 'cheapest' });
        expect(list.ok, list.message).toBe(true);
        const t = byToolOf(list)!;
        expect(t.map((x) => x.startFrom)).toEqual(['first-frame']);
        expect(list.message).toMatch(/CHEAPEST FIRST for [^\n]* — Start from First frame \(the shot's storyboard picture opens the video\)/);
        expect(list.message).not.toMatch(/Start from Ingredients/);
        expect(t[0].ranked.length).toBeGreaterThan(1);
        for (const r of t[0].ranked) expect(START_MODES[r.id]?.firstFrame, r.id).toBeTruthy();
        expect(t[0].ranked.map((r) => r.id)).toContain('runway|gen4_turbo');
        // priced: lowest first, the numbers the list says
        const usd = t[0].ranked.map((r) => r.usd).filter((u): u is number => typeof u === 'number');
        expect(usd).toEqual([...usd].sort((a, b) => a - b));
        // the same #1 becomes the card's engine
        const args: Record<string, unknown> = { segmentId: 'seg-1c' };
        expect(await sortPrecheck(args, "Make shot 1C's video on the cheapest engine.")).toBeNull();
        expect(args.engine).toBe(t[0].ranked[0].id);
    });
    it('Ingredients: only engines with an Ingredients endpoint (never Gen-4 Turbo)', async () => {
        useSegments.getState().update('seg-1c', { startFrom: 'ingredients' });
        const t = byToolOf(await listVideoEngines.run({ forShot: 'seg-1c', sort: 'best' }))!;
        expect(t.map((x) => x.startFrom)).toEqual(['ingredients']);
        expect(t[0].ranked.length).toBeGreaterThan(0);
        for (const r of t[0].ranked) expect(START_MODES[r.id]?.ingredients, r.id).toBeTruthy();
        expect(t[0].ranked.map((r) => r.id)).not.toContain('runway|gen4_turbo');
    });
    it('no Start from + engines offering both → both rankings, labelled; the AD asks First frame or Ingredients', async () => {
        const list = await listVideoEngines.run({ forShot: 'seg-1c', sort: 'cheapest' });
        const t = byToolOf(list)!;
        expect(t.map((x) => x.startFrom)).toEqual(['first-frame', 'ingredients']);
        expect(list.message).toMatch(/TWO rankings below[^\n]*ask the director: First frame or Ingredients\? Never pick it yourself/);
        expect(list.message).toMatch(/Start from First frame[\s\S]*Start from Ingredients/);
        const args: Record<string, unknown> = { segmentId: 'seg-1c' };
        expect(await sortPrecheck(args, "Make shot 1C's video on the cheapest engine.")).toMatch(/^Ask the director: First frame or Ingredients\?[\s\S]*for First frame it is [^,]+, for Ingredients it is /);
        expect(args.engine).toBeUndefined();
    });
    it('an engine that can\'t make the shot\'s shape is left out with its reason (never ranked)', async () => {
        useSegments.getState().update('seg-1c', { startFrom: 'ingredients', aspect: '21:9' });
        const list = await listVideoEngines.run({ forShot: 'seg-1c', sort: 'cheapest' });
        const t = byToolOf(list)![0];
        // GUARD Q2: the shape reason in the ONE shape check's words ("… — this shot is 21:9", shotShapeWhy) or the ranking's own snap rule
        const shape = t.leftOut.filter((o) => /not this shot's 21:9|this shot is 21:9/.test(o.why));
        expect(shape.length, list.message).toBeGreaterThan(0);
        expect(list.message).toContain(`Left out for Ingredients (can't make this shot): `);
        for (const o of shape) expect(t.ranked.some((r) => list.message.includes(`. ${o.name} — ${r.id}`))).toBe(false);
    });
});

describe('KC6-2 — an approved video make opens Muybridge itself', () => {
    it('Muybridge closed + the navigator → it opens and the make goes on; no navigator → a plain refusal', async () => {
        registerSegmentMaker(null); registerSegmentAdder(null); registerMuybridgeReader(null);
        registerADNavigator(null);
        expect(await openMuybridgeForRun()).toMatch(/^Muybridge is not open\. .*Nothing was made or spent\.$/);
        let path = '/storyboard';
        const went: string[] = [];
        registerADNavigator({ path: () => path, go: (href) => {
            went.push(href); path = href;
            registerSegmentMaker((async () => ({ ok: true })) as never); registerSegmentAdder((() => ({ ok: true })) as never);
            registerMuybridgeReader((() => ({ segments: [], tracks: [], clips: [] })) as never);
        } });
        expect(await openMuybridgeForRun()).toBeNull();
        expect(went).toEqual(['/muybridge']);
        registerADNavigator(null); registerSegmentMaker(null); registerSegmentAdder(null); registerMuybridgeReader(null);
    });
    it('every make door goes through it before its "not open" line', () => {
        const src = readFileSync('src/lib/assistant-director/ad-muybridge-tools.ts', 'utf8');
        for (const door of ['async function placeAndMake(', 'export async function makeShotAtEnd(']) {
            const body = src.slice(src.indexOf(door), src.indexOf(door) + 1200);
            expect(body.indexOf('await openMuybridgeForRun()'), door).toBeGreaterThan(0);
            expect(body.indexOf('await openMuybridgeForRun()'), door).toBeLessThan(body.indexOf('Muybridge is not open'));
        }
    });
});

describe('KC6-5 — "make shot 1B\'s video" while 1B has a take → a new take, never "already made"', () => {
    const DIRECTOR = "Make shot 1B's video on Kling 4.0, 5 seconds.";
    const REPLY = "You're right — I apologize. Shot 1B is already made on Kling 4.0 (it landed earlier). I haven't checked this turn to confirm, but the timeline shows it's done: 2208×936, 5 seconds.";
    it('the check-6 reply is held; the send-back says NEW TAKE → Versions, nothing replaced', () => {
        const v = checkReply(REPLY, [], undefined, { gpuRented: false, unreadReds: [], app: { director: DIRECTOR } });
        expect(v.ok).toBe(false);
        if (v.ok) return;
        expect(v.fact).toBe(NEW_TAKE_FACT);
        expect(sendBackNote(v)).toMatch(/NEW TAKE — takes go to Versions, nothing is replaced\. Put up its card now/);
        expect(giveUpMessage(v)).toMatch(/takes go to Versions, nothing is replaced/);
        // a question / a reply with the make step is not this catch
        expect(checkReply(REPLY, [], undefined, { gpuRented: false, unreadReds: [], app: { director: 'Is shot 1B made?' } }).ok === false
            && (checkReply(REPLY, [], undefined, { gpuRented: false, unreadReds: [], app: { director: 'Is shot 1B made?' } }) as { fact?: string }).fact === NEW_TAKE_FACT).toBe(false);
    });
    it('scripted brain (real loop): "already made" → sent back → the new-take card comes up in the same director turn', async () => {
        seed({ startFrom: 'first-frame', modelPick: 'fal-kling-v4|kling-v4' });
        const turns: ADLoopTurn[] = [{ role: 'user', content: DIRECTOR }];
        said(DIRECTOR);
        __resetADJobs();
        const replies = [REPLY, 'Making a new take of shot 1B:\n```ad-action\n' + JSON.stringify({ tool: 'makeSegment', args: { segmentId: 'seg-1c' } }) + '\n```'];
        let i = 0;
        const cards: string[] = [];
        beginADMove();
        await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); },
            onApproval: (o) => { cards.push(o.tool); }, getTurns: () => turns, currentPage: () => 'timeline' });
        endADMove();
        expect(turns.some((t) => t.hidden && t.content.includes(NEW_TAKE_FACT)), JSON.stringify(turns.map((t) => t.content.slice(0, 160)))).toBe(true);
        expect(cards).toEqual(['makeSegment']);
        expect(turns.filter((t) => t.role === 'assistant' && !t.hidden && !t.step).some((t) => /already made/i.test(t.content))).toBe(false);
    });
});

describe('KC6-3 / KC6-6 — app state said with no read step is held with the real state', () => {
    const app = { cards: ['CONDUCTOR', 'Voice Over', "CONDUCTOR'S WAND", "CONDUCTOR'S PODIUM"], cardVoices: { CONDUCTOR: null, 'Voice Over': 'Brian' },
        needPicture: ["CONDUCTOR'S WAND", "CONDUCTOR'S PODIUM"], director: '' };
    it('KC6-3 "The Conductor … already has … Brian" (the card has no voice)', () => {
        const c = checkGrounded('The Conductor is a character, so he already has a voice set from earlier — Brian, a deep man.', [], { ...app, director: 'Give the conductor a calm warm male voice.' });
        expect(`${c?.fact} ${c?.hint}`).toBe("CONDUCTOR's Story Bible card has no voice yet (the card itself, read now). Answer from that."); // FIX N1: instruction in `hint`
        // true (Voice Over is Brian) or read this message → not held
        expect(checkGrounded('Voice Over already has a voice — Brian.', [], app)).toBeUndefined();
        expect(checkGrounded('Brian is now the Conductor\'s voice.', [{ tool: 'pickCharacterVoice', ok: true, message: "Brian is now the voice on CONDUCTOR's card. Checked: CONDUCTOR's card voice is Brian." }], app)).toBeUndefined();
    });
    it('KC6-6 "Conductor\'s Wand and Conductor\'s Podium still need pictures." with no read → held with the free list', () => {
        const c = checkGrounded("Conductor's Wand and Conductor's Podium still need pictures.", [], { ...app, director: 'Which Story Bible cards still need a picture?' });
        expect(`${c?.fact} ${c?.hint}`).toMatch(/^the free Story Bible list right now: 2 cards still need a picture: CONDUCTOR'S WAND, CONDUCTOR'S PODIUM\. Say it from a read \(bibleStatus, free\)/); // FIX N1: instruction in `hint`
        const read = [{ tool: 'bibleStatus', ok: true, message: "2 of 6 cards still need a picture: CONDUCTOR'S WAND (shown), CONDUCTOR'S PODIUM (shown). Fill ALL of them." }];
        expect(checkGrounded("Conductor's Wand and Conductor's Podium still need pictures. Make them both?", read, app)).toBeUndefined();
        expect(checkGrounded('Want me to make the pictures that are still missing?', [], app)).toBeUndefined();
    });
    it('the facts come from the cards themselves (gatherAppFacts)', async () => {
        seed();
        const f = await gatherAppFacts('', '');
        expect(f.cardVoices).toEqual({ CONDUCTOR: null, 'Voice Over': 'Brian' });
        expect(f.needPicture).toEqual(["CONDUCTOR'S WAND", "CONDUCTOR'S PODIUM"]);
    });
});

describe('KC6-4 / KR5-6 — a finished "new project" request is marked done in the brain\'s history', () => {
    const OLD = 'Make a new project called Klotho Rerun 5';
    const NOW = 'Open the project Klotho Rerun 5.';
    const act = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
    /** Rerun 4's chat as check 6 found it: the request + the AD's createProject call; its note went to the NEW chat. */
    const rerun4 = (): ADLoopTurn[] => [{ role: 'user', content: OLD }, { role: 'assistant', content: `Making it:\n${act('createProject', { name: 'Klotho Rerun 5' })}` }];
    /** Haiku's check-6 slip, scripted: it replays a "new project" request its history doesn't mark done. */
    const replayingBrain = (turns: () => readonly ADLoopTurn[], calls: string[]) => async () => {
        if (calls.includes('card')) return 'Opening it.';
        const sent = foldForModel([...turns()] as ADLoopTurn[]);
        const stale = sent.some((m) => m.role === 'user' && /\bnew project called\b/i.test(m.content) && !m.content.includes('ALREADY DONE'));
        calls.push(stale ? 'createProject' : 'openProject');
        return stale ? act('createProject', { name: 'Klotho Rerun 5' }) : act('openProject', { project: 'Klotho Rerun 5' });
    };
    it('which requests read as done', () => {
        expect(projectMadeAway(rerun4(), 0)).toBe('Klotho Rerun 5');
        // it failed / was refused / "Not now" → that note stays in this chat → not done
        expect(projectMadeAway([...rerun4(), { role: 'user', hidden: true, content: '[studio] createProject FAILED: Nothing was made.' }], 0)).toBeUndefined();
        expect(projectMadeAway([{ role: 'user', content: OLD }, { role: 'assistant', content: 'Which name?' }], 0)).toBeUndefined();
    });
    it('the check-6 sequence (Rerun 4\'s chat, then "Open the project Klotho Rerun 5") → zero createProject calls', async () => {
        const turns: ADLoopTurn[] = [...rerun4(), { role: 'user', content: NOW }];
        said(NOW);
        __resetADJobs();
        const calls: string[] = [];
        beginADMove();
        await runADLoop({ askModel: replayingBrain(() => turns, calls), addTurn: (t) => { turns.push(t); },
            onApproval: (o) => { calls.push('card', o.tool); }, getTurns: () => turns, currentPage: () => 'timeline' });
        endADMove();
        expect(calls.filter((c) => c === 'createProject'), JSON.stringify(foldForModel(turns))).toEqual([]);
        expect(calls).toEqual(['openProject', 'card', 'openProject']);
        expect(foldForModel(turns)[0].content).toContain("(ALREADY DONE earlier — [done: new project 'Klotho Rerun 5' made]");
    });
    it('the guard stays (createProject refuses a request the director did not make)', () => {
        const src = readFileSync('src/lib/assistant-director/ad-project-tools.ts', 'utf8');
        expect(src.slice(src.indexOf('export const createProject'), src.indexOf('export const openProject'))).toContain('precheck: newProjectNotAsked');
    });
});

describe('KR5-7 — a step whose retry worked counts as done', () => {
    beforeEach(() => __resetADJobs());
    const LABEL = "Make a shot's picture";
    /** The check-6 record (01:07:30 → 01:08:12): a refused call (unknown setting "quality"), its card, the approved run. */
    const check6 = (move: number) => {
        tickJob(move, 'makeShotPicture', 'failed', 'A1', true, 'makeShotPicture seg-mwlb8ykt-xkj6f6', LABEL, true);
        tickJob(move, 'makeShotPicture', 'waiting-for-ok', 'A2', true, 'makeShotPicture', LABEL);
        tickJob(move, 'makeShotPicture', 'done', 'A3', true, 'makeShotPicture', LABEL);
    };
    it('the check-6 sequence: no "not done: Make a shot\'s picture (failed)"', () => {
        check6(1);
        expect(jobOf(1)!.steps.map((s) => s.state)).toEqual(['done']);
        expect(unfinishedLine(jobOf(1))).toBeNull();
    });
    it('with the video step after it: "2 of 2 steps done"', () => {
        check6(2);
        tickJob(2, 'makeSegment', 'waiting-for-ok', 'A4', true, 'makeSegment seg-1c', 'Make a shot on the Muybridge timeline');
        tickJob(2, 'makeSegment', 'done', 'A5', true, 'makeSegment seg-1c', 'Make a shot on the Muybridge timeline');
        expect(jobLine(jobOf(2))).toBe('Job · 2 of 2 steps done');
        // a planned step: the refused call, its card, the run → done (never a second step)
        planJobFor(3, [{ tool: 'makeShotPicture', what: LABEL }, { tool: 'makeSegment', what: 'video' }]);
        check6(3);
        expect(jobOf(3)!.steps.map((s) => `${s.tool}:${s.state}`)).toEqual(['makeShotPicture:done', 'makeSegment:not-started']);
    });
});

describe('J2 follow-up — a bare "picture" is not a Start from choice', () => {
    it('only "first frame", "from the picture", "start(s) from the/its/1B\'s picture", "storyboard picture"', () => {
        expect(startFromAskedIn('the picture looks great, make the video')).toBeUndefined();
        expect(startFromAskedIn("Make shot 1B's picture and then the video")).toBeUndefined();
        expect(startFromAskedIn('first frame please')).toBe('first-frame');
        expect(startFromAskedIn('make it from the picture')).toBe('first-frame');
        expect(startFromAskedIn('start from the picture')).toBe('first-frame');
        expect(startFromAskedIn('it starts from its picture')).toBe('first-frame');
        expect(startFromAskedIn("start from 1B's picture")).toBe('first-frame');
        expect(startFromAskedIn("Yes, make a new take of shot 1B's video on Kling 4.0, 5 seconds, starting from its storyboard picture.")).toBe('first-frame');
        expect(startFromAskedIn('use the storyboard picture')).toBe('first-frame');
        expect(startFromAskedIn('from the Bible pictures')).toBe('ingredients');
    });
});
