import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { joinDictation } from '@/components/assistant-director/AssistantDirectorOverlay';

// GPU test 2026-11-14: dictating into the AD box wiped what was already typed.
describe('AD dictation adds to the typed text, never replaces it', () => {
    it('keeps the typed base and appends the spoken words', () => {
        expect(joinDictation('Make Shot B', 'at night please')).toBe('Make Shot B at night please');
        expect(joinDictation('', 'hello')).toBe('hello');
        expect(joinDictation('typed', '')).toBe('typed');
    });
    it('the browser mic is wired through joinDictation with a base captured at mic start', () => {
        const src = fs.readFileSync('src/components/assistant-director/AssistantDirectorOverlay.tsx', 'utf8');
        expect(src).not.toMatch(/useMic\(setInput\b/);
        expect(src).toMatch(/joinDictation\(micBaseRef\.current, spoken\)/);
        expect(src).toMatch(/onStart\?\.\(\);/);
    });
});
