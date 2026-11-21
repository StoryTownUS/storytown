// @vitest-environment jsdom
/* SHIP-FAL-C lock (owner GO 2026-11-13, the LAST fal ship blockers). Evidence: ~/StoryTown/handoffs/recheck-fal-2026-11-13.md
   rows 4, 4r, 5a, 5b, 6 and holes R-1…R-7, R-10. One describe per hole; each fails if its fix is undone. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-13' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'fal-test-key-0000000000' }) }));

import { getProviderById } from '@/lib/studio-bridge/registry';
import { videoCell, matchVideoRows } from '@/components/vpb/ltx/video-cell';
import { rankModels } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models';
import { resolveFrameSource } from '@/components/vpb/ltx/segment-provider-pick';
import { soundClipFor, type Segment } from '@/lib/segments';
import { registerMuybridgeReader, registerSegmentAdder, registerTrackAdder, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { newShotPrecheck } from '@/lib/assistant-director/ad-muybridge-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { MUYBRIDGE_READ_BACKS } from '@/lib/assistant-director/ad-read-backs-muybridge';
import { retakeAskLine } from '@/components/assistant-director/retake-ask';
import { useSegments } from '@/stores/segment-store';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const src = (f: string) => readFileSync(f, 'utf8');
const noQuote = { quote: async () => ({ usd: 1, sizeText: null }) } as never;

describe('R-7 — LTX 2.3 Quality HDR sends a resolution fal\'s schema accepts', () => {
    // fal-ai/ltx-2.3-quality/hdr: resolution = ImageSize | auto/square_hd/square/portrait_4_3/portrait_16_9/landscape_4_3/landscape_16_9
    const HDR_OK = ['auto', 'square_hd', 'square', 'portrait_4_3', 'portrait_16_9', 'landscape_4_3', 'landscape_16_9'];
    const body = (id: string, resolution?: string) => (getProviderById(id)!.requestTransformer!({ type: 'video', capability: 'video-to-video', prompt: 'night diner', sourceVideo: 'https://x/c.mp4', ...(resolution ? { resolution } : {}) } as unknown as GenerationRequest) as { body: Record<string, unknown> }).body;
    it.each([undefined, '480p', '720p', '1080p'])('HDR asked %s → a value in fal\'s enum (never "720p")', (r) => {
        expect(HDR_OK).toContain(body('fal-ltx-hdr', r).resolution);
    });
    it('the siblings keep their own enum (Colorization / Decompression take 480p | 720p — checked against their llms.txt)', () => {
        for (const id of ['fal-ltx-colorization', 'fal-ltx-decompression']) expect(['480p', '720p']).toContain(body(id).resolution);
        expect(body('fal-ltx-detailer', '720p').resolution).toBeUndefined();
    });
});

describe('R-6 — an A2V shot with no start picture sends no keyframe; a bad picture is a plain 400', () => {
    it('a sound-sourced shot\'s asset (the SOUND file) is never its start picture', () => {
        expect(resolveFrameSource({}, { job: 'audio-to-video', source: { kind: 'sound', assetId: 'voice-asset' } })).toBeNull();
        expect(resolveFrameSource({ startFrame: 'blob:pic' }, { job: 'audio-to-video', source: { kind: 'sound', assetId: 'voice-asset' } })).toBe('wired-start');
        expect(resolveFrameSource({}, { job: 'image-to-video', source: { kind: 'picture', assetId: 'pic' } })).toBe('source-asset');
    });
    it('/api/generate-video answers an unreadable keyframe with 400 + plain words, before the 502 handler', () => {
        const route = src('src/app/api/generate-video/route.ts');
        expect(route).toMatch(/throw new BadKeyframeError\(`The start picture sent with this shot isn't a picture the app can read[^`]*Nothing was sent to the maker and nothing was spent/);
        const catchAt = route.indexOf('} catch (error) {');
        expect(route.indexOf('if (error instanceof BadKeyframeError) return NextResponse.json(', catchAt)).toBeGreaterThan(catchAt);
        expect(route.slice(catchAt, route.indexOf('BadKeyframeError', catchAt))).not.toMatch(/status: 502/);
    });
});

describe('R-4 / R-5 — a new A2V shot is checked BEFORE any card; the sound resolves by clip or voice-shot id', () => {
    const voiceShot = { id: 'seg-voice', timelineId: 'tl1', trackId: 'A6', start: 34.6, duration: 5.799, job: 'voice', source: { kind: 'words' }, prompt: 'Hi', status: 'done', clipId: 'clip-audio-1', createdAt: 1, updatedAt: 1 } as unknown as Segment;
    const snapshot: TimelineSnapshot = {
        shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [{ id: 'A6', name: 'A6', kind: 'audio', muted: false, locked: false }],
        clips: [{ id: 'clip-audio-1', trackId: 'A6', kind: 'audio', start: 34.6, end: 40.399, duration: 5.799, name: 'SE voice', assetId: 'voice-asset', sourceIn: 0, speed: 1 }] as never,
        segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 40.399,
    };
    let added = 0, tracks = 0;
    beforeEach(() => {
        added = 0; tracks = 0;
        useSegments.setState({ segments: [voiceShot] } as never);
        registerMuybridgeReader(() => snapshot);
        registerTrackAdder((kind) => { tracks += 1; return { ok: true, trackId: `track-${kind}-9`, trackName: 'V9', kind }; });
        registerSegmentAdder(() => { added += 1; return { ok: false, error: 'not in this test' }; });
    });
    afterEach(() => { registerMuybridgeReader(null); registerSegmentAdder(null); registerTrackAdder(null); });

    it('soundClipFor: a clip id, a voice SHOT id, and the 1 ms float edge all resolve to the clip', () => {
        const clips = [{ id: 'clip-audio-1', trackIndex: 0, startTime: 34.6, duration: 5.799, type: 'audio' }];
        const base = { clips, segments: [voiceShot], timelineId: 'tl1', start: 34.6, duration: 5.8 };
        for (const soundClipId of ['clip-audio-1', 'seg-voice', undefined]) {
            const r = soundClipFor({ ...base, soundClipId });
            expect(r.ok && r.clip.id, String(soundClipId)).toBe('clip-audio-1');
        }
        const none = soundClipFor({ ...base, start: 110.2 });
        expect(!none.ok && none.error).toMatch(/No sound clip on the timeline covers 110\.20/);
        const bad = soundClipFor({ ...base, soundClipId: 'nope' });
        expect(!bad.ok && bad.error).toMatch(/"nope" is not a sound clip on this timeline/);
    });

    it.each([
        [{ job: 'audio-to-video', start: 34.6, engine: 'fal-ltx-a2v|ltx-2.3-quality-a2v' }, /Say what happens in the shot \(prompt\)/],
        [{ job: 'audio-to-video', prompt: 'Maya speaks', engine: 'fal-ltx-a2v|ltx-2.3-quality-a2v' }, /Give where the shot starts/],
        [{ job: 'audio-to-video', prompt: 'Maya speaks', start: 110.2, engine: 'fal-ltx-a2v|ltx-2.3-quality-a2v' }, /No sound clip on the timeline covers 110\.20/],
    ])('refused before any card, nothing added: %j', async (args, why) => {
        expect(newShotPrecheck(args)).toMatch(why);
        const out = await executeADTool({ tool: 'makeSegment', args } as never);
        expect(out.status).toBe('error');
        expect(JSON.stringify(out)).toMatch(why);
        expect(added + tracks).toBe(0);
    });

    it('the voice SHOT id as soundClipId passes the check, and the card is priced at the clip\'s length', async () => {
        const args = { job: 'audio-to-video', prompt: 'Maya speaks', start: 34.6, soundClipId: 'seg-voice', engine: 'fal-ltx-a2v|ltx-2.3-quality-a2v' };
        expect(newShotPrecheck(args)).toBeNull();
        const out = await executeADTool({ tool: 'makeSegment', args } as never);
        expect(out.status).toBe('needs-approval');
        expect(JSON.stringify(out)).toMatch(/5\.8 s/);
    });
});

describe('R-3 — Retake on a take card goes through the ask card before any money moves', () => {
    beforeEach(() => {
        useSegments.setState({ segments: [{ id: 'shot-I', timelineId: 'tl1', trackId: 'V7', start: 90.2, duration: 5, job: 'text-to-video', source: { kind: 'words' }, prompt: 'a diner', status: 'done', modelPick: 'fal-minimax-h3-max-turbo|minimax-h3-max-turbo', createdAt: 1, updatedAt: 1 } as unknown as Segment] } as never);
    });
    it('the card\'s Retake asks (askRetake) and returns before runVideoTakes / runPictureTakes', () => {
        const box = src('src/components/assistant-director/MakeBox.tsx');
        // ad-drawer-5: ONE retake function for the card and the AD drawer's every asset (retakeAsking); the card calls it.
        const at = box.indexOf('const retake = async () => {');
        const card = box.slice(at, box.indexOf('const seeOnCanvas', at));
        expect(card).toContain('await retakeAsking(r.again,');
        expect(card).not.toMatch(/runVideoTakes|runPictureTakes/);
        const fn = box.slice(box.indexOf('export async function retakeAsking'), box.indexOf('/** An action button'));
        expect(fn).toContain('if (!(await askRetake(again, say))) return;');
        expect(fn.indexOf('askRetake')).toBeLessThan(fn.indexOf('runVideoTakes'));
        expect(fn.indexOf('askRetake')).toBeLessThan(fn.indexOf('runPictureTakes'));
    });
    it('the ask line is the decider\'s pay-card line for the shot\'s pinned engine; an engine that cannot run now is refused, nothing spent', async () => {
        const a = await retakeAskLine({ mode: 'video', shotId: 'shot-I', pin: 'fal-minimax-h3-max-turbo|minimax-h3-max-turbo' });
        expect(a.ok && a.line).toMatch(/^MiniMax H3 Max Turbo · fal\.ai · 5 s/);
        const moved = await retakeAskLine({ mode: 'video', shotId: 'shot-I', pin: 'fal-gone-engine|gone' });
        expect(moved.ok ? '' : moved.line).toMatch(/Nothing was spent/);
        const gone = await retakeAskLine({ mode: 'video', shotId: 'shot-gone', pin: 'x|y' });
        expect(gone.ok).toBe(false);
    });
});

describe('R-1 / R-2 — a bare provider id is its own cell; a shape the run won\'t make is said before it', () => {
    const ctx = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-13' } as never;
    it('"fal-minimax-h3-max-turbo" → the Turbo cell; without Turbo in the list → nothing, never a sibling', async () => {
        const rows = rankModels(CAPABILITY_MAP, 'text-to-video' as never, ctx, 5);
        const id = (r: { model: { manifestId: string; modelId: string } }) => `${r.model.manifestId}|${r.model.modelId}`;
        expect(matchVideoRows(rows, 'fal-minimax-h3-max-turbo').map(id)).toEqual(['fal-minimax-h3-max-turbo|minimax-h3-max-turbo']);
        expect(matchVideoRows(rows, 'fal-minimax-h3-max').map(id)).toEqual(['fal-minimax-h3-max|minimax-h3-max']);
        const noTurbo = rows.filter((r) => r.model.manifestId !== 'fal-minimax-h3-max-turbo');
        expect(matchVideoRows(noTurbo, 'fal-minimax-h3-max-turbo')).toEqual([]);
        expect(matchVideoRows(noTurbo, 'fal-minimax-h3-max-turbo|minimax-h3-max')).toEqual([]);
        const c = await videoCell({ job: 'text-to-video', want: 'fal-minimax-h3-max-turbo', seconds: 5, aspect: '21:9' }, noQuote);
        expect('pick' in c && c.pick).toBe('fal-minimax-h3-max-turbo|minimax-h3-max-turbo');
    });
    it('Turbo text-to-video makes 21:9 (fal enum) — no shape note; a picture-started shot says the picture sets the shape', async () => {
        const t2v = await videoCell({ job: 'text-to-video', want: 'fal-minimax-h3-max-turbo|minimax-h3-max-turbo', seconds: 5, aspect: '21:9' }, noQuote);
        expect('send' in t2v && t2v.send.aspect).toBe('21:9');
        expect('notes' in t2v && t2v.notes.join(' ')).not.toMatch(/shape/);
        for (const ask of [{ job: 'image-to-video' }, { job: 'text-to-video', startPicture: true }]) {
            const c = await videoCell({ ...ask, want: 'fal-minimax-h3-max-turbo|minimax-h3-max-turbo', seconds: 5, aspect: '21:9' }, noQuote);
            expect('notes' in c && c.notes.join(' '), ask.job).toMatch(/Shape follows the first frame .* will not be 21:9/);
        }
    });
});

describe('R-10 — one take number: setShotSettings take N is checked against readTimeline\'s take N', () => {
    afterEach(() => registerMuybridgeReader(null));
    const check = async (shown: number | undefined, asked: number) => {
        useSegments.setState({ segments: [{ id: 'shot-E', clipId: 'clip-E', job: 'text-to-video', source: { kind: 'words' } } as unknown as Segment] } as never);
        registerMuybridgeReader(() => ({ clips: [{ id: 'clip-E', take: shown }] }) as unknown as TimelineSnapshot);
        return MUYBRIDGE_READ_BACKS.setShotSettings({ segmentId: 'shot-E', take: asked }, { ok: true, message: 'Take 2 of 5' }, {} as never);
    };
    it('"Take 2 of 5" + readTimeline take 2 → confirmed (was "the clip shows take 3")', async () => {
        expect(await check(2, 2)).toMatchObject({ ok: true });
        const off = await check(3, 2);
        expect(off).toMatchObject({ ok: false });
        expect(JSON.stringify(off)).toMatch(/the clip shows take 3/);
    });
});
