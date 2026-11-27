import { describe, it, expect } from 'vitest';
import { isClaim } from '@/lib/assistant-director/ad-honesty';

// Live 2026-11-26 (autopilot slips re-test, Storyboard, Gemini 3.6 Flash): the AD wrote
// "Shot 1C is now configured for Text to Video using script words only." beside a setShotFormat call that FAILED —
// the lead line stayed on screen above "didn't work", because "configured" was not a done-word.
describe('slips: "is now configured / switched / restored" beside a failed step is a claim', () => {
    it.each([
        'Shot 1C is now configured for Text to Video using script words only.',
        'Shot 1C is switched to Text to Video.',
        'Shot 1C is restored to Image to Video.',
        "I've configured Shot 1C for words only.",
    ])('claim: %s', (s) => { expect(isClaim(s)).toBe(true); });

    it.each([
        'Shot 1C is not configured for Text to Video yet.',
        'Shall I configure Shot 1C for Text to Video?',
        'Engine: Kling 4.0 Flash',
    ])('not a claim: %s', (s) => { expect(isClaim(s)).toBe(false); });
});
