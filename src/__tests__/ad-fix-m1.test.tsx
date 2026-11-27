// @vitest-environment jsdom
/* LOCK — AD-FIX M1 (Klotho check 8, 2026-11-18; record ~/StoryTown/handoffs/klotho-check-8/record.txt, KC8-1…KC8-5 +
   the KC7-2 leftover). No paid call — pure functions, the stores and a scripted brain.
     1. KC8-3  waits come from a FREE read (the engine list's past-run wait, the Usage log over every project); a wait
               number with no wait read is held with the real one; "your own GPU" for a cloud-only engine is held;
               "no X makes yet" is checked against the Usage log
     2. KC8-4  a take's engine is checked by its FULL name ("MiniMax H3 Max" ≠ "MiniMax H3 Max Reference")
     3. KC8-1  a state fact with no read → the re-ask names the free read to run, never "want me to?"
     4. KC8-2  after the free "still need a picture" list the reply ends asking which to make
     5. KC8-5  the Bell alarm names the brain plainly ("Claude Haiku 4.5"), never a raw id
     6. KC7-2  "Shot 1A is set to Kling 4.0 Flash" (its true current engine) is never held as claimed-before-run */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ran: string[] = [];
const RESULTS: Record<string, string> = {
    readTimeline: '"Timeline": 6 clips, 0:15.0 long; 44 shots (3 made).\nShots (by time):\nShot 1C · seg-c  10–15 s · Image to Video · shot now set to MiniMax H3 · takes: 1 made on MiniMax H3 · fal.ai, 2 made on MiniMax H3 · fal.ai',
    bibleStatus: "2 of 6 cards still need a picture: CONDUCTOR'S WAND (shown), CONDUCTOR'S PODIUM (shown). Each shot's picture is built from these. Ask the director which to make — a picture is made only when they ask for it. Cards: CONDUCTOR (character): has a picture, shown, voice Brian.",
};
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        return { status: 'done', result: { ok: true, message: RESULTS[call.tool] ?? `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { checkGrounded, takeEngineCatch, waitCatch, gpuCatch, noMakesCatch, isCurrentEngineClaim, type AppFacts } from '@/lib/assistant-director/ad-honesty-grounded';
import { checkReply, sendBackNote, freeReadFor, type ADReceipt } from '@/lib/assistant-director/ad-honesty';
import { pastRunsWait } from '@/lib/assistant-director/ad-background-job';
import { runADLoop, pictureChoiceQuestion, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { brainAlarm, plainBrainName } from '@/hooks/usage-events';
import type { LedgerRun } from '@/lib/job-status/job-status';
import type { UsageEvent } from '@/lib/usageStore';

const ROOT = join(__dirname, '..');
const src = (p: string) => readFileSync(join(ROOT, p), 'utf8');

const APP: AppFacts = {
    engineRuns: {
        'MiniMax H3': { wait: 'usually about 2 min (your last 3 runs)', runs: 3, here: 2, gpu: false },
        'MiniMax H3 Max': { wait: 'no past runs — usually a few minutes', runs: 0, here: 0, gpu: false },
        'LTX 2.5': { wait: 'no past runs — usually a few minutes', runs: 0, here: 0, gpu: true },
    },
    shotTakes: { '1B': ['Kling 4.0 · fal.ai', 'Kling 4.0 · fal.ai', 'MiniMax H3 Max', 'MiniMax H3 Max Reference'] },
    engines: ['Kling 4.0', 'Kling 4.0 Flash', 'MiniMax H3', 'MiniMax H3 Max', 'MiniMax H3 Max Reference'],
    director: 'How long does a MiniMax H3 video usually take?',
};
/* The record's lines (15:37:00, 15:37:23, 15:38:42). */
const INVENTED_WAIT = "MiniMax H3 usually takes **2–3 minutes** per 5-second shot, depending on the engine variant (H3 vs. H3 Max) and whether it's running on fal.ai or your own GPU.";
const NO_MAKES = "The action log shows only 3 reads in this chat — no MiniMax H3 makes yet in Klotho Rerun 5. The past runs you're asking about are in **Klotho Rerun 4's** chat history.";
const CUT_NAME = '- **Shot 1B** (5–10 s) — made on MiniMax H3 Max · fal.ai (take 4 showing)';

describe('AD-FIX M1 · 1. KC8-3 — the real wait, from a free read', () => {
    const run = (s: number, projectId: string): LedgerRun & { projectId: string } =>
        ({ channel: 'video', task: 'video', provider: 'fal', model: 'fal-ai/minimax/h3', latencyMs: s * 1000, waitMs: s * 1000, waitKind: 'finished', success: true, timestamp: s, projectId }); // FIX N1: only finished waits count
    it('pastRunsWait = the SAME median over ALL this user\'s runs on the engine (every project), else "no past runs"', () => {
        const ledger = [run(100, 'rerun-4'), run(130, 'rerun-5'), run(150, 'rerun-5'), { ...run(999, 'x'), model: 'other' }];
        expect(pastRunsWait(ledger, ['fal-ai/minimax/h3']).words).toBe('usually about 2 min (your last 3 runs)');
        expect(pastRunsWait(ledger, ['fal-ai/minimax/h3']).runs).toHaveLength(3);
        expect(pastRunsWait([], ['fal-ai/minimax/h3']).words).toBe('no past runs — usually a few minutes');
        expect(pastRunsWait([run(70, 'p')], ['fal-ai/minimax/h3']).words).toMatch(/^your one past run took about a minute/);
    });
    it('the engine list says each engine\'s wait (free), and its description sends "how long" questions there', () => {
        const s = src('lib/assistant-director/ad-muybridge-tools.ts');
        expect(s).toMatch(/; wait: \$\{waitOf\(r\)\}/);
        expect(s).toMatch(/pastRunsWait\(ledger/);
        expect(s).toMatch(/"how long does X take\?" = this, free; never guess a wait/);
    });
    it('the record\'s invented "2–3 minutes … or your own GPU" with no read → held with the real past-run wait', () => {
        const c = checkGrounded(INVENTED_WAIT, [], APP);
        expect(c?.fact).toMatch(/MiniMax H3's wait from the Usage log .*usually about 2 min \(your last 3 runs\)/);
    });
    it('a wait the engine list read says passes; another number is held with the list\'s wait', () => {
        const list: ADReceipt = { tool: 'listVideoEngines', ok: true, message: '3 of 9 engines are ready',
            full: '3 of 9 engines are ready.\nReady:\n- MiniMax H3 — fal|fal-ai/minimax/h3 (i2v; your key, $0.30 for 5 s, proven; sizes 1280×720 (16:9); wait: usually about 2 min (your last 3 runs); starts from: First frame)' };
        expect(waitCatch('MiniMax H3 usually takes about 2 minutes.', [list], APP)).toBeUndefined();
        expect(waitCatch('MiniMax H3 usually takes about 5 minutes.', [list], APP)?.fact).toMatch(/MiniMax H3: usually about 2 min \(your last 3 runs\)/);
    });
    it('no wait read and no number ("a few minutes"), or a scene\'s running time → not held', () => {
        expect(waitCatch('It usually takes a few minutes.', [], APP)).toBeUndefined();
        expect(waitCatch('The scene takes about 30 seconds of screen time.', [], { ...APP, director: '' })).toBeUndefined();
    });
    it('"your own GPU" for an engine that never runs on the GPU → held; a GPU engine passes', () => {
        expect(gpuCatch('MiniMax H3 can also run on your own GPU.', APP)?.fact).toMatch(/MiniMax H3 runs only in the cloud/);
        expect(gpuCatch('MiniMax H3 never runs on your GPU.', APP)).toBeUndefined();
        expect(gpuCatch('LTX 2.5 runs on your own GPU.', APP)).toBeUndefined();
    });
    it('"no MiniMax H3 makes yet in Klotho Rerun 5" → held against the Usage log', () => {
        expect(noMakesCatch(NO_MAKES, APP)?.fact).toMatch(/the Usage log has 3 MiniMax H3 runs .*\(2 in the open project\)/);
        expect(noMakesCatch('There are no MiniMax H3 Max makes yet.', APP)).toBeUndefined(); // true: none
        expect(checkGrounded(NO_MAKES, [], APP)).toBeDefined();
    });
});

describe('AD-FIX M1 · 2. KC8-4 — the take engine by its FULL name', () => {
    it('the record\'s cut-down "MiniMax H3 Max (take 4)" → held with the exact name', () => {
        const c = takeEngineCatch(CUT_NAME, APP);
        expect(c?.fact).toMatch(/take 4 made on MiniMax H3 Max Reference/);
    });
    it('the full name passes; a door suffix on the record never matters', () => {
        expect(takeEngineCatch('Shot 1B take 4 was made on MiniMax H3 Max Reference.', APP)).toBeUndefined();
        expect(takeEngineCatch('Shot 1B take 3 was made on MiniMax H3 Max.', APP)).toBeUndefined();
        expect(takeEngineCatch("Shot 1B's first take was made on **Kling 4.0 · fal.ai**.", APP)).toBeUndefined();
        expect(takeEngineCatch("Shot 1B's first take was made on **MiniMax H3**.", APP)).toBeDefined();
    });
    it('KC8-1 root: the record\'s bolded TRUE answer with no read passes the whole check (the takes\' own records back it)', () => {
        const v = checkReply("Shot 1B's first take was made on **Kling 4.0 · fal.ai**.", [], undefined, { gpuRented: false, unreadReds: [], app: APP });
        expect(v.ok).toBe(true);
    });
});

const action = (tool: string, args: object = {}) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
async function loop(director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    let i = 0;
    beginADMove();
    await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
    endADMove();
    return { turns, shown: turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content).join('\n') };
}

describe('AD-FIX M1 · 3. KC8-1 — a state question with no read → the re-ask names the free read', () => {
    it('the send-back note names readTimeline and never "want me to?"', () => {
        const note = sendBackNote({ ok: false, kind: 'stale-outcome', sentence: "Shot 1C's first take was made on MiniMax H3.", receipts: [], reason: '' });
        expect(note).toMatch(/Run readTimeline/);
        expect(note).toMatch(/never need the director's permission/);
        expect(note).not.toMatch(/I haven't tried yet this time/);
        expect(freeReadFor('The Conductor has a voice.')).toMatch(/^bibleStatus/);
        expect(freeReadFor('MiniMax H3 usually takes 2 minutes.')).toMatch(/^listVideoEngines/);
    });
    it('scripted brain: answer from memory → held → it runs the read → the read-backed answer is shown', async () => {
        const { turns, shown } = await loop("Remind me about shot 1C's first take.", [ // FIX R1: a take QUESTION now gets the free read first (fix-r1.test)
            'Shot 1C was made on MiniMax H3.',
            action('readTimeline'),
            "Shot 1C's first take was made on MiniMax H3 · fal.ai.",
        ]);
        expect(turns.some((t) => t.hidden && t.role === 'user' && /Run readTimeline/.test(t.content))).toBe(true);
        expect(ran).toEqual(['readTimeline']);
        expect(shown).toMatch(/first take was made on MiniMax H3/);
        expect(shown).not.toMatch(/want me to\?/);
    });
});

describe('AD-FIX M1 · 4. KC8-2 — after the free picture list, the reply asks which to make', () => {
    const read: ADReceipt = { tool: 'bibleStatus', ok: true, message: RESULTS.bibleStatus };
    it('no question → the app\'s plain one; a reply that asks keeps its own', () => {
        expect(pictureChoiceQuestion("Conductor's Wand and Conductor's Podium still need pictures.", [read]))
            .toBe("Which should I make — CONDUCTOR'S WAND, CONDUCTOR'S PODIUM, or none?");
        expect(pictureChoiceQuestion('Two still need pictures. Which should I make?', [read])).toBeNull();
        expect(pictureChoiceQuestion('Every card has its picture.', [{ ...read, message: 'Every card that needs a picture has one.' }])).toBeNull();
    });
    it('scripted brain: the record\'s reply ends with the question in the chat; nothing paid ran', async () => {
        const { shown } = await loop('Story Bible cards still missing pictures, list them.', [ // FIX R1: the question form gets the read first
            action('bibleStatus'),
            "Conductor's Wand and Conductor's Podium still need pictures.",
        ]);
        expect(ran).toEqual(['bibleStatus']);
        expect(shown.trim()).toMatch(/Which should I make — CONDUCTOR'S WAND, CONDUCTOR'S PODIUM, or none\?$/);
    });
});

describe('AD-FIX M1 · 5. KC8-5 — the Bell alarm names the brain plainly', () => {
    it('raw ids → plain names', () => {
        expect(plainBrainName('anthropic/claude-haiku-4.5')).toBe('Claude Haiku 4.5');
        expect(plainBrainName('claude-haiku-4-5')).toBe('Claude Haiku 4.5');
        expect(plainBrainName('acme/super-brain-2')).toBe('Super Brain 2');
        expect(plainBrainName('an unnamed model')).toBe('an unnamed model');
        expect(plainBrainName('gpt-5')).toBe('GPT-5');
    });
    it('the alarm (Bell detail + Usage line) carries the plain name', () => {
        const now = new Date(2026, 10, 18, 15).getTime();
        const e = { id: '1', timestamp: now - 1000, channel: 'text', task: 'assistant-director', provider: 'fal', model: 'anthropic/claude-haiku-4.5', latencyMs: 1, estimatedCost: 0.18, success: true } as UsageEvent;
        const a = brainAlarm([e], 0.01, now);
        expect(a?.model).toBe('Claude Haiku 4.5');
        expect(a?.line).not.toMatch(/anthropic\/|claude-haiku/);
        expect(src('components/settings/BrainAlarm.tsx')).toMatch(/Mostly \$\{alarm\.model\}/);
    });
});

describe('AD-FIX M1 · 6. KC7-2 — the shot\'s true current engine is no "claimed before run"', () => {
    const now = { '1A': 'Kling 4.0 Flash', '1B': 'MiniMax H3 Max' };
    it('"Shot 1A is set to Kling 4.0 Flash." matches the shot now → not a done-claim; a wrong engine still is', () => {
        expect(isCurrentEngineClaim('Shot 1A is set to Kling 4.0 Flash.', now)).toBe(true);
        expect(isCurrentEngineClaim('Shot 1A is set to **Kling 4.0 Flash · fal.ai**.', now)).toBe(true);
        expect(isCurrentEngineClaim('Shot 1A is set to MiniMax H3.', now)).toBe(false);
        expect(isCurrentEngineClaim('Shot 1A is made.', now)).toBe(false);
    });
    it('the loop\'s lead-in check skips it', () => {
        expect(src('lib/assistant-director/ad-loop.ts')).toMatch(/isClaim\(x\) && !isCurrentEngineClaim\(x, engines\)/);
    });
});
