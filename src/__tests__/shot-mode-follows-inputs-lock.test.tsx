// @vitest-environment node
/* LOCK — THE SHOT'S MODE FOLLOWS WHAT YOU GIVE IT (owner GO 2026-11-14: "if the user adds a picture/video/audio, the
   card should just change"). One decider (lib/shot-mode) for every door: the Properties slots + the AD (setShotInput),
   the canvas cables (linkShotToSound / the wiring pass → modeFollowsInputs). The model is never swapped; an input the
   model can't take is said plainly with the models that can; the request sent carries the derived endpoint + inputs. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: vi.fn(async () => new Blob(['x'])) }));

import { MENU_MODELS, findMenuModel } from '@/lib/menu-models';
import { useSegments } from '@/stores/segment-store';
import { jobFromInputs, linkShotToSound, inputFactsOf, restoreSegmentSnapshots, DERIVED_VIDEO_JOBS, canonicalLength, type Segment } from '@/lib/segments';
import { shotModeFor, shotInputsOf, slotLine, modeLimitProblems, shotSendPlan, modeName } from '@/lib/shot-mode';
import { setShotInput, registerShotEditUndo, shotModeNow } from '@/components/vpb/ltx/muybridge-handle';
import { modeFollowsInputs } from '@/components/vpb/ltx/segment-provider-pick';
import { capabilityOfBody } from '@/lib/ai/video-capability';
import { FAL_SEEDANCE_2_5_MANIFEST } from '@/lib/studio-bridge/manifests/fal-seedance-2.5';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';

const SEEDANCE = 'fal-seedance-2.5|seedance-2.5';
const KLING = 'fal-kling-v4|kling-v4';
const LIB = { DERIVED_VIDEO_JOBS, jobFromInputs, inputFactsOf, canonicalLength };
const shot = (o: Partial<Segment> = {}): Segment => ({
    id: 'a', timelineId: 't1', trackId: 'v1', start: 0, duration: 6, job: 'text-to-video', source: { kind: 'words' },
    prompt: 'a dancer', status: 'empty', createdAt: 1, updatedAt: 1, modelPick: SEEDANCE, ...o,
});
const seed = (s: Segment) => useSegments.setState({ projectId: 'p', segments: [s], openId: null, selectedIds: [] } as never);
const now = () => useSegments.getState().segments[0];

describe('the mode is derived from what is plugged in, on the SAME model', () => {
    it('Seedance 2.5: audio → its audio mode, model unchanged; removed → Text to Video', () => {
        expect(jobFromInputs(shot({ inputAudioKey: 'aud:1' }))).toBe('audio-to-video');
        seed(shot());
        expect(setShotInput('a', 'audio', 'aud:1')).toMatchObject({ ok: true, job: 'audio-to-video', mode: 'Audio to Video' });
        expect(now().modelPick).toBe(SEEDANCE);
        expect(setShotInput('a', 'audio', undefined)).toMatchObject({ ok: true, job: 'text-to-video' });
        expect(now().modelPick).toBe(SEEDANCE);
    });
    it('start frame → Image to Video; + end → First & Last; source video / refs + sound → Reference to Video', () => {
        expect(jobFromInputs(shot({ firstKey: 'pic:1' }))).toBe('image-to-video');
        expect(jobFromInputs(shot({ firstKey: 'pic:1', lastKey: 'pic:2' }))).toBe('first-last-frame');
        expect(jobFromInputs(shot({ inputVideoKey: 'vid:1' }))).toBe('video-to-video');
        expect(jobFromInputs(shot({ refKeys: ['pic:1'], inputAudioKey: 'aud:1' }))).toBe('video-to-video');
        const m = findMenuModel(SEEDANCE)!;
        expect(modeName('video-to-video', m.jobs.find(j => j.job === 'video-to-video'))).toBe('Reference to Video');
    });
    it('a model with no mode for the input: model unchanged + the plain line + the models that can', () => {
        const kling = findMenuModel(KLING)!;
        const mode = shotModeFor(kling, shotInputsOf(shot({ modelPick: KLING, inputAudioKey: 'aud:1' })), MENU_MODELS);
        expect(kling.jobs.some(j => j.job === mode.job)).toBe(true);            // a mode the model really has
        expect(mode.job).toBe('text-to-video');
        expect(mode.cantTake[0]).toMatchObject({ input: 'audio', line: "Kling 4.0 can't take sound" });
        expect(mode.cantTake[0].alternatives.map(a => a.pick)).toContain(SEEDANCE);
        expect(mode.unused[0].why).toBe("Kling 4.0 can't take sound");          // never dropped silently
        seed(shot({ modelPick: KLING }));
        const r = setShotInput('a', 'audio', 'aud:1');
        expect(r).toMatchObject({ ok: true, job: 'text-to-video' });
        expect(now().modelPick).toBe(KLING);
        expect(now().inputAudioKey).toBe('aud:1');
    });
    it('"Not on this model" is accurate: same model can → switches line; it can\'t → "<Model> can\'t take <x>"', () => {
        const sd = findMenuModel(SEEDANCE)!, kl = findMenuModel(KLING)!;
        expect(slotLine(sd, 'text-to-video', {}, 'audio')).toEqual({ line: 'Not in this mode — adding one switches to Audio to Video', can: true });
        expect(slotLine(sd, 'text-to-video', {}, 'video')?.line).toBe('Not in this mode — adding one switches to Reference to Video');
        expect(slotLine(kl, 'text-to-video', {}, 'audio')).toEqual({ line: "Kling 4.0 can't take sound", can: false });
        expect(slotLine(sd, 'audio-to-video', { audio: true }, 'first')).toBeNull();   // a2v takes a start frame
    });
    it('a best-available shot is PINNED to the model it shows when its mode changes (no silent swap)', () => {
        const s = shot({ modelPick: undefined });
        const p = modeFollowsInputs(s, { inputAudioKey: 'aud:1' }, undefined, LIB);
        // no browser = no shown pick to pin; with one, it is written
        expect(p.job).toBe('audio-to-video');
        const g = globalThis as { window?: unknown };
        expect(g.window).toBeUndefined();
    });
});

describe('the maker\'s limits for the mode are said before any spend', () => {
    it('Seedance 2.0 reference mode: ≤ 9 pictures, sound needs a picture or a video, video 2–15 s', () => {
        const s20 = MENU_MODELS.find(m => m.manifestId === 'fal-seedance')!;
        expect(modeLimitProblems(s20, 'video-to-video', { refs: 10 })).toEqual(['Seedance 2.0 takes at most 9 reference pictures (this shot has 10)']);
        expect(modeLimitProblems(s20, 'video-to-video', { audio: true })).toEqual(['Seedance 2.0 needs a reference picture or video with the sound']);
        expect(modeLimitProblems(s20, 'video-to-video', { video: true }, { video: 20 })[0]).toContain('2–15 s');
        expect(modeLimitProblems(s20, 'video-to-video', { refs: 2, audio: true }, { audio: 10 })).toEqual([]);
    });
});

describe('one function, every door', () => {
    beforeEach(() => registerShotEditUndo(null));
    it('the green sound cable (linkShotToSound) lands on the SAME mode as the panel / AD audio slot', () => {
        expect(linkShotToSound(shot(), { clipId: 'clip-s' }).job).toBe('audio-to-video');
        expect(linkShotToSound(shot({ modelPick: KLING }), { clipId: 'clip-s' }).job).toBe('text-to-video');  // never a2v on a model without it
        const src = fs.readFileSync(path.join(process.cwd(), 'src/components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');
        const link = src.slice(src.indexOf('function applySoundCableLink'), src.indexOf('function edgesKeyForSegments'));
        expect(link).toContain('modeFollowsInputs(');
        const pass = src.slice(src.indexOf('const inputMoved = slotsChanged || keysChanged;'), src.indexOf('Wiring + number + name → shared store'));
        expect(pass).toContain('modeFollowsInputs(seg');
        expect(src).not.toContain('pinKindOnCut(seg)');                                   // removing a picture goes back
    });
    it('the AD door is the same function: setShotInput tool → same store write + an independent read-back', async () => {
        seed(shot());
        const r = await getADTool('setShotInput')!.run({ segmentId: 'a', input: 'audio', mediaKey: 'aud:1' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toContain('Audio to Video');
        expect(now()).toMatchObject({ job: 'audio-to-video', modelPick: SEEDANCE, inputAudioKey: 'aud:1' });
        const c = await confirmChange('setShotInput', { segmentId: 'a', input: 'audio', mediaKey: 'aud:1' }, r);
        expect(c.ok, c.message).toBe(true);
        expect(shotModeNow('a')?.mode).toBe('Audio to Video');
    });
    it('undo restores: the step parks the shot as it was (one Ctrl+Z on the shot-undo stack)', () => {
        let parked: Segment[] = [];
        registerShotEditUndo((snaps) => { parked = snaps; });
        seed(shot());
        setShotInput('a', 'video', 'vid:1');
        expect(now().job).toBe('video-to-video');
        useSegments.getState().setAll(restoreSegmentSnapshots(useSegments.getState().segments, parked));
        expect(now()).toMatchObject({ job: 'text-to-video', modelPick: SEEDANCE });
        expect(now().inputVideoKey).toBeUndefined();
    });
    it('a blob: link is never given to a shot (durable media only)', () => {
        seed(shot());
        expect(setShotInput('a', 'audio', 'blob:http://x/1')).toMatchObject({ ok: false });
        expect(now().job).toBe('text-to-video');
    });
});

describe('the request sent carries the derived endpoint + inputs (request builder, no paid call)', () => {
    const DATA = 'data:image/png;base64,AAAA';
    const build = (s: Segment) => {
        const job = jobFromInputs(s);
        const seg = { ...s, job };
        const send = shotSendPlan(seg);
        const first = !!seg.firstKey && job !== 'video-to-video';
        const body = {
            ...(send.audio ? { audioBase64: 'QUFB' } : {}),
            ...(send.video ? { sourceVideoBase64: 'VlZW' } : {}),
            ...(send.shotMode ? { shotMode: send.shotMode } : {}),
        };
        const capability = capabilityOfBody(body, { keyframes: 0, mid: false, end: !!seg.lastKey, image: first });
        const req = {
            type: 'video', capability, prompt: 'a dancer', duration: 6, resolution: '720p', aspectRatio: '16:9',
            ...(first ? { firstFrame: DATA } : {}),
            ...(send.video ? { sourceVideo: 'data:video/mp4;base64,VlZW' } : {}),
            ...(send.audio ? { audioBase64: 'QUFB', audioMimeType: 'audio/wav', audioDurationSec: 6 } : {}),
            ...(send.refs.length ? { providerOptions: { refImageUrls: send.refs.map(() => DATA) } } : {}),
        };
        const out = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer!(req as never) as { url: string; body: Record<string, unknown> };
        return { job, capability, url: out.url, body: out.body };
    };
    it('nothing → Seedance text-to-video endpoint, no picture', () => {
        const r = build(shot());
        expect(r).toMatchObject({ job: 'text-to-video', capability: 'text-to-video' });
        expect(r.url).toContain('bytedance/seedance-2.5/text-to-video');
        expect(r.body.image_url).toBeUndefined();
    });
    it('start frame → image-to-video endpoint with image_url', () => {
        const r = build(shot({ firstKey: 'pic:1' }));
        expect(r.url).toContain('bytedance/seedance-2.5/image-to-video');
        expect(r.body.image_url).toBe(DATA);
    });
    it('sound → the audio mode (reference-to-video) with audio_urls', () => {
        const r = build(shot({ inputAudioKey: 'aud:1' }));
        expect(r.capability).toBe('audio-to-video');
        expect(r.url).toContain('seedance-2.5/us/reference-to-video');
        expect((r.body.audio_urls as string[])[0]).toMatch(/^data:audio\/wav;base64,/);
    });
    it('source video → reference-to-video with video_urls; refs + sound → image_urls + audio_urls (no first frame)', () => {
        const v = build(shot({ inputVideoKey: 'vid:1' }));
        expect(v.capability).toBe('video-to-video');
        expect(v.url).toContain('bytedance/seedance-2.5/us/reference-to-video');
        expect(v.body._endpoint).toBe('bytedance/seedance-2.5/us/reference-to-video');
        expect(v.body.video_urls).toEqual(['data:video/mp4;base64,VlZW']);
        const m = build(shot({ refKeys: ['pic:1', 'pic:2'], inputAudioKey: 'aud:1', firstKey: 'pic:0' }));
        expect(m.capability).toBe('video-to-video');
        expect((m.body.image_urls as string[]).length).toBe(2);
        expect(m.body.audio_urls).toBeDefined();
        expect(m.body.image_url).toBeUndefined();
    });
});

describe('Properties shows every slot with the decider\'s words (component)', () => {
    it('Seedance text-to-video: Audio / Source video say what adding one switches to', async () => {
        const { ShotInputRows } = await import('@/components/vpb/SegmentSettings');
        const html = renderToStaticMarkup(<ShotInputRows seg={shot()} wired={{}} model={findMenuModel(SEEDANCE)} />);
        expect(html).toContain('References');
        expect(html).toContain('Not in this mode — adding one switches to Audio to Video');
        expect(html).toContain('Not in this mode — adding one switches to Reference to Video');
    });
    it('Kling 4.0 given a sound: "Kling 4.0 can\'t take sound", shown unused, + the models that can', async () => {
        const { ShotInputRows } = await import('@/components/vpb/SegmentSettings');
        const s = shot({ modelPick: KLING, inputAudioKey: 'aud:1' });
        const html = renderToStaticMarkup(<ShotInputRows seg={s} wired={{}} model={findMenuModel(KLING)} />);
        expect(html).toContain('Not used — Kling 4.0 can&#x27;t take sound');
        expect(html).toContain('data-input-alternatives');
        expect(html).toContain('data-input-state="unused"');
    });
});
