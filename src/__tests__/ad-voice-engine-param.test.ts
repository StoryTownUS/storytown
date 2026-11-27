// @vitest-environment jsdom
/* AD-F11 (live 2026-11-06, Maya Test): "make a voice clip … with the Eleven v4 voice engine" → the AD put the
   ENGINE name in `voiceId` ("Eleven v4 (via fal)"); any voiceId took the Bin/clone path, which sent no engine, so
   every voice engine got the engine NAME as the voice (fal 422, OpenAI 400). Nothing made.
   Fix: generateVoice has an `engine` param that picks the shot's engine with the SAME write as setVideoEngine
   (`pickShotEngine`) BEFORE the card's Make it fires; an engine name in `voiceId` is used as the engine. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/capability-keys', () => ({ userKeySet: () => new Set(['fal']) }));
// SOUND-GRID: the sound decider reads this browser's keys (providerStore) — a fal key only.
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key' }) }));
const adGenerateVoice = vi.fn(async () => ({
    displayUrl: 'u', mediaKey: 'audio:k', prompt: 'p', binAssetId: 'bin-1', binLabel: 'Voice', providerLabel: 'ElevenLabs',
}));
vi.mock('@/lib/assistant-director/ad-media', () => ({ adGenerateVoice }));

import { getADTool } from '@/lib/assistant-director/ad-tools';
import { setVideoEngine, pickShotEngine, isVoiceEngineName } from '@/lib/assistant-director/ad-muybridge-tools';
import { CAPABILITY_MAP } from '@/lib/capability-map.data';
import { registerMuybridgeReader, registerSegmentAdder, registerSegmentMaker, registerTrackAdder, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import type { Segment } from '@/lib/segments';

const snapshot: TimelineSnapshot = {
    shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [], clips: [], segments: [], pictures: [],
    drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0,
};

/** modelPick of the shot at the moment the card's Make it fired (the engine must be picked BEFORE). */
let pickAtMake: Array<string | undefined> = [];
const fetchSpy = vi.fn(async () => new Response('{}'));

beforeEach(() => {
    pickAtMake = [];
    adGenerateVoice.mockClear();
    fetchSpy.mockClear();
    vi.stubGlobal('fetch', fetchSpy);
    useSegments.setState({ segments: [] } as never);
    let n = 0;
    registerMuybridgeReader(() => ({ ...snapshot, segments: [] }));
    registerTrackAdder((kind) => ({ ok: true, trackId: `track-${kind}-1`, trackName: 'A1', kind }));
    registerSegmentAdder((a) => {
        n += 1;
        const seg = { id: `seg-v${n}`, trackId: a.trackId ?? '', start: a.start, duration: a.duration ?? 5, job: a.job ?? 'text-to-speech', prompt: a.prompt, modelPick: a.modelPick } as Segment;
        useSegments.getState().add(seg);
        return { ok: true, segment: seg };
    });
    registerSegmentMaker(async (id: string) => {
        pickAtMake.push(useSegments.getState().segments.find((s) => s.id === id)?.modelPick);
        return { ok: true, segmentId: id, clipId: 'clip-1', take: 1, engine: 'Eleven v4 voice (fal)', seconds: 1.8, newTake: false };
    });
});
afterEach(() => {
    registerMuybridgeReader(null); registerSegmentAdder(null); registerSegmentMaker(null); registerTrackAdder(null);
    vi.unstubAllGlobals();
});

const voice = () => getADTool('generateVoice')!;
const placed = () => useSegments.getState().segments;

describe('AD-F11 — generateVoice picks its ENGINE in `engine`, never in the voice field', () => {
    it('(a) engine "Eleven v4" → a voice shot placed on fal Eleven v4, picked BEFORE Make it', async () => {
        const r = await voice().run({ text: 'Maya, wait for me.', engine: 'Eleven v4' });
        expect(r.ok, r.message).toBe(true);
        expect(placed()).toHaveLength(1);
        expect(placed()[0].modelPick).toMatch(/^fal-elevenlabs-v4\|/);
        expect(pickAtMake).toHaveLength(1);
        expect(pickAtMake[0]).toMatch(/^fal-elevenlabs-v4\|/);
        expect(adGenerateVoice).not.toHaveBeenCalled();
    });

    it('(b) voiceId "Eleven v4 (via fal)" is an ENGINE → no voice call, same result as (a), said plainly', async () => {
        const r = await voice().run({ text: 'Maya, wait for me.', voiceId: 'Eleven v4 (via fal)' });
        expect(r.ok, r.message).toBe(true);
        expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes('/api/route-voice'))).toBe(false);
        expect(adGenerateVoice).not.toHaveBeenCalled();
        expect(placed()[0].modelPick).toMatch(/^fal-elevenlabs-v4\|/);
        expect(pickAtMake[0]).toMatch(/^fal-elevenlabs-v4\|/);
        expect(r.message).toMatch(/Eleven v4 \(via fal\) is an engine, not a voice — I used it as the engine\./);
    });

    it('(c) voiceId "Rachel" is a real voice → the voice path, unchanged', async () => {
        const r = await voice().run({ text: 'Maya, wait for me.', voiceId: 'Rachel', referenceAudio: undefined });
        expect(r.ok, r.message).toBe(true);
        // The named voice rides with the cell the pay card priced (best available on a fal key: Eleven v3 via fal).
        expect(adGenerateVoice).toHaveBeenCalledWith('Maya, wait for me.', { referenceAudio: undefined, voiceId: 'Rachel', cellId: 'fal-elevenlabs-tts|fal-ai/elevenlabs/tts/eleven-v3' });
        expect(placed()).toHaveLength(0);
    });

    it('a refused engine → ok:false with the reason, BEFORE any shot is placed (SOUND-GRID: the decider refuses first); nothing made', async () => {
        const r = await voice().run({ text: 'Maya, wait for me.', engine: 'OpenAI TTS-1' }); // needs an OpenAI key here
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/GPT-4o mini TTS · OpenAI can't run: needs an OpenAI key \(none in this browser/); // old name → its replacement
        expect(r.message).toMatch(/Your keys can run: Eleven v3 voice · fal/);
        expect(r.message).toMatch(/Nothing was spent/);
        expect(placed()).toHaveLength(0);
        expect(pickAtMake).toHaveLength(0);
    });

    it('the voiceId description forbids engine names; engine is a param', () => {
        const t = voice();
        expect(t.params.find((p) => p.id === 'voiceId')!.description).toMatch(/never an engine name/);
        expect(t.params.find((p) => p.id === 'engine')).toBeTruthy();
        expect(t.classification).toBe('costly'); // ask-first stays
    });
});

describe('isVoiceEngineName (pure)', () => {
    it.each(['Eleven v4 (via fal)', 'Eleven v4', 'eleven v3', 'OpenAI', 'fal-elevenlabs-v4', 'Eleven v4 voice (fal)', 'ElevenLabs v4'])('"%s" is an engine', (v) => {
        expect(isVoiceEngineName(v, CAPABILITY_MAP)).toBe(true);
    });
    it.each(['Rachel', 'Adam', '21m00Tcm4TlvDq8ikWAM', 'alloy'])('"%s" is a voice', (v) => {
        expect(isVoiceEngineName(v, CAPABILITY_MAP)).toBe(false);
    });
});

describe('(d) setVideoEngine goes through pickShotEngine (one write)', () => {
    it('picks by name on an existing voice shot and refuses an unknown shot with the old words', async () => {
        useSegments.getState().add({ id: 'seg-x', trackId: 'a', start: 0, duration: 2, job: 'text-to-speech' } as Segment);
        const r = await setVideoEngine.run({ segmentId: 'seg-x', engine: 'Eleven v4 voice (fal)' });
        expect(r.ok, r.message).toBe(true);
        expect(placed()[0].modelPick).toMatch(/^fal-elevenlabs-v4\|/);
        const same = await pickShotEngine('seg-x', 'best');
        expect(same.ok).toBe(true);
        expect(placed()[0].modelPick).toBeUndefined();
        const none = await setVideoEngine.run({ segmentId: 'nope', engine: 'best' });
        expect(none).toMatchObject({ ok: false, message: 'There is no shot "nope". Use readTimeline for the shot ids.' });
    });
});
