/* ═══════════════════════════════════════════════════════════════
   GRID-OUT lock (t_10e7a7f8, owner 2026-11-07) — "an option shown must exist
   in the cell's schema." Every output option `outputOptions(cell)` surfaces
   must be exactly the manifest's own declared ModelSpec.outputOptions — never
   invented, merged from a sibling, or silently stale.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { GRID } from '@/lib/studio-bridge/grid';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { outputOptions, outputOptionsFor, cellsWithOutputOptions, outputOptionsWords } from '@/lib/studio-bridge/output-options';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

describe('GRID-OUT — outputOptions(cell) never shows an option outside the cell schema', () => {
    it('every cell with declared output options matches the manifest model verbatim (identity, not a copy)', () => {
        const found = cellsWithOutputOptions();
        expect(found.length).toBeGreaterThan(0); // the finishing-engine set below must be present
        for (const { cell, options } of found) {
            const manifest = getProviderById(cell.door.manifestId);
            expect(manifest).toBeTruthy();
            const model = manifest!.models.find((m) => m.id === cell.doorModelId);
            expect(model).toBeTruthy();
            // Reference identity — outputOptions() never builds a new object, only reads the model's own.
            expect(options).toBe(model!.outputOptions);
        }
    });

    it('every declared OutputOptions carries a real, dated source — never invented, never stale-blind', () => {
        for (const { cell, options } of cellsWithOutputOptions()) {
            expect(options.sourceUrl, `${cell.door.manifestId}|${cell.doorModelId} sourceUrl`).toMatch(/^https?:\/\//);
            expect(options.checkedAt, `${cell.door.manifestId}|${cell.doorModelId} checkedAt`).toMatch(ISO_DATE);
        }
    });

    it('every declared array field is non-empty — never an empty list standing in for "nothing to say"', () => {
        for (const { cell, options } of cellsWithOutputOptions()) {
            const arrays = ['formats', 'quality', 'writeMode', 'tiers', 'bitDepth', 'wireSizes'] as const;
            let anyPopulated = false;
            for (const key of arrays) {
                const v = options[key];
                if (v === undefined) continue;
                expect(v.length, `${cell.door.manifestId}|${cell.doorModelId}.${key} must be non-empty when present`).toBeGreaterThan(0);
                anyPopulated = true;
            }
            expect(anyPopulated, `${cell.door.manifestId}|${cell.doorModelId} declared outputOptions with no field populated`).toBe(true);
        }
    });

    it('a model with no declared outputOptions returns null — never a guessed default', () => {
        // fal-llm (text LLM) has no models[].outputOptions anywhere — must read null, not invent one.
        const manifest = getProviderById('fal-llm');
        expect(manifest).toBeTruthy();
        for (const model of manifest!.models) {
            if (model.outputOptions) continue; // would be caught by the identity test above if present
            expect(outputOptionsFor('fal-llm', model.id)).toBeNull();
        }
    });

    it('outputOptions(cell) and outputOptionsFor(manifestId, modelId) agree for every GRID cell', () => {
        for (const row of GRID) {
            for (const cell of row.cells) {
                expect(outputOptions(cell)).toBe(outputOptionsFor(cell.door.manifestId, cell.doorModelId));
            }
        }
    });

    it('the 6 TOOLS-C1/C2 finishing engines (upscale/refine/decompress/clean-plate/matte) each declare real output options', () => {
        const expectDeclared = (manifestId: string, modelId: string) => {
            const o = outputOptionsFor(manifestId, modelId);
            expect(o, `${manifestId}|${modelId} should have outputOptions`).toBeTruthy();
            return o!;
        };
        expect(expectDeclared('fal-seedvr', 'seedvr2').formats).toContain('PRORES4444 (.mov)');
        expect(expectDeclared('fal-topaz-video-refine', 'topaz-upscale-video-generative').tiers).toContain('Starlight Fast 2');
        expect(expectDeclared('fal-ltx-decompression', 'ltx-2-3-quality-decompression').wireSizes).toEqual(['480p', '720p']);
        expect(expectDeclared('fal-bria-clean-plate', 'bria-video-eraser').formats?.some((f) => f.toLowerCase().includes('prores'))).toBe(true);
        expect(expectDeclared('fal-bria-video-matte', 'bria-video-matte').formats?.some((f) => f.toLowerCase().includes('prores'))).toBe(true);
        expect(expectDeclared('fal-veed-video-matte', 'veed-video-matte').formats?.length).toBeGreaterThan(0);
    });

    it('the TOOLS-C2b coverage expansion (esrgan, topaz image upscale) each declare real output options', () => {
        const expectDeclared = (manifestId: string, modelId: string) => {
            const o = outputOptionsFor(manifestId, modelId);
            expect(o, `${manifestId}|${modelId} should have outputOptions`).toBeTruthy();
            return o!;
        };
        expect(expectDeclared('fal-esrgan', 'esrgan').formats).toContain('PNG (.png)');
        expect(expectDeclared('fal-topaz-upscale', 'topaz-generative-upscale').tiers).toContain('Wonder 3.5');
        // recraft-upscale/clarity-upscale (fal-skin.ts) publish no output-format choice at all —
        // must stay absent, never invented (GRID-OUT problem 2's "skip, never invent" rule).
        expect(outputOptionsFor('fal-recraft-upscale', 'recraft-crisp-upscale')).toBeNull();
        expect(outputOptionsFor('fal-clarity-upscale', 'clarity-upscaler')).toBeNull();
    });

    it('outputOptionsWords() never invents price and omits empty fields', () => {
        const words = outputOptionsWords({ manifestId: 'fal-test', modelId: 'test', formats: ['X264 (.mp4)'], sourceUrl: 'https://fal.ai/x', checkedAt: '2026-11-07' });
        expect(words).toBe('formats: X264 (.mp4)');
        expect(words).not.toMatch(/\$/);
        expect(outputOptionsWords(null)).toBe('output options: not documented yet');
    });

    // GRID-OUT review fix (2026-11-07, problem 1) — REAL PIXELS law: a maker's wire word
    // ('720p'/'1080p'/'2K'/'4K'/...) must never reach the user bare; it either resolves to the
    // real width×height for THIS door+model, or prints "(exact size shown after the first take)".
    it('outputOptionsWords() for fal-seedvr never shows a bare maker size label', () => {
        const words = outputOptionsWords(outputOptionsFor('fal-seedvr', 'seedvr2'));
        const labelRe = /\b(480|720|1080|1440|2160)p\b|\b[248]K\b/g;
        let m: RegExpExecArray | null;
        while ((m = labelRe.exec(words)) !== null) {
            const after = words.slice(m.index + m[0].length, m.index + m[0].length + 60);
            expect(after.startsWith(' (exact size shown after the first take)'), `"${m[0]}" in "${words}" must be followed by the unmeasured suffix`).toBe(true);
        }
        // 1080p is the one maker-sourced pixel size (pixel-table.ts) — must show real pixels.
        expect(words).toContain('1920×1080');
        // 720p/1440p/2160p have no maker-published pixel example — must show the honest fallback.
        expect(words).toContain('720p (exact size shown after the first take)');
        expect(words).toContain('1440p (exact size shown after the first take)');
        expect(words).toContain('2160p (exact size shown after the first take)');
    });

    // GRID-OUT review fix (2026-11-07, problem 3) — "an option shown exists in the maker's
    // schema": every word this module can print for a fal finishing engine must appear verbatim
    // in that endpoint's OWN saved llms.txt fixture (the text we actually read to write it).
    it('every fal finishing engine\'s outputOptions words are grep-able in its own saved llms.txt fixture', () => {
        const fixtureDir = path.join(process.cwd(), 'src/__tests__/fixtures/output-options');
        const slugFor: Record<string, string> = {
            'fal-seedvr': 'fal-ai-seedvr-upscale-video',
            'fal-flashvsr-plus': 'openimaginglab-flashvsr-plus', // UPRES LADDER 2026-12-08 (FlashVSR retired)
            'fal-seedance-2.5': 'bytedance-seedance-2.5-image-to-video', // UPRES LADDER 2026-12-08 (mp4/mov + 480p…4k)
            'fal-seedance-2.5-draft-complete': 'bytedance-seedance-2.5-draft-complete',
            'fal-topaz-video-refine': 'topaz-upscale-video-generative',
            'fal-topaz-video-generative-upscale': 'topaz-upscale-video-generative', // MORE UPSCALERS 2026-12-08 (same endpoint, Upscale-card door)
            'fal-ltx-decompression': 'fal-ai-ltx-2-3-quality-decompression',
            'fal-bria-clean-plate': 'bria-video-erase-mask',
            'fal-bria-video-matte': 'bria-video-background-removal',
            'fal-veed-video-matte': 'veed-video-background-removal',
            'fal-esrgan': 'fal-ai-esrgan',
            'fal-topaz-upscale': 'topaz-upscale-image-generative',
            'fal-bria-video-upscale': 'bria-video-increase-resolution',
            'fal-bria-erase-prompt': 'bria-video-erase-prompt',
            'fal-bria-erase-keypoints': 'bria-video-erase-keypoints',
            'fal-topaz-video-denoise': 'topaz-denoise-video',
            // TOPAZ-TRIO (2026-11-23): the maker pages fetched that day, saved verbatim.
            'fal-topaz-video-precision': 'topaz-upscale-video-precision',
            'fal-topaz-video-creative': 'topaz-upscale-video-creative',
            'fal-topaz-sdr-to-hdr': 'topaz-sdr-to-hdr-video',
            // fal-ltx-detailer declares no outputOptions (TOOLS-C5 review fix, 2026-11-08 —
            // its endpoint has no documented size/format enum; an earlier invented wireSizes
            // was removed) so it never reaches cellsWithOutputOptions() and needs no slug here.
        };
        for (const { cell, options } of cellsWithOutputOptions()) {
            if (!cell.door.manifestId.startsWith('fal')) continue;
            const slug = slugFor[cell.door.manifestId];
            expect(slug, `${cell.door.manifestId} needs a fixture slug mapping`).toBeTruthy();
            const text = fs.readFileSync(path.join(fixtureDir, `${slug}.txt`), 'utf8');
            expect(options.sourceUrl, `${cell.door.manifestId} sourceUrl`).toMatch(/^https:\/\//);
            expect(options.checkedAt, `${cell.door.manifestId} checkedAt`).toMatch(ISO_DATE);
            const words = [...(options.formats ?? []), ...(options.quality ?? []), ...(options.writeMode ?? []), ...(options.tiers ?? []), ...(options.bitDepth ?? []), ...(options.wireSizes ?? [])];
            for (const w of words) {
                // Strip the explanatory suffix in parens (e.g. 'H.264 (H264_output:true)' or
                // 'X264 (.mp4)') down to the maker's own enum token for the grep.
                const token = w.split(' (')[0].trim();
                const norm = (s: string) => s.toLowerCase().replace(/\./g, '');
                expect(norm(text).includes(norm(token)), `"${token}" (from "${w}", ${cell.door.manifestId}) not found in ${slug}.txt`).toBe(true);
            }
        }
    });
});
