// @vitest-environment jsdom
/* SHIP BLOCKERS from the fal engine test, group B (owner ship bar 2026-11-13) — the money door and the take landing.
   Evidence: handoffs/step3-paid-2026-11-13.md holes S3-25, S3-4, S3-2, S3-6/S3-8. One guard per hole. */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const REFUSAL = 'MiniMax H3 Max Lip Sync can\'t run: it puts a voice onto a image, not a video. StoryTown won\'t swap in another engine. Nothing was spent.';
vi.mock('@/lib/assistant-director/ad-sound-cell', () => ({
    adSoundCell: async () => ({ job: 'lipsync', answer: { error: REFUSAL, options: [] } }),
    adSoundJob: async () => 'lipsync',
}));

import { evaluateBudget } from '@/lib/assistant-director/ad-budget';
import { billedSince } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { checkReply, billedLine, isRefusalCard, BILLED_MARK, CLICKED_MARK, type ADReceipt } from '@/lib/assistant-director/ad-honesty';
import { CARD_LINE_MARK } from '@/lib/assistant-director/ad-job-quote';
import { shotClipOf, type Segment } from '@/lib/segments';
import { buildTimelineSnapshot, shownTake } from '@/components/vpb/ltx/muybridge-handle';
import { takeResult, type MakeRunDeps } from '@/lib/make-box/make-run';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

/* ── S3-25: a refusal card has NO Go ahead ── */
describe('S3-25 a job that cannot run never gets an ask card with Go ahead', () => {
    it('the decider\'s "can\'t run … Nothing was spent" (sound / lip-sync / pictures) becomes the executor\'s refusal', async () => {
        const v = await evaluateBudget(getADTool('lipsync')!, { audioRef: 'a', videoRef: 'v' }, null);
        expect(v.noRun).toBe(REFUSAL);
        expect(src('src/lib/assistant-director/ad-executor.ts')).toMatch(/if \('ask' in gate && verdict\.noRun\) return \{ status: 'error'/);
    });
    it('every refusal path: the executor turns a refusing card into an error, the panel shows the reason + Close only', () => {
        expect(isRefusalCard(REFUSAL)).toBe(true);
        expect(isRefusalCard('"fal-stable-audio-2.5|stable-audio-2.5" is not a music engine in the app. Nothing was spent.')).toBe(true);
        expect(isRefusalCard('Make shot 1? LTX 2.5 Fast · fal.ai · 6 s · 1280×720.')).toBe(false);
        const ex = src('src/lib/assistant-director/ad-executor.ts');
        expect(ex).toMatch(/out0\.status === 'needs-approval' && isRefusalCard\(out0\.prompt\)\) return \{ status: 'error'/);
        const ov = src('src/components/assistant-director/AssistantDirectorOverlay.tsx');
        const card = ov.slice(ov.indexOf('isRefusalCard(pending.prompt) ?'), ov.indexOf(') : (', ov.indexOf('isRefusalCard(pending.prompt) ?')));
        expect(card).toMatch(/data-refusal-card/);
        expect(card).toMatch(/>Close</);
        expect(card).not.toMatch(/approvePending|approveLabel|Go ahead/);
    });
});

/* ── S3-4: a new take lands on the shot's timeline spot ── */
const seg = (p: Partial<Segment>): Segment => ({ id: 's1', timelineId: 't1', trackId: 'v1', start: 0, duration: 5, job: 'text-to-video', prompt: '', status: 'done', ...p } as Segment);
const clip = (id: string, assetId: string) => ({ id, assetId, type: 'video', trackIndex: 0, startTime: 0, duration: 5 });

describe('S3-4 a Retake REPLACES on the shot\'s timeline spot (by clip / shot id), the old take stays', () => {
    it('the landing clip: its clipId, else the clip it lost — never "no clip" while its clip sits on the spot', () => {
        const clips = [clip('c1', 'a1'), clip('c2', 'a2')];
        expect(shotClipOf(seg({ clipId: 'c1' }), clips, [], 't1')).toBe('c1');
        const lost = seg({ clipId: undefined, lostClipId: 'c1', takeAssetId: 'a1', status: 'empty' });
        expect(shotClipOf(lost, clips, [lost], 't1')).toBe('c1');
        const gone = seg({ clipId: 'cX', takeAssetId: 'a9' });
        expect(shotClipOf(gone, clips, [gone], 't1')).toBeUndefined();
    });
    it('every make path lands through it, and the resumed take brings its sound too', () => {
        const r = src('src/components/vpb/ltx/use-segment-runner.ts');
        expect(r.match(/const existing = landingClip\((seg|sn), tl\);/g)?.length).toBe(3);
        expect(r.match(/await soundFollowsTake\(existing\.id, existing\.assetId, (r\.url|url)\);/g)?.length).toBe(2);
        expect(r).not.toMatch(/const existing = (seg|sn)\.clipId \? tl\.clips\.find/);
    });
    it('readTimeline says the take the clip PLAYS, 1-based, from the LIVE asset (= the chat\'s take number)', () => {
        const live = { id: 'a1', prompt: 'live', path: 'blob:x', takes: [{ path: 'one.mp4' }, { path: 'two.mp4' }], activeTakeIndex: 1 };
        expect(shownTake({ takeIndex: 1 }, live)).toEqual({ take: 2, path: 'two.mp4' });
        expect(shownTake({}, live)).toEqual({ take: 2, path: 'two.mp4' });
        expect(shownTake({ takeIndex: 0 }, live)).toEqual({ take: 1, path: 'one.mp4' });
        const state = {
            editorModel: {
                timelines: [{ id: 't1', name: 'Cut', tracks: [{ id: 'v1', name: 'V1', muted: false, locked: false }],
                    clips: [{ ...clip('c1', 'a1'), trimStart: 0, trimEnd: 0, takeIndex: 1, asset: { prompt: 'stale', path: 'one.mp4' } }] }],
                assets: [live],
            },
            session: { transport: { currentTime: 0, timelineInOutMap: {} } },
        };
        const snap = buildTimelineSnapshot(state, [], { activeTimelineId: 't1' });
        expect(snap.clips[0]).toMatchObject({ take: 2, assetName: 'two.mp4', name: 'live' });
    });
});

/* ── S3-2: the AD's take result = the Make box's MakeResultCard ── */
describe('S3-2 the AD chat\'s take result is the Make box\'s result card (Keep · Retake · Remove)', () => {
    it('placeAndMake hands the take to the SAME store + component, Retake = this shot + the engine that ran', async () => {
        const deps = { clipKey: () => 'k2', probe: async () => ({ opens: true, width: 1920, height: 1080, durationS: 5 }), hasSound: async () => false } as unknown as MakeRunDeps;
        const r = await takeResult({ ok: true, segmentId: 's1', clipId: 'c1', take: 2, engine: 'Kling 3.0 Pro · fal', seconds: 5, newTake: true } as never, 'fal-kling-v3|kling-v3.0-pro', deps, 'k1');
        expect(r).toMatchObject({ ok: true, take: 2, clipId: 'c1', shotId: 's1', prevKey: 'k1', checked: true, again: { mode: 'video', shotId: 's1', pin: 'fal-kling-v3|kling-v3.0-pro' } });
        expect(src('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/showTakeInChat\(done, done\.cell, prevKey\)/);
        expect(src('src/lib/make-box/make-fill.ts')).toMatch(/useMakeBox\.getState\(\)\.addResult\(await takeResult\(/);
        expect(src('src/components/assistant-director/AssistantDirectorOverlay.tsx')).toMatch(/makeResults\.map\(\(r\) => <MakeResultCard key=\{r\.id\} r=\{r\} \/>\)/);
    });
});

/* ── S3-6 / S3-8: after a take, money = the Usage row's billed number ── */
describe('S3-6/S3-8 after a paid run the only money line is what Usage billed', () => {
    const run = (usd: number[]): ADReceipt => ({ tool: 'makeToolCard', ok: true, message: `Matte made. ${CLICKED_MARK} ${billedLine(usd)}` });
    it('the receipt carries the billed sum from the Usage rows written while it ran (no brain/text rows)', () => {
        expect(billedSince(100, [{ timestamp: 99, channel: 'video', estimatedCost: 9 }, { timestamp: 120, channel: 'image', estimatedCost: 0.0548 }, { timestamp: 130, channel: 'text', estimatedCost: 0.02 }])).toEqual([0.0548]);
        expect(billedLine([0.0548])).toContain(`${BILLED_MARK} $0.0548 for this run`);
        expect(billedLine([])).toMatch(/no amount recorded/);
        expect(src('src/lib/assistant-director/ad-executor.ts')).toMatch(/say: shownText\(clicked\), message: `\$\{clicked\.message\} \$\{billedLine\(billedSince\(ranAt\)\)\}`/);
    });
    it('a list rate after the run is caught; the billed number passes; a fresh quote for the NEXT job passes', () => {
        const veed = run([0.0548]);
        const caught = checkReply('VEED came in at $0.14 per run.', [veed]);
        expect(caught.ok).toBe(false);
        if (!caught.ok) { expect(caught.kind).toBe('price-not-card'); expect(caught.billed).toBe(true); }
        expect(checkReply('VEED billed $0.0548.', [veed]).ok).toBe(true);
        const quote: ADReceipt = { tool: 'lookUpPrice', ok: true, message: `Bria · fal · $1.12. ${CARD_LINE_MARK} — say it exactly.` };
        expect(checkReply('Bria would cost $1.12.', [veed, quote]).ok).toBe(true);
        expect(checkReply('Bria cost $1.12.', [quote, run([0.56])]).ok).toBe(false);
    });
});
