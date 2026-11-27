import { describe, it, expect } from 'vitest';
import { voiceProviderFor } from '@/components/vpb/ltx/voice-pick';

describe('voiceProviderFor', () => {
    it('passes through v4', () => {
        expect(voiceProviderFor('fal-elevenlabs-v4')).toBe('fal-elevenlabs-v4');
    });
    it('passes through v3', () => {
        expect(voiceProviderFor('fal-elevenlabs-tts')).toBe('fal-elevenlabs-tts');
    });
    it('passes through openai', () => {
        expect(voiceProviderFor('openai')).toBe('openai');
    });
    it('returns undefined for unknown', () => {
        expect(voiceProviderFor('some-other-engine')).toBeUndefined();
    });
    it('returns undefined for undefined', () => {
        expect(voiceProviderFor(undefined)).toBeUndefined();
    });
});
