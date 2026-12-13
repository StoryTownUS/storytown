/* UPRES LADDER lock (owner 2026-12-08: "any model we currently have, we must offer all the possibilities, from draft
   to 8K" · "just one door"). Every video-making GRID model has ladder facts read from its manifest; /observability and
   the Muybridge Finish row / size list read the SAME function (upres-ladder `videoLadder`); the finish + upscale go
   through ONE runner door (`upscale4k` via `registerUpscaleMaker`), which the AD calls too. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { videoLadder, videoLadderModels, ladderWords, upscaleEngineMaxes } from '@/lib/studio-bridge/upres-ladder';
import { buildModelMatrix } from '@/lib/observability/model-matrix';
import { finishMenu } from '@/components/vpb/ltx/finish-choices';
import { makerDraftRows, makerDraftOf, draftExpiredWords } from '@/lib/maker-draft';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('UPRES LADDER — draft to 8K for every video model', () => {
    it('every video-making GRID model has ladder facts from its manifest (draft + max native + upscale)', () => {
        const models = videoLadderModels();
        expect(models.length).toBeGreaterThan(10);
        const missing = models.filter((m) => {
            const l = videoLadder(m.manifestId, m.modelId);
            return !l.draft || !l.maxNative || !l.maxUpscale;
        }).map((m) => m.menuId);
        expect(missing).toEqual([]);
    });

    it('an 8K upscale engine exists, and only engines whose maker allows it reach 4320', () => {
        const maxes = upscaleEngineMaxes();
        expect(maxes.some((e) => e.shortEdge === 4320)).toBe(true);
        expect(maxes.every((e) => e.shortEdge >= 1080 && e.shortEdge <= 4320)).toBe(true);
    });

    it('Seedance 2.5: maker draft at 854 × 480, native up to 4K, finished natively, 8K by upscale', () => {
        const l = videoLadder('fal-seedance-2.5', 'seedance-2.5');
        expect(l.draft).toMatchObject({ kind: 'maker', text: '854 × 480', validDays: 14 });
        expect(l.maxNative?.text).toBe('3840 × 2160');
        expect(l.finish?.sizes.map((s) => s.text)).toEqual(['1920 × 1080', '3840 × 2160']);
        expect(l.maxUpscale?.text).toBe('7680 × 4320');
    });

    it('FLUX 3: maker draft, finished natively by draft-enhance', () => {
        const l = videoLadder('fal-flux3', 'flux-3');
        expect(l.draft?.kind).toBe('maker');
        expect(l.finish?.door).toBe('fal-flux3-draft-enhance|flux-3-draft-enhance');
    });

    it('the Models page reads the SAME ladder function (no second list)', () => {
        const video = buildModelMatrix().kinds.find((k) => k.kind === 'video');
        const cells = video!.rows.flatMap((r) => Object.values(r.cells));
        const seed = cells.find((c) => c.manifestId === 'fal-seedance-2.5' && c.modelIds.includes('seedance-2.5'));
        expect(seed?.ladder).toContain(ladderWords(videoLadder('fal-seedance-2.5', 'seedance-2.5')));
        expect(src('src/lib/observability/model-matrix.ts')).toMatch(/ladderWords\(videoLadder\(/);
        const fin = buildModelMatrix().kinds.find((k) => k.kind === 'finishing')!;
        expect(fin.rows.flatMap((r) => Object.values(r.cells)).some((c) => c.upscaleMax === '7680 × 4320')).toBe(true);
    });

    it('Muybridge reads the same function (size list, Finish row, runner)', () => {
        for (const f of ['src/components/vpb/SegmentSettings.tsx', 'src/components/vpb/ltx/finish-choices.ts', 'src/components/vpb/ltx/use-segment-runner.ts']) {
            expect(src(f), f).toMatch(/videoLadder\(/);
        }
    });

    it('ONE finish door: the Finish row, the event and the AD all reach upscale4k', () => {
        const runner = src('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).toMatch(/registerUpscaleMaker\(\(id, target\) => upscale4k\(id, target\)\)/);
        expect(src('src/components/vpb/ltx/finish-choices.ts')).toMatch(/storytown:upscale-segment-4k/);
        expect(src('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/upscale\(segmentId,/);
    });
});

describe('maker draft facts live with the take', () => {
    const now = Date.parse('2026-12-08T00:00:00Z');
    it('rows round-trip (id + made-at + deployment)', () => {
        const rows = makerDraftRows({ keeps: 'draft_id', value: 'abc', deployment: 'us' }, 'fal-seedance-2.5|seedance-2.5', now);
        const f = makerDraftOf(rows);
        expect(f).toMatchObject({ pick: 'fal-seedance-2.5|seedance-2.5', draftId: 'abc', deployment: 'us', madeAt: now });
    });
    it('an old draft is refused in plain words after its valid days', () => {
        const f = makerDraftOf(makerDraftRows({ keeps: 'draft_id', value: 'abc' }, 'fal-seedance-2.5|seedance-2.5', now))!;
        expect(draftExpiredWords(f, 14, 'Seedance 2.5', now + 2 * 86400e3)).toBeNull();
        expect(draftExpiredWords(f, 14, 'Seedance 2.5', now + 15 * 86400e3)).toMatch(/14 days/);
    });
    // FINISH vs UPSCALE (owner GO 2026-12-08): Finish… = the SAME model re-makes the take; a model with no finish has no row.
    it('Finish…: a draft take offers its maker\'s finish sizes in real pixels; a plain take of a model with no finish → null', () => {
        const rows = makerDraftRows({ keeps: 'draft_id', value: 'abc' }, 'fal-seedance-2.5|seedance-2.5', now);
        const d = finishMenu({ pick: 'fal-seedance-2.5|seedance-2.5', takeSettings: rows, aspect: '16:9', now: now + 2 * 86400e3 })!;
        expect(d.header).toBe('Finish with Seedance 2.5');
        expect(d.rows.map((c) => c.label)).toEqual(['1920 × 1080', '3840 × 2160', '3840 × 2160 · mov']);
        expect(d.foot).toBe('Draft made 2 days ago · 12 days left to finish');
        expect(d.rows.every((c) => !/\b(4K|8K|480p|720p|1080p)\b/.test(c.label))).toBe(true);
        const old = finishMenu({ pick: 'fal-seedance-2.5|seedance-2.5', takeSettings: rows, aspect: '16:9', now: now + 15 * 86400e3 })!;
        expect(old.rows.every((c) => c.off === 'Draft expired — make a new draft')).toBe(true);
        expect(finishMenu({ pick: 'fal-seedance-2.5|seedance-2.5', takeSettings: { Resolution: '1920×1080' }, aspect: '16:9', now })).toBeNull();
        expect(finishMenu({ pick: 'fal-minimax-h3|minimax-h3', takeSettings: { Resolution: '1280×720' }, aspect: '16:9', now })).toBeNull();
    });
});
