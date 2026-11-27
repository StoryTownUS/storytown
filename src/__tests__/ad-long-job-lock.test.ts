/* LOCK (owner bug 2026-11-14, live GPU test): "The user has to wait for the video to finish in order to keep working
   with the AD? That's wrong." A LONG JOB NEVER HOLDS THE AD CHAT:
   - makeSegment / runGpuTool return "Started —" as soon as the maker ACCEPTED the job (its row on the job list) —
     a fake slow job: the tool resolves while the job is still running (so the AD turn is not busy);
   - when it LANDS, the SAME landing check runs then, and ONE line reaches the chat + the Bell (green), once;
   - when it FAILS, ONE red line (the Bell posts reds to the chat itself — never twice);
   - "made / done / landed" said over a started-only receipt is held (ad-honesty no-work-claim, started). */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Segment } from '@/lib/segments';
import { registerMuybridgeReader, registerSegmentAdder, registerSegmentMaker, registerGpuToolRunner, registerClipKeyReader, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useSegments } from '@/stores/segment-store';
import { useJobStatus } from '@/stores/job-status-store';
import { shotJobStart, gpuToolJobStart } from '@/lib/job-status/segment-jobs';
import { STARTED_MARK, untilAccepted, landedLine } from '@/lib/assistant-director/ad-background-job';
import { landInBackgroundForTest } from '@/lib/assistant-director/ad-executor';
import { checkReply, giveUpMessage } from '@/lib/assistant-director/ad-honesty';
import type { LandingReaders } from '@/lib/assistant-director/ad-landing-check';
import type { ADToolResult } from '@/lib/assistant-director/ad-types';

function deferred<T>() { let resolve!: (v: T) => void; const p = new Promise<T>((r) => { resolve = r; }); return { p, resolve }; }
const snap: TimelineSnapshot = { shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [], clips: [], segments: [], pictures: [],
    drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0 };

/** A fake vault + timeline: clip c9 holds a real-looking 6 s 2592×1088 video. */
const readers = (clipThere = true): LandingReaders => ({
    readFile: async (k) => (k === 'vid:9' ? { size: 900_000, type: 'video/mp4' } : null),
    binItem: () => null,
    timelineClip: (id) => (id === 'c9' && clipThere ? { kind: 'video', mediaKey: 'vid:9' } : null),
    shotPicture: () => null,
    probe: async () => ({ opens: true, width: 2592, height: 1088, durationS: 6, meanLuma: 90, litShare: 0.6 }),
});
const sinks = () => {
    const out = { chat: [] as string[], bell: [] as Array<[string, string]>, receipts: [] as string[] };
    return { out, s: { chat: (l: string) => out.chat.push(l), bell: (l: string, k: string) => out.bell.push([l, k]), receipt: (_t: string, r: ADToolResult) => out.receipts.push(r.message) } };
};

beforeEach(() => {
    useSegments.setState({ segments: [] } as never);
    useJobStatus.setState({ jobs: {} });
    registerMuybridgeReader(() => snap);
    registerSegmentAdder(() => ({ ok: false, error: 'not used' }) as never);
});

describe('makeSegment returns on ACCEPT — the AD chat is not held for the render', () => {
    it('a fake slow job: the tool resolves "Started —" while the job still runs; landing → one green line (the runner rings the Bell), once', async () => {
        useSegments.getState().add({ id: 'seg-a', trackId: 'V1', start: 0, duration: 6, job: 'text-to-video', prompt: 'a lighthouse',
            source: {}, status: 'idle' } as unknown as Segment);
        const job = deferred<unknown>();
        let ended = false;
        registerSegmentMaker(async (id) => {
            shotJobStart(id, { engine: 'LTX 2.5 on your GPU' });           // the maker accepted it: row on the job list
            const r = await job.p; ended = true; return r as never;
        });
        const r = await getADTool('makeSegment')!.run({ segmentId: 'seg-a' });
        expect(ended).toBe(false);                                         // resolved BEFORE the job ended
        expect(r.ok).toBe(true);
        // KR4-10 (2026-11-17): the clip's length is said as a length ("a 6-second clip"), never as a bare "about N s".
        expect(r.say).toMatch(/^Started — Shot .* is making on LTX 2\.5 on your GPU — a 6-second clip\. I'll tell you when it lands\.$/);
        expect(r.message).toContain('NOT made yet');
        expect(r.landing).toBeInstanceOf(Promise);
        expect(JSON.stringify(r.data)).not.toContain('clipId');           // a started result claims no media

        const { out, s } = sinks();
        const said = landInBackgroundForTest('makeSegment', {}, r, r.landing!, readers(), s);
        job.resolve({ ok: true, segmentId: 'seg-a', clipId: 'c9', take: 1, newTake: false, engine: 'LTX 2.5 on your GPU', seconds: 6, cell: 'x' });
        const line = await said;
        expect(line).toMatch(/^Shot .* landed — 2592×1088, 6\.0 s, LTX 2\.5 on your GPU\.$/);
        expect(out.chat).toEqual([line]);
        // AD-FIX K2 (MT-11): a finished video's ONE Bell line is the runner's own (videoMadeLine) — the landing says it in chat.
        expect(out.bell).toEqual([]);
        expect(out.receipts).toHaveLength(1);
        // once per job: the same landing is never said twice
        expect(await landInBackgroundForTest('makeSegment', {}, r, r.landing!, readers(), s)).toBeNull();
        expect(out.chat).toHaveLength(1);
    });

    it('a job that FAILS → ONE red line (the Bell only — it posts reds to the chat itself)', async () => {
        useSegments.getState().add({ id: 'seg-b', trackId: 'V1', start: 0, duration: 6, job: 'text-to-video', prompt: 'x', source: {}, status: 'idle' } as unknown as Segment);
        const job = deferred<unknown>();
        registerSegmentMaker(async (id) => { shotJobStart(id, { engine: 'Kling · fal.ai' }); return (await job.p) as never; });
        const r = await getADTool('makeSegment')!.run({ segmentId: 'seg-b' });
        const { out, s } = sinks();
        const said = landInBackgroundForTest('makeSegment', {}, r, r.landing!, readers(), s);
        job.resolve({ ok: false, segmentId: 'seg-b', error: 'fal said: content policy' });
        const line = await said;
        expect(line).toMatch(/^Shot .* failed: Not made: fal said: content policy$/);
        expect(out.bell).toEqual([[line, 'error']]);
        expect(out.chat).toEqual([]);
    });

    it('landed but the file is not there → the landing check fails it (red), never green', async () => {
        useSegments.getState().add({ id: 'seg-c', trackId: 'V1', start: 0, duration: 6, job: 'text-to-video', prompt: 'x', source: {}, status: 'idle' } as unknown as Segment);
        registerSegmentMaker(async (id) => { shotJobStart(id, { engine: 'LTX' }); await new Promise((res) => setTimeout(res, 400));
            return { ok: true, segmentId: id, clipId: 'c9', take: 1, newTake: false, engine: 'LTX', seconds: 6, cell: 'x' } as never; });
        const r = await getADTool('makeSegment')!.run({ segmentId: 'seg-c' });
        expect(r.say).toContain(STARTED_MARK);
        const { out, s } = sinks();
        const line = await landInBackgroundForTest('makeSegment', {}, r, r.landing!, readers(false), s);
        expect(line).toContain('failed');
        expect(line).toContain('not on the timeline');
        expect(out.bell[0][1]).toBe('error');
    });

    it('a run that ends before it is accepted (a refusal) is returned as is — no started line', async () => {
        useSegments.getState().add({ id: 'seg-d', trackId: 'V1', start: 0, duration: 6, job: 'text-to-video', prompt: 'x', source: {}, status: 'idle' } as unknown as Segment);
        registerSegmentMaker(async (id) => ({ ok: false, segmentId: id, error: 'Say what happens in this segment first.' }) as never);
        const r = await getADTool('makeSegment')!.run({ segmentId: 'seg-d' });
        expect(r.ok).toBe(false);
        expect(r.landing).toBeUndefined();
    });
});

describe('runGpuTool returns on ACCEPT', () => {
    it('the GPU job is on the list → "Started —", the run still going', async () => {
        registerClipKeyReader((id) => (id === 'c1' ? { kind: 'video', mediaKey: 'k1', width: 1280, height: 704, seconds: 4 } : null));
        const job = deferred<unknown>();
        let ended = false;
        registerGpuToolRunner(async (_t, clipId, o) => { gpuToolJobStart(o!.jobId!, clipId, 'Clean Plate', undefined, 'clean-plate'); const v = await job.p; ended = true; return v as never; });
        try {
            const r = await getADTool('runGpuTool')!.run({ tool: 'clean-plate', clipId: 'c1' });
            expect(ended).toBe(false);
            expect(r.say).toMatch(/^Started — Clean Plate on a clip is in line on your GPU\./);
            expect(r.landing).toBeInstanceOf(Promise);
            job.resolve({ ok: false, kind: 'network', error: 'the GPU stopped answering' });
            expect((await r.landing!).ok).toBe(false);
        } finally { registerClipKeyReader(null); registerGpuToolRunner(null); }
    });
});

describe('untilAccepted (pure)', () => {
    it('accepted first → not settled; settled first → the value', async () => {
        expect(await untilAccepted(new Promise(() => {}), () => true, 5)).toEqual({ settled: false });
        expect(await untilAccepted(Promise.resolve(7), () => false, 5)).toEqual({ settled: true, value: 7 });
    });
    it('the lines', () => {
        expect(landedLine('Shot A', 'LTX on your GPU', true, '2592×1088, 6.0 s')).toBe('Shot A landed — 2592×1088, 6.0 s, LTX on your GPU.');
        expect(landedLine('Shot A', 'x', false, '', 'fal said no')).toBe('Shot A failed: fal said no');
    });
});

describe('honesty: a started job is not a success', () => {
    const started = { tool: 'makeSegment', ok: true, message: "Started — Shot A is making on your GPU (about 4 min). I'll tell you when it lands." };
    it('"made / done / ready" over a started-only receipt is held', () => {
        for (const reply of ['Shot A is made.', 'Done! Shot A is ready on V1.', "I've made shot A."]) {
            const v = checkReply(reply, [started]);
            expect(v.ok, reply).toBe(false);
            if (!v.ok) { expect(v.kind).toBe('no-work-claim'); expect(v.started).toBe(true); expect(giveUpMessage(v)).toContain('only started'); }
        }
    });
    it('"it started / I\'ll tell you when it lands" passes', () => {
        for (const reply of ["Started — Shot A is making on your GPU. I'll tell you when it lands.", 'Shot A is in line on your GPU; it will land in about 4 minutes.']) {
            expect(checkReply(reply, [started]).ok, reply).toBe(true);
        }
    });
    it('a landed receipt for the same tool lets "made" through', () => {
        expect(checkReply('Shot A is made.', [started, { tool: 'makeSegment', ok: true, message: 'Shot A landed — 2592×1088, 6.0 s.' }]).ok).toBe(true);
    });
});

describe('the executor lands a started result later — never inside the step', () => {
    it('source: raw.landing is stripped and handed to landInBackground (not awaited)', () => {
        const src = fs.readFileSync(path.join(process.cwd(), 'src/lib/assistant-director/ad-executor.ts'), 'utf8');
        expect(src).toMatch(/if \(raw\.landing\) \{\s*const \{ landing, \.\.\.started \} = raw;\s*raw = started;\s*void landInBackground\(/);
    });
});
