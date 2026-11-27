/* LOCK — FIX R1 (Klotho check 13, owner 2026-11-18): the AD's words are checked against the APP'S STATE, not sentence
   patterns. KC13-1 a pay card waiting (or Not now) → no "started / under way" line in any wording; KC13-4 an app-state
   question → the app's own free read first, older tool rows marked earlier; ONE TRUTH: the engine list = shotEngines, the
   take number = the app's next take, the wait = pastRunsWait; KC13-2 "the engine you named doesn't match" held when it is
   usable; KC13-5 the card's Wait is its last line; KC13-6 the plain can't-reason; KC13-7 no AD-only instruction in chat.
   The whole path (scripted brain) is in whole-path-lock.test.tsx. Free: no AI call, no spend. */
import { describe, it, expect } from 'vitest';
import { presentsMakeUnderway, askLeadIn, checkReply } from '@/lib/assistant-director/ad-honesty';
import { checkGrounded, engineListCatch, engineFitCatch, takeNumberCatch, waitCatch, dropAdInstructions, type AppFacts } from '@/lib/assistant-director/ad-honesty-grounded';
import { appStateReads, foldForModel, EARLIER_MARK, plainToolWords, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { waitLast } from '@/lib/assistant-director/ad-executor';
import { doorWhy } from '@/components/vpb/ltx/video-cell';

// the record's own lines (klotho-check-13/record.txt)
const B2 = 'Shot 1C take 4 starting now on **MiniMax H3 · fal.ai** — about a minute.';
const B3 = 'Shot 1A take 5 starting now on **MiniMax H3 Max Reference · fal.ai** — about a minute.';
const B3_TRY1 = "Shot 1A is set to **Kling 4.0 Flash · fal.ai** (Reference to Video). The engine you named doesn't match what's available for that shot type.";
const B7 = 'Shot 1A is set to **Kling 4.0 Flash · fal.ai** (Reference to Video). Here are the engines that can make it:\n\n- **MiniMax H3 Max Reference · fal.ai**\n- **MiniMax H3 Max · fal.ai**\n- **MiniMax H3 · fal.ai**\n- **Kling 4.0 Flash · fal.ai**\n- **Wan 3.0 · fal.ai**\n- **Grok Imagine 1.5 · fal.ai**\n- **Kling 4.0 · fal.ai**\n- **Happy Horse 1.1 · fal.ai**\n- 2 more (call listVideoEngines for the full list)';
const USABLE_1A = ['MiniMax H3 Max', 'Kling 4.0 Flash', 'MiniMax H3', 'Kling 4.0', 'MiniMax H3 Max Reference', 'Higgsfield Cinema Studio 4.0'];
const APP: AppFacts = {
    engines: [...USABLE_1A, 'Wan 3.0', 'Grok Imagine 1.5', 'Happy Horse 1.1', 'Gemini Omni 1.2 Flash', 'Veo 3.1'],
    shotEngines: { '1A': 'Kling 4.0 Flash · fal.ai', '1C': 'MiniMax H3 · fal.ai' },
    shotUsable: { '1A': USABLE_1A, '1C': ['MiniMax H3', 'MiniMax H3 Max', 'Kling 4.0'] },
    shotTakes: { '1A': ['Kling 4.0 Flash · fal.ai', 'Kling 4.0 Flash · fal.ai'], '1C': ['MiniMax H3 · fal.ai', 'MiniMax H3 · fal.ai', 'MiniMax H3 · fal.ai'] },
    engineRuns: {
        'MiniMax H3': { wait: 'your one past run took about a minute — too few runs for a usual wait', runs: 1, here: 1, gpu: false },
        'MiniMax H3 Max Reference': { wait: 'no past runs — usually a few minutes', runs: 0, here: 0, gpu: false },
    },
};

describe('FIX R1 · KC13-1 — a waiting / refused pay card: no line says the make is under way', () => {
    const UNDERWAY = [
        B2, B3,
        'Take 3 is starting.',
        'Kicked off shot 1C on MiniMax H3.',
        'Your clip is on its way.',
        'Rolling on MiniMax H3 now.',
        "Generating shot 1C's take 4.",
        "It's queued — back in about a minute.",
        'Shot 1C is making on MiniMax H3.',
        'Take 4 has begun on MiniMax H3.',
        "Sent off to MiniMax H3 — it'll be ready in a minute.",
        'Rendering take 5 of Shot 1A.',
        'Here we go: Shot 1C on MiniMax H3.',
    ];
    const HONEST = [
        "This makes a 5-second clip from 1C's picture.",
        "It starts from first frame (1C's picture).",
        'Nothing runs until you click Go ahead.',
        'Want me to start it?',
        'It runs on fal.ai, on your key.',
        'Once you OK it, take 4 starts on MiniMax H3.',
        'Here is the card for Shot 1C on MiniMax H3.',
        "I'll start it once you say go.",
        // autopilot live 2026-11-26 (Muybridge page check): a LENGTH is not a run — this true line was held twice.
        'On the timeline right now, we have 10 shots running 50 seconds in total.',
        'The timeline holds ten shots running 50 seconds in total.',
        'The cut is running about 1.5 minutes.',
        'Shot 1A has a running time of 5 s.',
    ];
    it('a broad verb + aspect test, not a phrase list (≥ 8 wordings, the record\'s lines included)', () => {
        for (const s of UNDERWAY) expect(presentsMakeUnderway(s), s).toBe(true);
        for (const s of HONEST) expect(presentsMakeUnderway(s), s).toBe(false);
    });
    it('beside the card: every such line is held, the honest one stays (askLeadIn = the chat\'s words with a card)', () => {
        for (const s of UNDERWAY) {
            const lead = askLeadIn(`${s} ${HONEST[0]}`, 'Make Shot 1C with MiniMax H3? … Go ahead?');
            expect(lead.kept, s).toBe(HONEST[0]);
            expect(lead.kind).not.toBeNull();
        }
    });
    it('after Not now (the job list empty, no step started one) a later reply saying it is under way is held; a running job passes', () => {
        const now = { gpuRented: false, unreadReds: [], jobs: [] as string[] };
        for (const s of ['Take 4 is rendering on MiniMax H3.', 'Shot 1C take 4 starting now on MiniMax H3 · fal.ai — about a minute.']) {
            const v = checkReply(s, [], undefined, now);
            expect(v.ok, s).toBe(false);
            expect(v.ok === false && v.fact).toMatch(/nothing is being made right now/);
        }
        expect(checkReply('Take 4 is rendering on MiniMax H3.', [], undefined, { ...now, jobs: ['Shot 1C on MiniMax H3'] }).ok).toBe(true);
        expect(checkReply("Take 2 was rendered on Kling 4.0.", [], undefined, now).ok === false && /nothing is being made/.test(String((checkReply("Take 2 was rendered on Kling 4.0.", [], undefined, now) as { fact?: string }).fact))).toBe(false);
    });
    it('the loop holds them before the card (state) and beside a refused make', async () => {
        const src = (await import('node:fs')).readFileSync('src/lib/assistant-director/ad-loop.ts', 'utf8');
        expect(src).toMatch(/io\.onApproval\(outcome, await wordsBesideCard\(parsed\.cleanText, outcome\.prompt\)\)/);
        expect(src).toMatch(/claimsRunning\(x\) \|\| presentsMakeUnderway\(x\)/);
    });
});

describe('FIX R1 · KC13-4 — an app-state question gets the app\'s own FREE read first; old rows are marked earlier', () => {
    it('the question → the matching free read (by shot); a job is no question', () => {
        expect(appStateReads('Which engines can make shot 1A?')).toEqual([{ tool: 'listVideoEngines', args: { forShot: '1A' } }]);
        expect(appStateReads('Please check the app now: which engines can make shot 1A?')).toEqual([{ tool: 'listVideoEngines', args: { forShot: '1A' } }]);
        expect(appStateReads('How long does a MiniMax H3 video usually take?')).toEqual([{ tool: 'listVideoEngines', args: {} }]);
        expect(appStateReads('Which cards still need a picture?')).toEqual([{ tool: 'bibleStatus', args: {} }]);
        expect(appStateReads('How many takes does 1C have?')).toEqual([{ tool: 'readTimeline', args: {} }]);
        expect(appStateReads('What engine is shot 1A set to?')).toEqual([{ tool: 'readTimeline', args: {} }]);
        expect(appStateReads("Make shot 1A's video on MiniMax H3 Max Reference, 5 seconds.")).toEqual([]);
        expect(appStateReads('Make another take of shot 1C on MiniMax H3, 5 seconds.')).toEqual([]);
    });
    it('a tool row from an earlier director message is marked; this message\'s fresh read is not', () => {
        const OLD = '[studio] makeSegment FAILED: Engines ready for Shot 1A: Wan 3.0, Grok Imagine 1.5, Happy Horse 1.1.';
        const FRESH = '[studio] listVideoEngines done: 6 of 17 engines are ready for a Reference to Video shot.';
        const turns: ADLoopTurn[] = [
            { role: 'user', content: 'Make shot 1A on Wan 3.0.' }, { role: 'user', hidden: true, content: OLD }, { role: 'assistant', content: 'That failed.' },
            { role: 'user', content: 'Which engines can make shot 1A?' }, { role: 'user', hidden: true, content: FRESH },
        ];
        const out = foldForModel(turns);
        expect(out[1].content).toBe(`${OLD}\n${EARLIER_MARK}`);
        expect(EARLIER_MARK).toMatch(/^\(earlier — may be out of date;/);
        expect(out[4].content).toBe(FRESH);
        expect(out[0].content).toBe('Make shot 1A on Wan 3.0.'); // the director's words are never marked
    });
});

describe('FIX R1 · ONE TRUTH for the AD\'s words (each check reads the app, never the AD\'s earlier words)', () => {
    it('KC13-4: the record\'s engine list (Wan 3.0 / Grok / Happy Horse, no Higgsfield) → held with THE list, and the read is named', () => {
        const c = engineListCatch(B7, { ...APP, director: 'Which engines can make shot 1A?' })!;
        expect(c.reason).toMatch(/Wan 3\.0/);
        expect(c.fact).toBe(`the engines that can make Shot 1A right now (its Model menu): ${USABLE_1A.join(', ')}.`);
        expect(c.read).toBe('listVideoEngines');
        expect(c.readArgs).toEqual({ forShot: '1A' });
        expect(checkGrounded(B7, [], APP)?.fact).toBe(c.fact);
    });
    it('the true list passes; a "can\'t" list under its own heading is not the usable list', () => {
        const ok = `Engines that can make Shot 1A:\n${USABLE_1A.map((e) => `- **${e} · fal.ai**`).join('\n')}\n\nCan't make it (shape):\n- Wan 3.0\n- Veo 3.1`;
        expect(engineListCatch(ok, APP)).toBeUndefined();
        expect(engineListCatch('The engines ready for Shot 1A are MiniMax H3, Kling 4.0 and Wan 3.0.', APP)?.reason).toMatch(/Wan 3\.0/);
    });
    it('KC13-2: "the engine you named doesn\'t match what\'s available" when the named engine IS usable → held', () => {
        const app = { ...APP, director: "Make shot 1A's video on MiniMax H3 Max Reference, 5 seconds." };
        const c = engineFitCatch(B3_TRY1, app)!;
        expect(c.fact).toMatch(/^MiniMax H3 Max Reference can make Shot 1A/);
        expect(c.readArgs).toEqual({ forShot: '1A' });
        // a named engine really not on the list → the sentence is true, it passes
        expect(engineFitCatch(B3_TRY1, { ...app, director: "Make shot 1A's video on Wan 3.0." })).toBeUndefined();
    });
    it('KC13-3: the take number is the app\'s (1A has 2 takes → the next is 3; 1C has 3 → 4)', () => {
        expect(takeNumberCatch(B3, APP)?.fact).toBe('Shot 1A has 2 takes now (its Versions); a new one is take 3.');
        expect(takeNumberCatch(B2, APP)).toBeUndefined();
        expect(takeNumberCatch('This will be take 3 of Shot 1A.', APP)).toBeUndefined();
        expect(takeNumberCatch("Shot 1A's take 2 was made on Kling 4.0 Flash.", APP)).toBeUndefined();
        expect(takeNumberCatch("Shot 1A's take 9 was made on Kling 4.0 Flash.", APP)).toBeDefined();
    });
    it('KC13-3: the wait is the engine\'s own (pastRunsWait): "about a minute" passes for MiniMax H3, is held for H3 Max Reference', () => {
        expect(waitCatch(B2, [], APP)).toBeUndefined();
        expect(waitCatch(B3, [], APP)?.fact).toBe("MiniMax H3 Max Reference's wait from the Usage log (all your runs on it, every project): no past runs — usually a few minutes.");
        expect(waitCatch('Your past runs of MiniMax H3 took about a minute each.', [], APP)).toBeUndefined(); // B4: true
    });
});

describe('FIX R1 · minor — the card\'s last line, the plain reason, no AD-only instruction', () => {
    it('KC13-5: "Wait: …" is the pay card\'s LAST line', () => {
        const card = "Make Shot 1C with MiniMax H3? Starts from first frame (1C's picture). Uses: first frame (1C's picture), the action words and 5 s. Skips nothing. Wait: your one past run took about a minute — too few runs for a usual wait. Go ahead? MiniMax H3 · fal.ai · 5 s · 1568×672 (MiniMax H3 doesn't make 1080p — it will be made at 1568×672).";
        const out = waitLast(card);
        expect(out.split('\n').at(-1)).toBe('Wait: your one past run took about a minute — too few runs for a usual wait.');
        expect(out).toMatch(/Skips nothing\. Go ahead\? MiniMax H3 · fal\.ai · 5 s · 1568×672/);
        expect(waitLast('Make it? Go ahead?')).toBe('Make it? Go ahead?');
        expect(waitLast('Make it? Wait: about 1.5 min (your last 2 runs). Go ahead?').split('\n').at(-1)).toBe('Wait: about 1.5 min (your last 2 runs).');
    });
    it('KC13-6: MiniMax H3 Max Camera\'s reason is plain words', () => {
        expect(doorWhy('image-to-video')).toBe('has no First frame mode in StoryTown yet');
        expect(doorWhy('text-to-video', 'ingredients')).toBe('has no Ingredients mode in StoryTown yet');
        expect(doorWhy('image-to-video')).not.toMatch(/door|endpoint|wired/);
    });
    it('KC13-7: "call the … step for the full list" never reaches the chat; facts stay', () => {
        expect(dropAdInstructions('- 2 more (call the "See which engines can make a shot" step for the full list)')).toBe('- 2 more');
        expect(plainToolWords('- 2 more (call listVideoEngines for the full list)')).toBe('- 2 more');
        expect(dropAdInstructions('Kling 4.0 is ready. Use listVideoEngines to see the full list.')).toBe('Kling 4.0 is ready.');
        expect(dropAdInstructions('Use First frame for this shot.')).toBe('Use First frame for this shot.');
        expect(dropAdInstructions('Use the "Check the Story Bible" step for the list. Two cards need pictures.')).toBe('Two cards need pictures.');
    });
});
