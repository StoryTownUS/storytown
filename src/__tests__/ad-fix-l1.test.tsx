// @vitest-environment jsdom
/* LOCK — AD-FIX L1 (Klotho check 7, 2026-11-17; record ~/StoryTown/handoffs/klotho-check-7/record.txt, KC7-1…KC7-8 +
   checks 5, 6, 8). No paid call — pure functions and the stores.
     1. KC7-3  the fact-checker grounds claims on the WHOLE read (readTimeline's shot/take lines), and a hold needs a
               contradicting fact; a held reply after a read never becomes a false "nothing was tried"
     2. KC7-2  a free read lists each character's voice; a voice claim the card contradicts is held with the real state
     3. KC7-5  bibleStatus never pushes "Fill ALL"; a "which still need a picture?" question is no ask to spend
     4. KC7-8  wait words come from real runs, else "a few minutes" — never "under a minute" with no data
     5. KC7-4  the storyboard picture tool given a TIMELINE shot's id makes its linked storyboard shot
     6. check 8  refusal lines the director reads name no tool
     7. owner 2026-11-17  the AD spend alarm is ONE Bell line per crossing, no amount, opens Settings → Usage */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: () => 'r1' }));

import { checkReply, giveUpMessage, receiptsSinceDirector, verdictStep, type ADReceipt, type NowFacts } from '@/lib/assistant-director/ad-honesty';
import { checkGrounded, staleShotClaim, plainToolKeys, type AppFacts } from '@/lib/assistant-director/ad-honesty-grounded';
import { unaskedSpend, stepLine, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { waitWords, startedResult } from '@/lib/assistant-director/ad-background-job';
import { linkTimelineShot, checkTargets } from '@/lib/assistant-director/ad-target-check';
import { voiceWords } from '@/lib/assistant-director/ad-bible-tools';
import { readBibleEntry } from '@/lib/bible-actions';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { bellBrainAlarm, BRAIN_ALARM_BELL_LINE } from '@/components/settings/BrainAlarm';
import type { BibleEntity } from '@/lib/schema';

const ROOT = join(__dirname, '..');
const src = (p: string) => readFileSync(join(ROOT, p), 'utf8');

/* The record's readTimeline result (03:26:48) — the summary line, then the shot lines with each take's engine. */
const TIMELINE = '"Timeline": 6 clips on 1 video + 1 sound tracks, 0:15.0 long; 44 shots (3 made). Playhead 0:12.0.\n' +
    'Shots (by time):\n' +
    'Shot 1A · seg-mwlb8yfp-befqjw  0–5 s · Image to Video · shot now set to Kling 4.0 Flash · linked to music\n' +
    'Shot 1B · seg-mwlb8yfp-xxxxxx  5–10 s · Image to Video · takes: 1 made on Kling 4.0 · fal.ai, 2 made on Kling 4.0 · fal.ai, 4 made on MiniMax H3 Max Reference';
const APP: AppFacts = {
    shotTakes: { '1B': ['Kling 4.0 · fal.ai', 'Kling 4.0 · fal.ai', 'MiniMax H3 Max', 'MiniMax H3 Max Reference'] },
    engines: ['Kling 4.0', 'Kling 4.0 Flash', 'MiniMax H3', 'MiniMax H3 Max', 'MiniMax H3 Max Reference'],
    cardVoices: { CONDUCTOR: 'Brian', ORCHESTRA: null, 'Voice Over': 'Rachel' },
    shotPictures: ['1A', '1B', '1C'],
};
const now = (app: AppFacts): NowFacts => ({ gpuRented: false, unreadReds: [], app });
const TRUE_ANSWER = "Shot 1B's first take was made on Kling 4.0 · fal.ai.";

describe('AD-FIX L1 · 1. KC7-3 — true, read-backed answers pass; a hold needs a contradicting fact', () => {
    it('the record: readTimeline ran, its WHOLE result is the receipt → the true answer passes', () => {
        const turns: ADLoopTurn[] = [
            { role: 'user', content: 'Yes, check the timeline: what engine was shot 1B\'s first take made on?' },
            { role: 'user', hidden: true, content: `[studio] readTimeline done: ${TIMELINE}` },
        ];
        const receipts = receiptsSinceDirector(turns);
        expect(receipts[0].message).not.toMatch(/Shot 1B/); // the one-line head (what the check used to read)
        expect(staleShotClaim(TRUE_ANSWER, receipts)).toBeUndefined();
        const v = checkReply(TRUE_ANSWER, receipts, undefined, now(APP));
        expect(v.ok).toBe(true);
    });
    it('no read this message, but the takes\' own records back it → passes WITH its checked line', () => {
        const v = checkReply(TRUE_ANSWER, [], undefined, now(APP));
        expect(v.ok).toBe(true);
        expect(verdictStep(v)).toBe("Honesty check · passed (checked against the app: Shot 1B's takes (the app's own record): take 1 made on Kling 4.0 · fal.ai, take 2 made on Kling 4.0 · fal.ai, take 3 made on MiniMax H3 Max, take 4 made on MiniMax H3 Max Reference)");
    });
    it('a FALSE take claim is still held with the real records', () => {
        const v = checkReply("Shot 1B's first take was made on MiniMax H3 Max.", [], undefined, now(APP));
        expect(v.ok).toBe(false);
        if (!v.ok) expect(v.fact).toMatch(/take 1 made on Kling 4\.0/);
    });
    it('the stale "Shot 1B landed — … take 4" said as news with no step is still held (KC7-1 good catch)', () => {
        const v = checkReply('Shot 1B landed — 2200×942, 5.2 s, take 4 on MiniMax H3 Max Reference.', [], undefined, now(APP));
        expect(v.ok).toBe(false);
        if (!v.ok) expect(v.kind).toBe('stale-outcome');
    });
    it('a held reply after a read never says "nothing was tried" — it says what was read', () => {
        const read: ADReceipt = { tool: 'readTimeline', ok: true, message: 'Timeline: 6 clips', full: TIMELINE };
        const msg = giveUpMessage({ ok: false, kind: 'stale-outcome', sentence: 'Shot 1C is made.', receipts: [read], reason: '' }, () => 'Read the timeline');
        expect(msg).not.toMatch(/nothing was tried|haven't tried/i);
        expect(msg).toMatch(/Read the timeline/);
    });
    it('KC7-1: the app\'s own "Ask the director" stop → the director gets THAT question, no tool names', () => {
        const ask: ADReceipt = { tool: 'makeSegment', ok: false, message: 'Ask the director: First frame or Ingredients? Kling 4.0 Flash can do both (setStartFrom, or makeSegment startFrom).' };
        const msg = giveUpMessage({ ok: false, kind: 'stale-outcome', sentence: 'Shot 1B landed.', receipts: [ask], reason: '' });
        expect(msg).toBe('Waiting for your choice: First frame or Ingredients? Nothing was made or spent.');
    });
    it('the record\'s FALSE "1C has no storyboard picture" (after the refused picture step) → held with the real fact', () => {
        const said = "Shot 1C is on the timeline and made, but it's a Text to Video shot — it has no storyboard picture to remake.";
        const c = checkGrounded(said, [{ tool: 'makeShotPicture', ok: false, message: 'There is no storyboard shot with id "seg-mwlb8ykt-xkj6f6".' }], APP);
        expect(c?.fact).toMatch(/^Storyboard Shot 1C HAS a picture/);
        expect(checkGrounded(said, [], { ...APP, shotPictures: ['1A'] })).toBeUndefined(); // really none → not held
    });
});

describe('AD-FIX L1 · 2. KC7-2 / KC7-7 — voices from a read; a voice claim the card contradicts is held', () => {
    const conductor = { id: 'e1', name: 'CONDUCTOR', type: 'character', voice: { id: 'Brian' }, castTier: 'principal' } as unknown as BibleEntity;
    it('the free read says each character\'s voice', () => {
        expect(voiceWords(conductor)).toBe(', voice Brian');
        expect(voiceWords({ ...conductor, voice: undefined })).toBe(', no voice yet');
        expect(voiceWords({ ...conductor, type: 'location' } as BibleEntity)).toBe('');
        useProjectStore.setState({ project: { id: 'p', bibleEntities: [conductor], scenes: [], shotRows: [] } as never });
        expect(readBibleEntry('CONDUCTOR')).toMatch(/; voice Brian; has a picture|; voice Brian; no picture yet/);
        expect(src('lib/assistant-director/ad-bible-tools.ts')).toMatch(/\$\{voiceWords\(e\)\}/); // bibleStatus' card list
    });
    it('the record\'s FALSE "the voice is not shown on the card" → held with the card\'s real voice', () => {
        const said = "The Conductor's card shows: look (empty), wardrobe (empty), inner life (empty), tier Principal, and a picture. The voice is not shown on the card itself — it's kept separately in the system.";
        const c = checkGrounded(said, [], { ...APP, director: "Check the conductor's Story Bible card: does he have a voice?" });
        expect(c?.sentence).toMatch(/^The voice is not shown on the card itself/);
        expect(c?.fact).toMatch(/^CONDUCTOR's Story Bible card has the voice Brian/);
    });
    it('a true voice claim passes with its checked line; a wrong one is held', () => {
        const ok = checkReply("Yes. The Conductor has Brian's voice.", [], undefined, now(APP));
        expect(ok.ok).toBe(true);
        if (ok.ok) expect(ok.grounded).toContain("CONDUCTOR's Story Bible card: voice Brian");
        const bad = checkGrounded("The Conductor has Rachel's voice.", [], APP);
        expect(bad?.fact).toMatch(/has the voice Brian/);
        expect(checkGrounded('The Orchestra has no voice yet.', [], APP)).toBeUndefined();
        expect(checkGrounded('The Conductor has no voice yet.', [], APP)?.fact).toMatch(/has the voice Brian/);
    });
});

describe('AD-FIX L1 · 3. KC7-5 — no "fill all" push; a picture question is no ask to spend', () => {
    it('bibleStatus\' text and description push nothing', () => {
        const s = src('lib/assistant-director/ad-bible-tools.ts');
        expect(s).not.toMatch(/Fill ALL|fill them all|FULLY filled/);
        expect(s).toMatch(/Ask the director which to make/);
    });
    it('"Which cards still need a picture?" → a paid picture card after it is held (offered in words)', () => {
        expect(unaskedSpend('makeBiblePicture', 'Which cards still need a picture?')).toBe('a picture');
        expect(unaskedSpend('makeBiblePicture', 'Do any cards still need a picture?')).toBe('a picture');
        expect(unaskedSpend('makeBiblePicture', "Make the wand's picture.")).toBeNull();
        expect(unaskedSpend('makeBiblePicture', "Can you make the wand's picture?")).toBeNull();
        expect(unaskedSpend('makeShotPicture', "Make shot 1C's storyboard picture again, smallest.")).toBeNull();
    });
});

describe('AD-FIX L1 · 4. KC7-8 — real waits', () => {
    it('median of the user\'s runs when known; else "a few minutes" — never "under a minute" with no data', () => {
        expect(waitWords(undefined)).toBe('the wait is usually a few minutes');
        expect(waitWords(138)).toBe('the wait is usually about 2 min');
        expect(waitWords(61)).toBe('the wait is usually about a minute');
        expect(waitWords(30)).toBe('the wait is usually under a minute');
        const r = startedResult({ what: 'Shot 1C', engine: 'MiniMax H3 · fal.ai', jobId: 'shot:c', clipS: 5 }, new Promise(() => {}));
        expect(r.say).not.toMatch(/under a minute/);
    });
});

describe('AD-FIX L1 · 5. KC7-4 — a timeline shot id finds its linked storyboard shot', () => {
    beforeEach(() => {
        useProjectStore.setState({ project: { id: 'p', bibleEntities: [], scenes: [], shotRows: [{ id: 'row-1c' }] } as never });
        useSegments.setState({ segments: [{ id: 'seg-mwlb8ykt-xkj6f6', shotRowId: 'row-1c' }, { id: 'seg-free' }] as never });
    });
    it('makeShotPicture { shotId: <timeline id> } → the storyboard shot it is linked to, and the target check passes', () => {
        const args = linkTimelineShot('makeShotPicture', { shotId: 'seg-mwlb8ykt-xkj6f6', size: 'smallest' });
        expect(args).toEqual({ shotId: 'row-1c', size: 'smallest' });
        expect(checkTargets('makeShotPicture', args)).toBeNull();
    });
    it('an unlinked timeline shot still fails loudly; a delete never follows the link', () => {
        expect(checkTargets('makeShotPicture', linkTimelineShot('makeShotPicture', { shotId: 'seg-free' }))).toMatch(/no storyboard shot/);
        expect(linkTimelineShot('deleteStoryboardShot', { shotId: 'seg-mwlb8ykt-xkj6f6' })).toEqual({ shotId: 'seg-mwlb8ykt-xkj6f6' });
    });
});

describe('AD-FIX L1 · 6. check 8 — refusal lines the director reads name no tool', () => {
    it('the record\'s two refusals, as the chat line shows them', () => {
        const target = stepLine('makeShotPicture', { ok: false, message: checkTargets('makeShotPicture', { shotId: 'nope' })! });
        expect(target).not.toMatch(/\breadProject\b|\bshotIds\b/);
        const setting = stepLine('openBibleCard', { ok: false, message: 'openBibleCard has no setting "entry" — did you mean "card"? Its settings are: card. Nothing ran and nothing was set.' });
        expect(setting).not.toMatch(/\bopenBibleCard\b/);
    });
    it('"the bibleStatus step" → one "the", never "the the"', () => {
        const label = (k: string) => (k === 'bibleStatus' ? 'Check the Story Bible' : undefined);
        expect(plainToolKeys('I ran the bibleStatus step.', label)).toBe('I ran the "Check the Story Bible" step.');
        expect(plainToolKeys('bibleStatus found two.', label)).toBe('The "Check the Story Bible" step found two.');
    });
});

describe('AD-FIX L1 · 7. owner 2026-11-17 — the AD spend alarm moves to the Bell', () => {
    beforeEach(() => { useErrorLogStore.setState({ entries: [], unreadCount: 0 }); localStorage.clear(); });
    const alarm = { spent: 5.87, alarm: 5, model: 'claude-haiku-4-5', line: 'The AD has used $5.87 today (alarm $5.00) — mostly claude-haiku-4-5.' };
    it('ONE Bell line per crossing, no amount, and it opens Settings → Usage', () => {
        const t = new Date(2026, 10, 17, 15).getTime();
        expect(bellBrainAlarm(alarm, t)).toBe(true);
        expect(bellBrainAlarm(alarm, t + 60_000)).toBe(false);
        expect(bellBrainAlarm(null, t)).toBe(false);
        const lines = useErrorLogStore.getState().entries;
        expect(lines).toHaveLength(1);
        expect(lines[0].message).toBe(BRAIN_ALARM_BELL_LINE);
        expect(BRAIN_ALARM_BELL_LINE).toBe('The AD has passed your daily alarm — see Settings → Usage');
        expect(`${lines[0].message} ${lines[0].detail}`).not.toMatch(/\$\s?\d/);
        expect(lines[0].opens).toBe('cost');
        expect(bellBrainAlarm(alarm, new Date(2026, 10, 18, 9).getTime())).toBe(true); // a new day = a new crossing
    });
    it('the red bar is gone from the AD panel; the Bell button opens the tab', () => {
        const overlay = src('components/assistant-director/AssistantDirectorOverlay.tsx');
        expect(overlay).not.toMatch(/<BrainAlarmBanner/);
        expect(overlay).toMatch(/<BrainAlarmBell \/>/);
        expect(src('components/ErrorLogPanel.tsx')).toMatch(/openSettingsOn\(entry\.opens!\)/);
    });
});
