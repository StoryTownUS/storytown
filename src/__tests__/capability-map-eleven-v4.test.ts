import { describe, it, expect } from 'vitest';
import { CAPABILITY_MAP } from '../lib/capability-map.data';

// BRIDGE-E3: Eleven v4 (via fal) must show in the voice engine menu / AD engine list.
// The map entry is what getEditorProviderOptions / the AD's voice tools read — without
// it, routeVoice() reaching the manifest (BRIDGE-E2) is still invisible in any menu.
describe('capability map: Eleven v4 (fal)', () => {
    const v4 = CAPABILITY_MAP.find((m) => m.manifestId === 'fal-elevenlabs-v4');
    const v3 = CAPABILITY_MAP.find((m) => m.manifestId === 'fal-elevenlabs-tts');

    it('has a fal-elevenlabs-v4 entry for the right endpoint', () => {
        expect(v4).toBeDefined();
        expect(v4?.modelId).toBe('fal-ai/elevenlabs/tts/eleven-v4');
        expect(v4?.keyNeeded).toBe('fal');
    });

    it('fal-elevenlabs-v4 offers the text-to-speech job', () => {
        const jobs = v4?.jobs.map((j) => j.job) ?? [];
        expect(jobs).toContain('text-to-speech');
    });

    it('every job on fal-elevenlabs-v4 cites a real fal source', () => {
        expect(v4?.sources.length).toBeGreaterThan(0);
        for (const s of v4?.sources ?? []) {
            expect(s).toMatch(/^https:\/\/fal\.ai\//);
        }
    });

    it('leaves the existing Eleven v3 (fal) entry unchanged', () => {
        expect(v3).toBeDefined();
        expect(v3?.modelId).toBe('fal-ai/elevenlabs/tts/eleven-v3');
        expect(v3?.keyNeeded).toBe('fal');
        expect(v3?.jobs.map((j) => j.job)).toContain('text-to-speech');
    });

    it('v3 and v4 are distinct manifest entries (both visible, neither shadows the other)', () => {
        expect(v4?.manifestId).not.toBe(v3?.manifestId);
        expect(v4?.modelId).not.toBe(v3?.modelId);
    });
});
