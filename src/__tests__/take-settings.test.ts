import { describe, it, expect } from 'vitest';
import { takeSettings, soundSettings } from '@/components/vpb/ltx/use-segment-runner';
import { assetTakeSchema } from '@ltx-editor/types/project-model';
import type { Segment } from '@/lib/segments';

/** A shot as the segment runner sees it. Only the fields shotSettings() reads matter here. */
const shot = (over: Partial<Segment> = {}): Segment => ({
    id: 'seg-1', timelineId: 'tl-1', trackId: 'tr-1',
    start: 0, duration: 5, job: 'text-to-video',
    prompt: 'A violinist plays alone on a dark stage', status: 'idle',
    ...over,
} as Segment);

describe('takeSettings — a take remembers what made it (Card R1)', () => {
    it('writes the settings as plain words', () => {
        const s = takeSettings(shot(), 'MiniMax H3 Max');
        expect(s.Model).toBe('MiniMax H3 Max');
        expect(s.Length).toBe('5.0 s');
        expect(s['Prompt rewrite']).toBe('Off');
        expect(s['Synced sound']).toBe('On');
        // leftovers-ad 14: the old '1080p (asked)' was the film size, removed 2026-11-25 (bae6f08d, shape-not-resolution) —
        // a shot with no size and no maker default says so plainly; it once wrote "undefined (asked)".
        expect(s.Resolution).toBe("the engine's own size (not reported)");
        expect(s.Resolution).not.toMatch(/undefined/);
        expect(s.Prompt).toContain('A violinist');
    });

    it('prefers the REAL picture size the engine reported', () => {
        const s = takeSettings(shot(), 'MiniMax H3 Max', { width: 1365, height: 768 });
        expect(s.Resolution).toBe('1365×768');
    });

    it('falls back to the resolution that was SENT when the engine reported none', () => {
        const s = takeSettings(shot({ resolution: '720p' }), 'MiniMax H3 Max');
        expect(s.Resolution).toBe('720p (asked)');
    });

    it('records Synced sound only as Off when the switch is explicitly off', () => {
        expect(takeSettings(shot({ syncAudio: false }), 'M')['Synced sound']).toBe('Off');
        expect(takeSettings(shot({ syncAudio: true }), 'M')['Synced sound']).toBe('On');
        expect(takeSettings(shot(), 'M')['Synced sound']).toBe('On');
    });

    it('records the prompt rewrite the router sent', () => {
        expect(takeSettings(shot({ promptRewrite: 'high' }), 'M')['Prompt rewrite']).toBe('high');
    });

    it('describes the take that was DRAWN, even after the panel changes', () => {
        const seg = shot({ resolution: '720p', promptRewrite: 'high' });
        const s = takeSettings(seg, 'MiniMax H3 Max');
        seg.resolution = '1080p';           // the owner moves the panel afterwards
        seg.promptRewrite = undefined;
        expect(s.Resolution).toBe('720p (asked)');
        expect(s['Prompt rewrite']).toBe('high');
    });

    it('records Prompt strength only when it was sent', () => {
        expect(takeSettings(shot(), 'M')).not.toHaveProperty('Prompt strength');
        expect(takeSettings(shot({ promptStrength: 0.8 }), 'M')['Prompt strength']).toBe('0.8');
    });

    it('truncates a long prompt instead of storing the whole thing', () => {
        const s = takeSettings(shot({ prompt: 'x'.repeat(400) }), 'M');
        expect(s.Prompt.length).toBe(120);
        expect(s.Prompt.endsWith('…')).toBe(true);
    });

    it('names an unknown engine rather than leaving the row empty', () => {
        expect(takeSettings(shot(), '').Model).toBe('Unknown engine');
    });
});

describe('takeSettings with NO shot behind the take (clip menu: Video to Video / New take)', () => {
    it('records only what that job really sent — no canvas rows invented', () => {
        const s = takeSettings(undefined, 'fal: veo', { width: 1280, height: 720 }, { prompt: 'make it night', lengthSec: 8.25 });
        expect(s).toEqual({ Model: 'fal: veo', Resolution: '1280×720', Length: '8.3 s', Prompt: 'make it night' });
        expect(s).not.toHaveProperty('Synced sound');
        expect(s).not.toHaveProperty('Prompt rewrite');
    });

    it('keeps the Model row when the engine reported no size and the caller sent no facts', () => {
        expect(takeSettings(undefined, 'fal: veo')).toEqual({ Model: 'fal: veo' });
    });
});

describe('soundSettings — a sound take remembers its own request', () => {
    it('carries no picture settings (its file is an audio track)', () => {
        const s = soundSettings(shot({ job: 'text-to-speech', voiceId: 'v-9' }), 'elevenlabs', 4.2);
        expect(s.Kind).toBe('Speech');
        expect(s.Voice).toBe('v-9');
        expect(s.Length).toBe('4.2 s');
        expect(s).not.toHaveProperty('Resolution');
        expect(s).not.toHaveProperty('Synced sound');
    });

    it('names music and sound effects honestly', () => {
        expect(soundSettings(shot({ job: 'text-to-music' }), 'm', 3).Kind).toBe('Music');
        expect(soundSettings(shot({ job: 'text-to-sfx' }), 'm', 3).Kind).toBe('Sound effect');
    });
});

describe('assetTakeSchema accepts a take with settings', () => {
    it('parses a take carrying the recorded settings', () => {
        const parsed = assetTakeSchema.parse({
            path: 'k:media-1', createdAt: 1,
            settings: { Model: 'MiniMax H3 Max', Resolution: '768p', Length: '5.0 s', 'Prompt rewrite': 'Off', 'Synced sound': 'On', Prompt: 'A violinist…' },
        });
        expect(parsed.settings?.Model).toBe('MiniMax H3 Max');
        expect(parsed.settings?.Resolution).toBe('768p');
    });

    it('still parses a take made before this card (settings are optional)', () => {
        const parsed = assetTakeSchema.parse({ path: 'k:media-1', createdAt: 1 });
        expect(parsed.settings).toBeUndefined();
    });
});
