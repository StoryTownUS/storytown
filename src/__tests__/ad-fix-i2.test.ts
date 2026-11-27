// @vitest-environment jsdom
/* LOCK — AD-FIX I2 (Klotho rerun 5, 2026-11-17): the AD's last talk slips. Evidence: handoffs/klotho-rerun-5-2026-11-17.md
   (KR5-2, KR5-3, KR5-5, KR5-6, KR5-7, KR5-8, check 12). The exact rerun-5 words. No paid calls (the read maker is a stand-in). */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const reads = vi.hoisted(() => ({ n: 0 }));
const door = vi.hoisted(() => ({ projects: [] as Array<{ name: string; folderName: string; modifiedAt: string }> }));
vi.mock('@/lib/line-reads-run', async (orig) => {
    const real = await orig<typeof import('@/lib/line-reads-run')>();
    return {
        ...real,
        makeLineRead: async (techLineId: string) => {
            const { useProjectStore } = await import('@/stores/project-store');
            const { lineReadPlan } = await import('@/lib/line-reads');
            const p = useProjectStore.getState().project!;
            const plan = lineReadPlan(p, techLineId);
            if (!plan.ok) throw new Error(plan.stop);
            const id = `take-${++reads.n}`;
            const read = { id, techLineId, sceneId: plan.scene.id, speakerId: plan.speakerId, voiceId: plan.voiceId, words: plan.words, lineText: plan.line.text, mediaKey: `k:${id}`, engine: 'Eleven v3 voice · fal', createdAt: reads.n };
            useProjectStore.setState({ project: { ...p, lineReads: [...(p.lineReads ?? []), read], lineReadPick: p.lineReadPick?.[techLineId] ? p.lineReadPick : { ...(p.lineReadPick ?? {}), [techLineId]: id } } } as never);
            return read;
        },
    };
});
vi.mock('@/lib/project-open', async (orig) => ({
    ...(await orig<typeof import('@/lib/project-open')>()),
    listProjectsForMenu: async () => ({ projects: door.projects, problems: [] }),
    lastProjectMenuList: () => door.projects,
}));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<typeof import('@/lib/providerStore')>()), getProviderConfig: () => ({ falKey: 'fal-x' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { createProject, createScene, type BibleEntity, type Project, type TechLine } from '@/lib/schema';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { asCalled } from '@/lib/assistant-director/ad-types';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { asksToLookTogether } from '@/lib/assistant-director/ad-bible-tools';
import { voicesThatFit } from '@/lib/assistant-director/ad-voice-tools';
import { parseADAction } from '@/lib/assistant-director/ad-protocol';
import { foldForModel, runADLoop, plainToolWords, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { tickJob, jobOf, jobLine } from '@/lib/assistant-director/ad-job';
import { wordsVsArgs, staleShotClaim } from '@/lib/assistant-director/ad-honesty-grounded';
import { checkReply } from '@/lib/assistant-director/ad-honesty';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';

const tool = (k: string) => getADTool(k)!;
const proj = () => useProjectStore.getState().project!;
const ent = (id: string, type: BibleEntity['type'], name: string): BibleEntity =>
    ({ id, type, name, description: 'x y', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 } as BibleEntity);
const tl = (id: string, kind: TechLine['kind'], text: string, speaker?: string): TechLine =>
    ({ id, kind, text, ...(speaker ? { speaker } : {}), sourceLineIds: [], presence: speaker ? { [speaker]: 'voice' } : {} });

function seed(): Project {
    const p = createProject('Klotho Rerun 5');
    p.id = 'proj-i2';
    const sc = createScene('INT. LARGE GLORIOUS SYMPHONY HALL - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [tl('tl-1', 'action', 'The conductor raises the baton.'), tl('tl-2', 'dialogue', 'This is KLOTHO', 'auto-voice-over')];
    p.scenes = [sc];
    p.bibleEntities = [{ ...ent('auto-voice-over', 'character', 'Voice Over'), voice: { id: 'Brian' } } as BibleEntity, ent('auto-conductor', 'character', 'CONDUCTOR')];
    p.lineReads = []; p.lineReadPick = {};
    useProjectStore.setState({ project: p } as never);
    return p;
}
const say = (...turns: Array<{ role: 'user' | 'assistant'; content: string }>) =>
    useADConversationStore.setState({ turns, jobProjectId: null } as never);
const action = (t: string, args: object) => '```ad-action\n' + JSON.stringify({ tool: t, args }) + '\n```';

beforeEach(() => {
    seed(); reads.n = 0; door.projects = [];
    useADConversationStore.setState({ turns: [], jobProjectId: null } as never);
    useADSettingsStore.setState({ approvalByProject: { 'proj-i2': 'manual' } } as never);
});

describe('1 · KR5-2 — "which cards still need a picture?" is the FREE list, every time', () => {
    it('the exact rerun-5 words (and retries with "check") → free; the reply says the look did not run', async () => {
        for (const w of ['What still needs a picture?', 'Check the Story Bible itself: which cards still need a picture?',
            'Check which cards need a picture.', 'Check again — which ones still need a picture?', 'Check every card: which still need a picture?']) {
            expect(asksToLookTogether(w), w).toBe(false);
            say({ role: 'user', content: w });
            expect(asCalled(tool('bibleStatus'), { lookAtAll: true }).classification, w).toBe('reversible');
            const out = await executeADTool({ tool: 'bibleStatus', args: { lookAtAll: true } }, { fromModel: true });
            expect(out.status, w).toBe('done');
            if (out.status === 'done') expect(out.result.message).toMatch(/paid look at all the pictures did NOT run/);
        }
    });
    it('asking to look at / compare ALL the pictures TOGETHER → the paid card', async () => {
        for (const w of ['Look at all the Bible pictures together.', 'Compare all the Story Bible pictures.', 'Review every picture in the Bible.',
            'Check how they match.', 'Do they cut together?']) expect(asksToLookTogether(w), w).toBe(true);
        say({ role: 'user', content: 'Look at all the Bible pictures together.' });
        const out = await executeADTool({ tool: 'bibleStatus', args: { lookAtAll: true } }, { fromModel: true });
        expect(out.status).toBe('needs-approval');
    });
});

describe('2 · KR5-3 — the director picks the voice; the AD offers house voices', () => {
    it('"Give Voice Over a calm warm male voice." → George is HELD and turned into an offer of 2–4 house voices with the free sample', async () => {
        say({ role: 'user', content: 'Give Voice Over a calm warm male voice.' });
        const out = await executeADTool({ tool: 'pickCharacterVoice', args: { character: 'Voice Over', voice: 'George' } }, { fromModel: true });
        expect(out.status).toBe('error');
        const msg = out.status === 'error' ? out.result.message : '';
        expect(msg).toMatch(/^HELD — nothing was set/);
        expect(msg).toMatch(/George \(British · warm man\)/);
        expect(msg).toMatch(/free ▶ sample/);
        expect(msg).not.toMatch(/woman/);
        expect(proj().bibleEntities[0].voice?.id).toBe('Brian'); // unchanged
        const fit = voicesThatFit('a calm warm male voice');
        expect(fit[0]).toBe('George');
        expect(fit.length).toBeGreaterThanOrEqual(2);
        expect(fit.length).toBeLessThanOrEqual(4);
    });
    it('"Brian." (named) sets it; a bare "yes" to ONE offered voice sets it; "yes" to two offered is held', async () => {
        // ad-lookup-3 (G-38): the AD's question names the card, so "Brian." is about Voice Over (two characters, none named → asked).
        say({ role: 'assistant', content: 'Which voice for Voice Over?' }, { role: 'user', content: 'Brian.' });
        const a = await executeADTool({ tool: 'pickCharacterVoice', args: { card: 'Voice Over', voice: 'George' } }, { fromModel: true });
        expect(a.status).toBe('error'); // George was not named
        const b = await executeADTool({ tool: 'pickCharacterVoice', args: { card: 'Voice Over', voice: 'Brian' } }, { fromModel: true });
        expect(b.status === 'done' && b.result.ok).toBe(true);
        say({ role: 'user', content: 'Give Voice Over a warm voice.' }, { role: 'assistant', content: 'George (British · warm man) fits — want him?' }, { role: 'user', content: 'Yes.' });
        const c = await executeADTool({ tool: 'pickCharacterVoice', args: { card: 'Voice Over', voice: 'George' } }, { fromModel: true });
        expect(c.status === 'done' && c.result.ok).toBe(true);
        say({ role: 'user', content: 'Give Voice Over a warm voice.' }, { role: 'assistant', content: 'George or Lily?' }, { role: 'user', content: 'Yes.' });
        const d = await executeADTool({ tool: 'pickCharacterVoice', args: { card: 'Voice Over', voice: 'Lily' } }, { fromModel: true });
        expect(d.status).toBe('error');
    });
    it('Approval Off → never held', async () => {
        useADSettingsStore.setState({ approvalByProject: { 'proj-i2': 'off' } } as never);
        say({ role: 'user', content: 'Give Voice Over a calm warm male voice.' });
        const out = await executeADTool({ tool: 'pickCharacterVoice', args: { card: 'Voice Over', voice: 'George' } }, { fromModel: true });
        expect(out.status === 'done' && out.result.ok).toBe(true);
    });
    it('settings written next to "tool" (outside args) are read as args — never "Missing required parameter voice"', () => {
        const p = parseADAction('You\'re right.\n```ad-action\n{ "tool": "pickCharacterVoice", "character": "Voice Over", "voice": "George" }\n```');
        expect(p?.call).toEqual({ tool: 'pickCharacterVoice', args: { character: 'Voice Over', voice: 'George' } });
        const q = parseADAction('```ad-action\n{ "tool": "pickCharacterVoice", "voice": "George", "args": { "voice": "Brian" } }\n```');
        expect(q?.call.args).toEqual({ voice: 'Brian' }); // args wins
    });
});

describe('3 · KR5-8 — line as a number or a string', () => {
    it('makeLineRead { line: 2 } (a number) runs like "2"; pickLineRead / listLineReads too', async () => {
        const m = await tool('makeLineRead').run({ line: 2, takes: 2 });
        expect(m.ok, m.message).toBe(true);
        const p = await tool('pickLineRead').run({ take: 2, line: 2 });
        expect(p.ok, p.message).toBe(true);
        expect(proj().lineReadPick!['tl-2']).toBe('take-2');
        const l = await tool('listLineReads').run({ line: 2 });
        expect(l.ok, l.message).toBe(true);
        expect(l.message).toMatch(/take 2 \(Brian\) ✓ selected/);
    });
});

describe('4 · KR5-6 — a project switch never replays an old, done request', () => {
    it('the brain\'s history marks a request whose work step succeeded as ALREADY DONE (reading tools do not count)', () => {
        const turns: ADLoopTurn[] = [
            { role: 'user', content: 'Make a new project called "Klotho Rerun 5".' },
            { role: 'user', hidden: true, content: '[studio] createProject done: Made and opened Klotho Rerun 5.' },
            { role: 'assistant', content: 'Empty project, fresh start.' },
            { role: 'user', content: 'What does line 24 say?' },
            { role: 'user', hidden: true, content: '[studio] readTechScript done: INT. HALL: 44 lines.' },
            { role: 'assistant', content: 'Line 24: …' },
            { role: 'user', content: 'Open the project Klotho Rerun 5.' },
        ];
        const out = foldForModel(turns);
        expect(out[0].content).toMatch(/ALREADY DONE earlier — createProject succeeded for this request; never do it again/);
        expect(out[3].content).toBe('What does line 24 say?');
        expect(out[6].content).toBe('Open the project Klotho Rerun 5.');
    });
    it('"Open the project Klotho Rerun 5." → createProject is refused, pointing at the open by name (it exists)', async () => {
        door.projects = [{ name: 'Klotho Rerun 5', folderName: 'e34a', modifiedAt: '2026-11-17T23:22:00Z' }];
        say({ role: 'user', content: 'Open the project Klotho Rerun 5.' });
        const out = await executeADTool({ tool: 'createProject', args: { name: 'Klotho Rerun 5' } }, { fromModel: true });
        expect(out.status).toBe('error');
        if (out.status === 'error') expect(out.result.message).toMatch(/Nothing was made.*already exists.*openProject, project = "Klotho Rerun 5"/);
        door.projects = [];
        const none = await executeADTool({ tool: 'createProject', args: { name: 'Klotho Rerun 9' } }, { fromModel: true });
        expect(none.status).toBe('error'); // "open" words never make a new one
    });
    it('"Make a new project called X" still asks (the card) — a new project the director asked for', async () => {
        door.projects = [{ name: 'Klotho Rerun 5', folderName: 'e34a', modifiedAt: '2026-11-17T23:22:00Z' }];
        say({ role: 'user', content: 'Make a new project called "Klotho Rerun 6".' });
        const out = await executeADTool({ tool: 'createProject', args: { name: 'Klotho Rerun 6' } }, { fromModel: true });
        expect(out.status).toBe('needs-approval');
        expect(tool('createProject').description).toMatch(/^ONLY when the director asks for a NEW project/);
    });
    it('the stale "Shot 1B is made." is held when no step of this message names shot 1B', () => {
        expect(staleShotClaim('Shot 1B is made.  Now I\'ll create "Klotho Rerun 5" and open it.', [])).toBe('Shot 1B is made.');
        const v = checkReply('Shot 1B is made — 5.0 seconds, 2208×936.', []);
        expect(v.ok).toBe(false);
        expect(!v.ok && v.kind).toBe('stale-outcome');
        expect(staleShotClaim('Shot 1B landed — 2208×936.', [{ tool: 'makeSegment', ok: true, message: 'Shot 1B landed — 2208×936, 5.0 s' }])).toBeUndefined();
        expect(staleShotClaim("I'll tell you when shot 1B is made.", [])).toBeUndefined();
    });
});

describe('5 · KR5-7 — a retry of the same step that worked counts it done', () => {
    it('pickLineRead refused (wrong setting) then retried with the right one → "2 of 2 steps done"', async () => {
        await tool('makeLineRead').run({ line: '2', takes: 2 });
        say({ role: 'user', content: 'Give Voice Over Brian, then pick take 2.' });
        __resetADJobs();
        const move = beginADMove();
        await executeADTool({ tool: 'pickCharacterVoice', args: { card: 'Voice Over', voice: 'Brian' } }, { fromModel: true });
        await executeADTool({ tool: 'pickLineRead', args: { readId: 'take-2' } }, { fromModel: true }); // "has no setting readId"
        await executeADTool({ tool: 'pickLineRead', args: { take: '2', line: '2' } }, { fromModel: true });
        endADMove();
        expect(jobLine(jobOf(move))).toBe('Job · 2 of 2 steps done');
    });
    it('a failure that is not a misfire still shows (a failed "delete Shot 2" is not done by a later delete)', () => {
        tickJob(901, 'deleteStoryboardShot', 'failed', 'A1', false, 'deleteStoryboardShot s2', 'Delete shot');
        tickJob(901, 'deleteStoryboardShot', 'done', 'A2', false, 'deleteStoryboardShot s3', 'Delete shot');
        expect(jobOf(901)!.steps.map((s) => s.state)).toEqual(['failed', 'done']);
        tickJob(902, 'pickLineRead', 'failed', 'A1', false, 'pickLineRead x', 'Pick a line read', true);
        tickJob(902, 'pickLineRead', 'done', 'A2', false, 'pickLineRead', 'Pick a line read');
        expect(jobOf(902)!.steps.map((s) => s.state)).toEqual(['done']);
    });
});

describe('6 · check 12 — the words say what really happened', () => {
    const P = ['card', 'cardId', 'size'];
    it('(a) "smallest size" with no size sent → held; with size small → fine; "smallest" vs large → held', () => {
        expect(wordsVsArgs("The Orchestra's picture, smallest size:", { card: 'ORCHESTRA' }, P)).toMatch(/say "smallest size" but the call sends no size/);
        expect(wordsVsArgs("The Orchestra's picture, smallest size:", { card: 'ORCHESTRA', size: 'small' }, P)).toBeNull();
        expect(wordsVsArgs("Shot 1A's storyboard picture, smallest:", { shot: '1A', size: 'large' }, ['shot', 'size'])).toMatch(/sends size "large"/);
    });
    it('(b) "It will split into two takes" with a call that has no takes → held; two takes with takes 2 → fine', () => {
        expect(wordsVsArgs('Shot 1A is set to Gen-4 Turbo · Runway. It will split into two takes to cover the full 5 seconds.', { segmentId: 's' }, ['segmentId', 'cell', 'job']))
            .toMatch(/say "two takes" but this step has no takes setting/);
        expect(wordsVsArgs('Line 23 is dialogue — Voice Over speaks it. Making two takes now:', { line: '23', takes: 2 }, ['line', 'takes'])).toBeNull();
        expect(wordsVsArgs('Making two takes now:', { line: '23' }, ['line', 'takes'])).toMatch(/sends takes 1/);
    });
    it('(a) in the loop: the mismatched call is held and sent back once; the fixed call runs', async () => {
        const turns: ADLoopTurn[] = [{ role: 'user', content: 'Make the Story Bible picture for the conductor, smallest size.' }];
        say({ role: 'user', content: 'Make the Story Bible picture for the conductor, smallest size.' });
        const seen: unknown[] = [];
        const replies = [
            "The Conductor's picture, smallest size: " + action('makeBiblePicture', { card: 'Conductor' }),
            "The Conductor's picture, smallest size: " + action('makeBiblePicture', { card: 'Conductor', size: 'small' }),
        ];
        let i = 0;
        __resetADJobs(); beginADMove();
        await runADLoop({
            askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); },
            onApproval: (o) => { seen.push(o.args); }, getTurns: () => turns,
        });
        endADMove();
        expect(seen).toEqual([expect.objectContaining({ size: 'small' })]);
        expect(turns.some((t) => t.hidden && /\[honesty-check\] Your words say "smallest size" but the call sends no size/.test(t.content))).toBe(true);
    });
    it('(d) a tool key in the AD\'s visible words → its plain label', () => {
        const out = plainToolWords("I can't read a line twice with a tool — readTechScript reads the whole technical script once.");
        expect(out).not.toMatch(/readTechScript/);
        expect(out).toContain(`the "${tool('readTechScript').label}" step reads the whole technical script once`);
        expect(plainToolWords('A camelCase word that is no tool stays.')).toBe('A camelCase word that is no tool stays.');
    });
});
