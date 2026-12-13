// TAKE LABELS (owner GO 2026-12-08: "yes the take needs that info"; real pixels always, never "1872p"/"720p"/"4K").
// Every take picker says "Take 4 · 4420 × 1872 · Finished with Kling O3 4K Edit" through ONE function (take-label
// `takeLabel`), and no Muybridge size badge renders a size as "<n>p".
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { takeLabel, takeHowWords, takeSizeWords, MADE_WITH } from '@/components/vpb/ltx/take-label';
import { selectClipResolutionFromAssets } from '@ltx-editor/views/editor/editor-selectors';
import type { Asset, TimelineClip } from '@ltx-editor/types/project-model';

const P = /\d{3,4}p\b/;
const src = (f: string) => readFileSync(path.join(process.cwd(), f), 'utf8');

describe('take labels — one function, real pixels', () => {
    it('size = the take\'s measured pixels, else "size unknown" (never the asked size)', () => {
        expect(takeSizeWords({ width: 4420, height: 1872 })).toBe('4420 × 1872');
        expect(takeSizeWords({ settings: { Resolution: '720p (asked)' } })).toBe('size unknown');
        expect(takeSizeWords(undefined)).toBe('size unknown');
    });
    it('how = the take\'s own record, in the model name it recorded', () => {
        expect(takeLabel(4, { width: 4420, height: 1872, settings: { Model: 'Kling O3 4K Edit', 'Finished from': 'take 3 (Kling O3 4K Edit)' } }))
            .toBe('Take 4 · 4420 × 1872 · Finished with Kling O3 4K Edit');
        expect(takeHowWords({ Model: 'Kling 3.0 Pro · movement: on' })).toBe('made by Kling 3.0 Pro');
        expect(takeHowWords({ Model: 'Kling O3 Edit', [MADE_WITH]: 'Reimagine' })).toBe('Reimagined with Kling O3 Edit');
        expect(takeHowWords({ Model: 'SeedVR2', [MADE_WITH]: 'Upscale' })).toBe('Upscaled with SeedVR2');
        expect(takeHowWords({ Model: 'LTX Upscale 2x' })).toBe('Upscaled with LTX Upscale 2x');
        expect(takeLabel(1, {})).toBe('Take 1 · size unknown');
    });
    it('every label is in pixels — never "<n>p"', () => {
        for (const t of [{ width: 1920, height: 1080 }, { settings: { Resolution: '1080p' } }, { settings: { Resolution: '854×480', Model: 'x' } }])
            expect(takeLabel(2, t)).not.toMatch(P);
    });
});

describe('Muybridge size badges — real pixels, no "<n>p" / "4K"', () => {
    it('the timeline clip badge label is W × H', () => {
        for (const [w, h] of [[3840, 2160], [4420, 1872], [1280, 720], [854, 480]]) {
            const assets = [{ id: 'a', type: 'video', path: 'p', width: w, height: h, createdAt: 0 } as unknown as Asset];
            const r = selectClipResolutionFromAssets(assets, { id: 'c', assetId: 'a', type: 'video' } as unknown as TimelineClip);
            expect(r?.label).toBe(`${w} × ${h}`);
        }
    });
    it('no take picker / size badge source builds a "<n>p" size from a number', () => {
        for (const f of [
            'src/vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx',
            'src/vendor/ltx-editor/frontend/views/editor/editor-selectors.ts',
            'src/components/vpb/ltx/StoryTownMenuItems.tsx',
            'src/components/vpb/SegmentCard.tsx',
            'src/components/vpb/ltx/use-shot-takes.ts',
            'src/components/vpb/ltx/take-label.ts',
            'src/components/vpb/ltx/use-segment-runner.ts',
        ]) expect(src(f), f).not.toMatch(/\$\{[^}]+\}p\b/);
    });
    it('every take picker reads takeLabel (shot card list, clip menu, the AD\'s take words + take switch)', () => {
        expect(src('src/components/vpb/ltx/use-shot-takes.ts')).toMatch(/takeLabel\(/);
        expect(src('src/components/vpb/SegmentCard.tsx')).toMatch(/takes\.labels\.map/);
        expect(src('src/components/vpb/ltx/StoryTownMenuItems.tsx')).toMatch(/takeLabel\(/);
        expect(src('src/components/vpb/ltx/muybridge-handle.ts')).toMatch(/labels: live\.takes\.map\(\(k, i\) => takeLabel\(/);
        expect(src('src/components/vpb/ltx/use-clip-ai.ts')).toMatch(/label: takeLabel\(/);
    });
});
