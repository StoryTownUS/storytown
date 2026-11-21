/* TOOLS-B8 — the OUTPUT plan (pure): formats/quality from the grid, greyed never hidden,
   greyed can't be picked, summary words, ProRes note, Bridge price follows a tier. */
import { describe, it, expect } from 'vitest';
import {
    planFromOptions, outputPlan, applyOutputPick, outputSummary, stalePicks, withoutOutputPicks,
    proResNote, proResGbPerMin, outputPrice, priceWords, localOutputPlan, shotOutputView, currentPick, isProRes,
} from '@/components/vpb/tool-output';

const SEEDVR = { manifestId: 'fal-seedvr', modelId: 'seedvr2', name: 'SeedVR2' };
const STARLIGHT = { manifestId: 'fal-topaz-video-refine', modelId: 'topaz-upscale-video-generative', name: 'Topaz Starlight' };

describe('outputPlan from the grid (GRID-OUT outputOptions)', () => {
    it('SeedVR2: the three owner formats map to the maker wire words; GIF listed too', () => {
        const p = outputPlan(SEEDVR);
        expect(p.documented).toBe(true);
        expect(p.formats.map(f => [f.label, f.id, f.offered])).toEqual([
            ['MP4 H.264', 'X264 (.mp4)', true],
            ['ProRes 4444 .mov', 'PRORES4444 (.mov)', true],
            ['WebM', 'VP9 (.webm)', true],
            ['GIF (.gif)', 'GIF (.gif)', true],
        ]);
        expect(p.quality.map(q => q.label)).toEqual(['Low', 'Medium', 'High', 'Maximum']);
        expect(p.quality.every(q => q.offered)).toBe(true);
        // real pixels only where measured; the rest says so
        expect(p.sizes.find(s => s.id === '1080p')!.label).toMatch(/^\d+ × \d+$/);
        expect(p.sizes.find(s => s.id === '720p')!.label).toBe('720p (exact size shown after the first take)');
    });
    it('Topaz Starlight: no ProRes/WebM → greyed "not offered by", H.265 kept, tiers listed', () => {
        const p = outputPlan(STARLIGHT);
        const prores = p.formats.find(f => f.label === 'ProRes 4444 .mov')!;
        expect(prores).toMatchObject({ offered: false, why: 'not offered by Topaz Starlight' });
        expect(p.formats.find(f => f.label === 'WebM')!.offered).toBe(false);
        expect(p.formats.find(f => f.label === 'MP4 H.264')!).toMatchObject({ offered: true, id: 'H.264 (H264_output:true)' });
        expect(p.formats.some(f => f.id === 'H.265 (default)' && f.offered)).toBe(true);
        expect(p.quality.every(q => !q.offered)).toBe(true); // shown, greyed
        expect(p.tiers.map(t => t.id)).toContain('Starlight Fast 2');
    });
    it('undocumented engine → everything greyed, nothing invented', () => {
        const p = planFromOptions('Ghost', null);
        expect([...p.formats, ...p.quality].every(o => !o.offered)).toBe(true);
        expect(p.tiers).toEqual([]);
        expect(p.sizes).toEqual([]);
    });
});

describe('picks', () => {
    const p = outputPlan(STARLIGHT);
    it('a greyed option can NOT be picked (null → nothing written)', () => {
        const prores = p.formats.find(f => f.label === 'ProRes 4444 .mov')!;
        expect(applyOutputPick(p, {}, 'format', prores.id)).toBeNull();
        expect(applyOutputPick(p, {}, 'quality', 'quality-maximum')).toBeNull();
        expect(applyOutputPick(p, {}, 'format', 'made-up')).toBeNull();
    });
    it('an offered pick writes the maker word; Maker default clears it', () => {
        const s = applyOutputPick(p, { width: 1 }, 'tier', 'Starlight Fast 2')!;
        expect(s).toEqual({ width: 1, model: 'Starlight Fast 2' });
        expect(applyOutputPick(p, s, 'tier', '')).toEqual({ width: 1 });
    });
    it('summary words + ProRes detection', () => {
        const sv = outputPlan(SEEDVR);
        const s = { outputFormat: 'PRORES4444 (.mov)', outputQuality: 'maximum' };
        expect(outputSummary(sv, s, '3840 × 2160')).toBe('ProRes 4444 · Maximum · 3840 × 2160');
        expect(outputSummary(sv, {}, '3840 × 2160')).toBe('Maker default · 3840 × 2160');
        expect(isProRes(currentPick(sv, s, 'format'))).toBe(true);
    });
    it('switching engine: stale picks are named, withoutOutputPicks clears only output keys', () => {
        const s = { outputFormat: 'PRORES4444 (.mov)', width: 3840 };
        expect(stalePicks(p, s)).toEqual(['format "PRORES4444 (.mov)"']);
        expect(withoutOutputPicks({ ...s, outputQuality: 'low', model: 'x' })).toEqual({ width: 3840 });
    });
});

describe('ProRes big-file note', () => {
    it('scales with pixels (Apple ProRes 4444 ≈ 330 Mb/s at 1080p30)', () => {
        expect(proResGbPerMin(1920, 1080)).toBe(2.5);
        expect(proResGbPerMin(3840, 2160)).toBe(9.9);
        expect(proResNote({ w: 3840, h: 2160 })).toBe('large file (~9.9 GB/min) — saved to the Bin; counts toward cloud space');
        expect(proResNote(null)).toBe('large file (~2.5 GB/min at 1920 × 1080) — saved to the Bin; counts toward cloud space');
    });
});

describe('price = the Bridge (manifest costEstimator), follows a tier', () => {
    it('Starlight: Fast 2 tier is cheaper than the default quality tier', () => {
        const base = outputPrice(STARLIGHT, 'upscale-video', { width: 1920, height: 1080 });
        const fast = outputPrice(STARLIGHT, 'upscale-video', { width: 1920, height: 1080, model: 'Starlight Fast 2' });
        expect(base).not.toBeNull();
        expect(fast).not.toBeNull();
        expect(fast!.usd).toBeLessThan(base!.usd);
        expect(priceWords(base)).toMatch(/^\$\d+\.\d\d for 8 s \(example size\)$/);
    });
    it('no manifest → no price (never a guess)', () => {
        expect(outputPrice({ manifestId: 'no-such', modelId: 'x' }, 'upscale-video', {})).toBeNull();
        expect(priceWords(null)).toBe('no price yet');
    });
});

describe('local + shot views', () => {
    it('Merge (FFmpeg here): MP4 only, the rest greyed', () => {
        const p = localOutputPlan('FFmpeg (this browser)', 'mp4-h264');
        expect(p.formats.filter(f => f.offered).map(f => f.label)).toEqual(['MP4 H.264']);
        expect(p.formats.find(f => f.label === 'WebM')!.why).toBe('not offered by FFmpeg (this browser)');
    });
    it('shot view: never sendable yet; size says when pixels are not measured', () => {
        const v = shotOutputView({ manifestId: 'no-such', modelId: 'x', name: 'Kling' }, '1080p', '16:9');
        expect(v.canSend).toBe(false);
        expect(v.sizeLabel).toBe('16:9 · exact size shown after the first take');
        expect(v.plan.formats.every(f => !f.offered && f.why === 'not offered by Kling')).toBe(true);
    });
});
