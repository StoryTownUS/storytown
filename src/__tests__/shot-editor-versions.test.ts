/**
 * Job 31 — the storyboard picture editor shows THAT shot's own takes, never other shots' pictures,
 * and no "Original" tag: the take in use is "Selected", the others carry the tool that made them or nothing.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shotLightboxVersions, takeToolTag } from '@/components/vpb/shot-lightbox-versions';

const img = (url: string) => ({ url, provider: 'x', model: 'y', promptUsed: '', timestamp: 0 });
const cache: Record<string, string> = {
    'shot-img:p:1F:a': 'blob:1F-a', 'shot-img:p:1F:b': 'blob:1F-b', 'shot-img:p:1F:c': 'blob:1F-c',
    'shot-img:p:1C:a': 'blob:1C-a',
};
const lookup = (r: string) => cache[r];

const shot1F = { image: img('blob:1F-c'), imageHistory: [img('blob:1F-a'), img('blob:1F-b')], activeVersion: -1 };
const media1F = {
    imageVersions: ['shot-img:p:1F:a', 'shot-img:p:1F:b', 'shot-img:p:1F:c'],
    imageVersionMeta: [
        { ref: 'shot-img:p:1F:a', label: 'Take A' },
        { ref: 'shot-img:p:1F:b', label: 'Take B (inpaint)', box: { left: 0, top: 0, right: 1, bottom: 1 } },
        { ref: 'shot-img:p:1F:c', label: 'Take C (compose)', compose: { docKey: 'd', layerCount: 2, width: 1, height: 1 } },
    ],
};
const shot1C = { image: img('blob:1C-a'), imageHistory: [], activeVersion: -1 };
const media1C = { imageVersions: ['shot-img:p:1C:a'], imageVersionMeta: [{ ref: 'shot-img:p:1C:a', label: 'Take A' }] };

describe('shotLightboxVersions', () => {
    it('a shot with 3 takes → the strip has exactly those 3, in the card order', () => {
        const v = shotLightboxVersions(shot1F, media1F, lookup);
        expect(v.urls).toEqual(['blob:1F-a', 'blob:1F-b', 'blob:1F-c']);
        expect(v.selectedUrl).toBe('blob:1F-c');
    });

    it('another shot → only that shot\'s takes (nothing of 1F)', () => {
        const v = shotLightboxVersions(shot1C, media1C, lookup);
        expect(v.urls).toEqual(['blob:1C-a']);
        expect(v.urls.some(u => u.includes('1F'))).toBe(false);
    });

    it('tags each take with the tool from its saved record, never "Original"', () => {
        const v = shotLightboxVersions(shot1F, media1F, lookup);
        expect(v.tools).toEqual({ 'blob:1F-a': 'Generate', 'blob:1F-b': 'Inpaint', 'blob:1F-c': 'Compose' });
        expect(Object.values(v.tools)).not.toContain('Original');
    });

    it('the card\'s picked version is the selected one', () => {
        const v = shotLightboxVersions({ ...shot1F, activeVersion: 0 }, media1F, lookup);
        expect(v.selectedUrl).toBe('blob:1F-a');
    });

    it('a take with no record gets no tag (blank), not an invented one', () => {
        const v = shotLightboxVersions({ image: img('blob:loose'), imageHistory: [], activeVersion: -1 }, media1F, lookup);
        expect(v.tools).toEqual({});
        expect(takeToolTag(undefined)).toBeUndefined();
        expect(takeToolTag({ ref: 'r', label: 'Re-roll' })).toBeUndefined();
        expect(takeToolTag({ ref: 'r', label: 'Take D (edited)' })).toBe('Edited');
    });
});

describe('storyboard editor wiring (source)', () => {
    const vpb = readFileSync(join(process.cwd(), 'src/components/VisualPromptBuilder.tsx'), 'utf8');
    const iel = readFileSync(join(process.cwd(), 'src/components/ImageEditLightbox.tsx'), 'utf8') + readFileSync(join(process.cwd(), 'src/components/image-editor/VersionsStrip.tsx'), 'utf8'); // the strip lives in VersionsStrip (2026-11-26)

    it('keys the editor by the shot and passes that shot\'s own takes + tags', () => {
        expect(vpb).toMatch(/key=\{lbRowId \?\? `shot-\$\{vpb\.lightboxShotIndex\}`\}/);
        expect(vpb).toMatch(/priorVersions=\{lbVersions\.urls\}/);
        expect(vpb).toMatch(/versionTags=\{lbVersions\.tools\}/);
    });

    it('picking a kept version never saves a duplicate take', () => {
        const i = vpb.indexOf('if (recipe?.isSelection)');
        expect(i).toBeGreaterThan(0);
        const block = vpb.slice(i, vpb.indexOf('return;', i));
        expect(block).not.toMatch(/saveShotPictureTake/);
    });

    it('the versions strip has no "Original" tag; the version in use is "Selected"', () => {
        expect(iel).not.toMatch(/'Original'/);
        expect(iel).not.toMatch(/'Earlier'/);
        expect(iel).toMatch(/iel-vt-tag is-selected">Selected</);
    });
});
