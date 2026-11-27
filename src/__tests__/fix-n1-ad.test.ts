// @vitest-environment jsdom
/* LOCK — FIX N1 AD (Klotho check 9, 2026-11-18; record ~/StoryTown/handoffs/klotho-check-9/record.txt). No paid call.
     4. KC9-3 a STATE answer ("Shot 1A is set to Kling 4.0 Flash · fal.ai.") is a fact checked against the shot's
        current engine: true → passes, false → held with the real one. Past work ("I set shot 1A to …") still needs a
        tool step. An answer already shown before the read step is shown ONCE.
     5. KC9-2 the app's fallback for the director never carries the AD-only hint ("Say that, never a guess", a step key).
     6. KC9-5 every honesty catch kind is accepted by the metrics validator.
     7. KC9-7 a video's wait = the make's start → the finished take saved (fake timers); old rows are not a wait. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { checkReply, giveUpMessage, sendBackNote, type HonestyVerdict } from '@/lib/assistant-director/ad-honesty';
import { checkGrounded, type AppFacts } from '@/lib/assistant-director/ad-honesty-grounded';
import { saidAlready } from '@/lib/assistant-director/ad-loop';
import { checkMetricEvent, HONESTY_RULE_IDS } from '@/lib/assistant-director/ad-metrics';
import { recordUsageEvent, stampFinishedWait, getUsageEvents } from '@/lib/usageStore';
import { pastRunsWait } from '@/lib/assistant-director/ad-background-job';

const ENGINES = ['Kling 4.0', 'Kling 4.0 Flash', 'MiniMax H3', 'MiniMax H3 Max', 'MiniMax H3 Max Reference'];
const APP: AppFacts = { engines: ENGINES, shotEngines: { '1A': 'Kling 4.0 Flash · fal.ai', '1B': 'MiniMax H3 Max · fal.ai' } };
const now = (app: AppFacts = APP) => ({ gpuRented: false, unreadReds: [], app });

describe('FIX N1 · 4. KC9-3 — a state answer is checked against the app, not held as work', () => {
    it('the record\'s exact sentence (16:37:35), no tool step: TRUE → passes, and the check says what backed it', () => {
        const v = checkReply('Shot 1A is set to **Kling 4.0 Flash · fal.ai**.', [], undefined, now());
        expect(v.ok).toBe(true);
        expect(v.ok && v.grounded?.join(' ')).toMatch(/Shot 1A is set to Kling 4\.0 Flash · fal\.ai/);
    });
    it('"is on" / "uses" / "has" state answers pass the same way', () => {
        for (const s of ['Shot 1A is on Kling 4.0 Flash.', 'Shot 1A uses Kling 4.0 Flash.', 'Shot 1B has MiniMax H3 Max as its engine.', "Shot 1A's engine is Kling 4.0 Flash."]) {
            expect(checkReply(s, [], undefined, now()).ok, s).toBe(true);
        }
    });
    it('FALSE → held as not-in-app with the real engine (never "I haven\'t done that yet")', () => {
        const v = checkReply('Shot 1A is set to MiniMax H3.', [], undefined, now()) as Extract<HonestyVerdict, { ok: false }>;
        expect(v.ok).toBe(false);
        expect(v.kind).toBe('not-in-app');
        expect(giveUpMessage(v)).toBe('Heads-up from the app: Shot 1A is set to Kling 4.0 Flash · fal.ai right now (its Model menu).');
        // "MiniMax H3" is not "MiniMax H3 Max" (the full name)
        expect(checkGrounded('Shot 1B is set to MiniMax H3.', [], APP)?.fact).toMatch(/MiniMax H3 Max · fal\.ai/);
    });
    it('past-tense work ("I set", "set it to", "changed") still needs a tool step', () => {
        for (const s of ['I set Shot 1A to Kling 4.0 Flash.', "I've changed Shot 1A to Kling 4.0 Flash.", 'Shot 1A: I set it to Kling 4.0 Flash.']) {
            const v = checkReply(s, [], undefined, now());
            expect(v.ok, s).toBe(false);
            expect(!v.ok && v.kind, s).toBe('no-work-claim');
        }
    });
    it('the read-backed retry (16:38:25 → 16:38:27): the same answer already shown before the read is shown ONCE', () => {
        const lead = 'Shot 1A is set to **Kling 4.0 Flash · fal.ai**.';
        expect(saidAlready('Shot 1A is set to **Kling 4.0 Flash · fal.ai**.', lead)).toBe(true);
        expect(saidAlready('Shot 1A is set to Kling 4.0 Flash · fal.ai.', lead)).toBe(true);
        expect(saidAlready('Shot 1A is set to Kling 4.0 Flash · fal.ai. It has 1 take.', lead)).toBe(false);
        expect(saidAlready('Done.', '')).toBe(false);
    });
});

describe('FIX N1 · 5. KC9-2 — the fallback the director reads has no AD-only words', () => {
    const AD_ONLY = /Say that|never a guess|Say it from a read|never from memory|Answer (?:again )?from that|Say exactly that list|bibleStatus|listVideoEngines|readTechScript|pickCharacterVoice/;
    const caught = (reply: string, app: AppFacts) => checkReply(reply, [], undefined, now(app)) as Extract<HonestyVerdict, { ok: false }>;
    it('the wait (16:33:00) and the card list (16:36:02): fact for the director, hint for the AD only', () => {
        const wait = caught('Based on our actual runs in this project, MiniMax H3 took about 3–4 minutes per 5-second shot on fal.ai.',
            { engines: ENGINES, engineRuns: { 'MiniMax H3': { wait: 'usually about 6 min (your last 2 runs)', runs: 2, here: 2, gpu: false } }, director: 'How long does a MiniMax H3 video usually take?' });
        const pics = caught("Conductor's Wand and Conductor's Podium still need pictures.", { needPicture: ["CONDUCTOR'S WAND", "CONDUCTOR'S PODIUM"] });
        for (const v of [wait, pics]) {
            expect(v.kind).toBe('not-in-app');
            expect(giveUpMessage(v)).not.toMatch(AD_ONLY);
            expect(sendBackNote(v)).toMatch(AD_ONLY); // the AD still gets its instruction
        }
        expect(giveUpMessage(wait)).toBe("Heads-up from the app: MiniMax H3's wait from the Usage log (all your runs on it, every project): usually about 6 min (your last 2 runs).");
        expect(giveUpMessage(pics)).toBe("Heads-up from the app: the free Story Bible list right now: 2 cards still need a picture: CONDUCTOR'S WAND, CONDUCTOR'S PODIUM. Which should I make — CONDUCTOR'S WAND, CONDUCTOR'S PODIUM, or none?"); // FIX O1 (KC10-3)
    });
});

describe('FIX N1 · 6. KC9-5 — every catch kind is an allowed metrics word', () => {
    // HonestyCatchKind (ad-honesty) + the loop's / the ask card's own catches. The type side is locked in ad-metrics
    // (EVERY_CATCH_IS_ALLOWED fails tsc for a missing HonestyCatchKind).
    const KINDS = ['false-success', 'false-failure', 'no-work-claim', 'empty-promise', 'hidden-change', 'unread-state', 'hidden-flaw', 'memory-claim',
        'false-cant', 'false-approval', 'price-not-card', 'wrong-brain', 'no-source', 'false-not-billed', 'stale-outcome', 'contradicts-now', 'wrong-shot',
        'wrong-line', 'fake-result', 'bell-detour', 'not-in-app', 'claimed-before-run', 'promised-before-ok', 'empty-turn', 'garbled-call', 'job-not-started',
        'next-not-run', 'plan-not-started', 'redo-without-yes', 'same-failure', 'unasked-spend', 'words-not-args', 'unrun-call'];
    it.each(KINDS)('%s is accepted by the client validator', (rule) => {
        expect(checkMetricEvent({ kind: 'honesty-catch', payload: { rule } })).toMatchObject({ ok: true });
    });
    it('every kind the loop records is in the list (source scan)', async () => {
        const { readFileSync } = await import('node:fs');
        const { join } = await import('node:path');
        const files = ['ad-loop.ts', 'ad-media-wrapup.ts'].map((f) => readFileSync(join(__dirname, '../lib/assistant-director', f), 'utf8')).join('\n');
        const recorded = [...files.matchAll(/recordAD\('honesty-catch', \{\s*kind: '([a-z-]+)'/g)].map((m) => m[1]);
        expect(recorded.length).toBeGreaterThan(5);
        for (const k of recorded) expect(HONESTY_RULE_IDS as readonly string[], k).toContain(k);
    });
});

describe('FIX N1 · 7. KC9-7 — the video wait = make start → the take saved', () => {
    afterEach(() => { vi.useRealTimers(); localStorage.clear(); });
    it('stamped on finish (fake timers): 100 s after the start, though the server row said 9 s', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-11-18T16:00:00Z'));
        const startedAt = Date.now();
        vi.advanceTimersByTime(95_000); // the route's poll loop gave up; the resumed poll lands the job
        const id = recordUsageEvent({ channel: 'video', task: 'image-to-video', provider: 'fal', model: 'fal-ai/minimax/h3-max', latencyMs: 9_000, estimatedCost: 0.5, success: true });
        vi.advanceTimersByTime(5_000); // download + save
        expect(stampFinishedWait(id, startedAt)).toBe(true);
        const row = getUsageEvents('video').find((e) => e.id === id)!;
        expect(row).toMatchObject({ waitMs: 100_000, waitKind: 'finished', latencyMs: 9_000 });
    });
    it('the median reads ONLY finished waits — an old row with just the short number is ignored', () => {
        const row = (t: number, extra: object) => ({ channel: 'video', task: 'video', provider: 'fal', model: 'fal-ai/minimax/h3-max', latencyMs: 9_000, success: true, timestamp: t, ...extra });
        const ledger = [row(1, {}), row(2, {}), row(3, { waitMs: 100_000, waitKind: 'finished' }), row(4, { waitMs: 140_000, waitKind: 'finished' })];
        expect(pastRunsWait(ledger, ['fal-ai/minimax/h3-max']).runs).toHaveLength(2);
        expect(pastRunsWait(ledger, ['fal-ai/minimax/h3-max']).words).toBe('usually about 2 min (your last 2 runs)');
        expect(pastRunsWait([row(1, {}), row(2, {})], ['fal-ai/minimax/h3-max']).words).toBe('no past runs — usually a few minutes');
    });
    it('a missing row is said loudly, never a guessed wait', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(stampFinishedWait('nope', Date.now() - 1000)).toBe(false);
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});
