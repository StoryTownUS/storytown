/* Bridge S4 (Axon, 2026-11-06) — sound through the Bridge + the owner's exact-model rule. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

import { routeSfx, routeMusic, routeVoice } from '@/lib/ai/audio-router';
import { elevenlabsManifest } from '@/lib/studio-bridge/manifests/elevenlabs';
import { getProviderById } from '@/lib/studio-bridge/registry';

const K = 'k'.repeat(40);
const bag = (o: Record<string, string>) => o as never;

beforeEach(() => { fetchMock.mockReset(); });

describe('fal sound engines are Bridge manifests', () => {
    it.each(['fal-elevenlabs-v3', 'fal-elevenlabs-sfx', 'fal-cassette-sfx', 'fal-elevenlabs-music', 'fal-stable-audio-25'])(
        '%s is registered and fal-keyed', (id) => {
            const m = getProviderById(id);
            expect(m?.auth.envVar).toBe('FAL_KEY');
            expect(m?.asyncLifecycle).toBeTruthy();
        });
    it('ElevenLabs music body keeps the old settings', () => {
        const w = getProviderById('fal-elevenlabs-music')!.requestTransformer({ type: 'audio', capability: 'music-generation',
            prompt: 'slow strings', duration: 20, providerOptions: { genre: 'noir', instrumental: true } } as never);
        expect(w.url).toBe('https://queue.fal.run/fal-ai/elevenlabs/music');
        expect(w.body).toEqual({ prompt: 'noir — slow strings', music_length_ms: 20000, force_instrumental: true });
    });
});

describe('ElevenLabs on its own key: sound effects go to the sound endpoint, not the voice', () => {
    it('sound-effects → /v1/sound-generation (it used to read the description aloud)', () => {
        const w = elevenlabsManifest.requestTransformer({ type: 'audio', capability: 'sound-effects', prompt: 'door creak', duration: 3 } as never);
        expect(w.url).toMatch(/\/v1\/sound-generation$/);
        expect(w.body).toEqual({ text: 'door creak', duration_seconds: 3, model_id: 'eleven_text_to_sound_v3' }); // SFX v3 (v2 is still the API default)
    });
});

describe('exact-model rule for sound', () => {
    it('picked ElevenLabs SFX (its own key), fal key only → refused, names the fal cell; the door is part of the cell (SOUND-GRID)', async () => {
        await expect(routeSfx({ capability: 'text-to-sfx', prompt: 'door creak', durationSec: 3, preferredProvider: 'elevenlabs-sfx' }, bag({ FAL_KEY: K })))
            .rejects.toThrow(/SFX v3 · ElevenLabs can't run[\s\S]*SFX v3 · fal[\s\S]*won't swap/);
        expect(fetchMock).not.toHaveBeenCalled();
    });
    it('picked the fal cell, fal key only → runs exactly it', async () => {
        fetchMock.mockImplementation(async (input: unknown) => {
            const url = typeof input === 'string' ? input : String((input as { url?: string })?.url ?? input);
            if (url.startsWith('https://queue.fal.run/fal-ai/elevenlabs/sound-effects/v3')) return new Response(JSON.stringify({ request_id: 'r1', status_url: 'https://s', response_url: 'https://o' }));
            if (url === 'https://s') return new Response(JSON.stringify({ status: 'COMPLETED' }));
            if (url === 'https://o') return new Response(JSON.stringify({ audio: { url: 'https://cdn/a.mp3' } }));
            throw new Error('unexpected ' + url);
        });
        const r = await routeSfx({ capability: 'text-to-sfx', prompt: 'door creak', durationSec: 3, cellId: 'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v2' }, bag({ FAL_KEY: K }));
        expect(r.cellId).toBe('fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v3'); // a saved v2 cell runs SFX v3 (RETIRED-MODELS-SWAP)
        expect(r.cost).toBeCloseTo(0.006, 6); // 3 s × $0.002
        expect(r.audioUrl).toBe('https://cdn/a.mp3');
    });
    it('picked Stable Audio music, Stability key only → loud error, never ElevenLabs Music', async () => {
        await expect(routeMusic({ capability: 'text-to-music', prompt: 'x', preferredProvider: 'fal-stable-audio' }, bag({ STABILITY_API_KEY: K })))
            .rejects.toThrow(/Stable Audio 2.5 · fal can't run[\s\S]*won't swap in another engine/);
        expect(fetchMock).not.toHaveBeenCalled();
    });
    it('picked engine fails → loud, no second model tried', async () => {
        fetchMock.mockResolvedValue(new Response('boom', { status: 500 }));
        await expect(routeMusic({ capability: 'text-to-music', prompt: 'x', preferredProvider: 'fal-elevenlabs-music' }, bag({ FAL_KEY: K })))
            .rejects.toThrow(/ElevenLabs Music/);
        expect(fetchMock.mock.calls.every(([u]) => !String(u).includes('stable-audio'))).toBe(true);
    });
    it('picked ElevenLabs voice with an OpenAI key too → still ElevenLabs (used to run top priority)', async () => {
        fetchMock.mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
        const r = await routeVoice({ capability: 'text-to-speech', text: 'hello', preferredProvider: 'elevenlabs-tts' }, bag({ OPENAI_API_KEY: K, ELEVENLABS_API_KEY: K }));
        expect(r.cellId).toBe('elevenlabs|eleven_multilingual_v2');
        expect(r.provider).toBe('Eleven Multilingual v2 · ElevenLabs');
        expect(String(fetchMock.mock.calls[0][0])).toContain('api.elevenlabs.io/v1/text-to-speech/');
    });
});
