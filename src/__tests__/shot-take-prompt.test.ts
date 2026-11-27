import { describe, it, expect } from 'vitest';
import { takePrompt } from '@/lib/shot-take-prompt';
import type { ShotMedia } from '@/lib/schema';

describe('takePrompt', () => {
    it('returns the prompt for the matching ref', () => {
        const media: ShotMedia = {
            imageVersions: ['shot-img:p1:s1:take1', 'shot-img:p1:s1:take2'],
            imageVersionMeta: [
                { ref: 'shot-img:p1:s1:take1', generatedAt: 1000, label: 'Take A', prompt: 'A beautiful sunset over the ocean' },
                { ref: 'shot-img:p1:s1:take2', generatedAt: 2000, label: 'Take B', prompt: 'A dramatic stormy sky' },
            ],
        };
        
        expect(takePrompt(media, 'shot-img:p1:s1:take1')).toBe('A beautiful sunset over the ocean');
        expect(takePrompt(media, 'shot-img:p1:s1:take2')).toBe('A dramatic stormy sky');
    });

    it('returns undefined for an unknown ref', () => {
        const media: ShotMedia = {
            imageVersions: ['shot-img:p1:s1:take1'],
            imageVersionMeta: [
                { ref: 'shot-img:p1:s1:take1', generatedAt: 1000, label: 'Take A', prompt: 'Test prompt' },
            ],
        };
        
        expect(takePrompt(media, 'shot-img:p1:s1:unknown')).toBeUndefined();
    });

    it('picks by ref when metas are in a different order than imageVersions', () => {
        const media: ShotMedia = {
            imageVersions: ['shot-img:p1:s1:take1', 'shot-img:p1:s1:take2', 'shot-img:p1:s1:take3'],
            imageVersionMeta: [
                { ref: 'shot-img:p1:s1:take3', generatedAt: 3000, label: 'Take C', prompt: 'Third take prompt' },
                { ref: 'shot-img:p1:s1:take1', generatedAt: 1000, label: 'Take A', prompt: 'First take prompt' },
                { ref: 'shot-img:p1:s1:take2', generatedAt: 2000, label: 'Take B', prompt: 'Second take prompt' },
            ],
        };
        
        // Should find by ref, not by array position
        expect(takePrompt(media, 'shot-img:p1:s1:take1')).toBe('First take prompt');
        expect(takePrompt(media, 'shot-img:p1:s1:take2')).toBe('Second take prompt');
        expect(takePrompt(media, 'shot-img:p1:s1:take3')).toBe('Third take prompt');
    });

    it('returns undefined when media is undefined', () => {
        expect(takePrompt(undefined, 'shot-img:p1:s1:take1')).toBeUndefined();
    });

    it('returns undefined when imageVersionMeta is missing', () => {
        const media: ShotMedia = {
            imageVersions: ['shot-img:p1:s1:take1'],
        };
        
        expect(takePrompt(media, 'shot-img:p1:s1:take1')).toBeUndefined();
    });

    it('returns undefined when ref is undefined', () => {
        const media: ShotMedia = {
            imageVersions: ['shot-img:p1:s1:take1'],
            imageVersionMeta: [
                { ref: 'shot-img:p1:s1:take1', generatedAt: 1000, label: 'Take A', prompt: 'Test prompt' },
            ],
        };
        
        expect(takePrompt(media, undefined)).toBeUndefined();
    });

    it('returns undefined when prompt is not saved for a take', () => {
        const media: ShotMedia = {
            imageVersions: ['shot-img:p1:s1:take1'],
            imageVersionMeta: [
                { ref: 'shot-img:p1:s1:take1', generatedAt: 1000, label: 'Take A' },
            ],
        };
        
        expect(takePrompt(media, 'shot-img:p1:s1:take1')).toBeUndefined();
    });
});
