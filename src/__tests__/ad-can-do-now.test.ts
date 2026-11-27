import { describe, it, expect } from 'vitest';
import { buildStateReport, canDoNowLines, type StateReportInput } from '@/lib/assistant-director/ad-state-report';
import { audioProvidersFor } from '@/lib/ai/audio-router';

const base: StateReportInput = {
    projectName: 'Test', path: '/visualize', timeline: null, openShotId: null, selectedShotIds: [],
    scenes: 1, storyboardShots: 2, storyboardShotsWithPicture: 1, askedAboutShot: null,
};

describe('honesty #2 — the AD is told what it can really do right now', () => {
    it('a job with no engine says NO and points to Settings → API keys', () => {
        const t = canDoNowLines({ ...base, engines: { pictures: ['Nano Banana 2'], music: [] } }).join('\n');
        expect(t).toMatch(/pictures: yes — Nano Banana 2/);
        expect(t).toMatch(/music: NO — none of the director's keys can make music.*Settings → API keys/);
    });
    it('a job whose read failed is left out — never a false "no key"', () => {
        const t = canDoNowLines({ ...base, engines: { pictures: ['Nano Banana 2'] } }).join('\n');
        expect(t).not.toMatch(/^\s+voices:/m);
    });
    it('Muybridge closed → its tools are not offered as ready', () => {
        expect(canDoNowLines(base).join('\n')).toMatch(/Muybridge tools .*not until Muybridge is open/);
    });
    it('the rule against invented choices + the screenplay limit are always in the report', () => {
        const t = buildStateReport(base);
        expect(t).toMatch(/Never invent a name, a menu or a button/);
        // AD-T2b: the limit is deleting/changing WRITTEN text; adding (writeSceneLines) is possible.
        expect(t).toMatch(/Not possible in this version: deleting or changing other text already written in the screenplay/);
        expect(t).toMatch(/I can't do that right now, because/);
    });
    it('only an unreachable local engine → NO right now, never "yes"', () => {
        const t = canDoNowLines({ ...base, engines: { pictures: ["ComfyUI — OFF: your computer isn't reachable, NOT usable now"] } }).join('\n');
        expect(t).toMatch(/pictures: NO right now — ComfyUI — OFF/);
    });
    it('ElevenLabs through the fal key: voices, sound effects AND music are real choices (the decider\'s ready cells)', () => {
        expect(audioProvidersFor('text-to-speech', { FAL_KEY: 'k' })).toContain('fal-elevenlabs-tts|fal-ai/elevenlabs/tts/eleven-v3');
        expect(audioProvidersFor('text-to-sfx', { FAL_KEY: 'k' })).toContain('fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v3');
        expect(audioProvidersFor('text-to-music', { FAL_KEY: 'k' })).toContain('fal-elevenlabs-music|fal-ai/elevenlabs/music');
    });
    it('ElevenLabs through its own key: voices + sound effects', () => {
        expect(audioProvidersFor('text-to-speech', { ELEVENLABS_API_KEY: 'k' })).toContain('elevenlabs|eleven_multilingual_v2');
        expect(audioProvidersFor('text-to-sfx', { ELEVENLABS_API_KEY: 'k' })).toContain('elevenlabs|eleven_text_to_sound_v3');
    });
    it('no keys → no sound engines (never a fake yes)', () => {
        expect(audioProvidersFor('text-to-music', {})).toEqual([]);
    });
    it('every ready sound engine has plain words for the director (the decider names it)', async () => {
        const { soundWords } = await import('@/lib/studio-bridge/sound-cell');
        for (const job of ['text-to-speech', 'text-to-sfx', 'text-to-music'] as const) {
            const all = audioProvidersFor(job, { FAL_KEY: 'k', ELEVENLABS_API_KEY: 'k', OPENAI_API_KEY: 'k', COMFYUI_URL: 'k' });
            expect(all.length, job).toBeGreaterThan(0);
            for (const k of all) expect(soundWords(k), k).toMatch(/ · /);
        }
    });
    it('long engine lists are shortened, not dumped', () => {
        const t = canDoNowLines({ ...base, engines: { pictures: Array.from({ length: 9 }, (_, n) => `M${n}`) } }).join('\n');
        expect(t).toMatch(/M5, \+3 more/);
    });
});
