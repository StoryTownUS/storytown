/**
 * TOOLS-H5 (Axon's AD walk-through 2026-11-08): readToolEngines for a CLIP tells the truth.
 * 1. Grade for a clip = the Grade card's own list (toolEngines(job, ctx, {medium:'video'})) — never the
 *    pictures-only Color Correction engine. No shot = unchanged.
 * 2. Upscale for a clip = the clip list only (the picture list is skipped). No shot = both lists.
 * 3. Every row prints its OUTPUT formats from the same outputPlan the tool cards read.
 * 4. The header prints the shot's real pixels (1280×704), never its label (720p).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GRID } from '@/lib/studio-bridge/grid';
import { cellBaseFacts } from '@/lib/studio-bridge/cell-facts';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import { toolEnginesText, NAMED_JOB_TOOLS, type ShotFacts } from '@/lib/assistant-director/ad-tool-engines';
import { outputPlan } from '@/components/vpb/tool-output';

const ROOT = join(__dirname, '..', '..');
const ALL_FIELDS = new Set(GRID.flatMap((r) => r.cells).map((c) => cellBaseFacts(c).keyField).filter((f): f is string => !!f));
const ctx: TruthContext = { keyBag: ALL_FIELDS, gpuReachable: true, today: '2026-11-08' };
const shot: ShotFacts = { name: 'Shot 2', durationSec: 5, resolution: '720p', aspect: '16:9', width: 1280, height: 704 };

const ok = (r: ReturnType<typeof toolEnginesText>) => {
    if (!r.ok) throw new Error(r.text);
    return r;
};

describe('TOOLS-H5 — Grade for a clip: video engines only', () => {
    it('with a shot, no Color Correction row; the rows ARE the Grade card\'s own list', () => {
        const r = ok(toolEnginesText('grade', ctx, { shot }));
        expect(r.lists.length).toBe(1);
        const names = r.lists[0].rows.map((x) => x.name);
        expect(names.some((n) => /color correction/i.test(n))).toBe(false);
        expect(r.text).not.toMatch(/Color Correction/i);
        // The same call MuybridgeGradeNode.tsx makes.
        expect(r.lists[0].rows.map((x) => x.id)).toEqual(toolEngines('grade', ctx, { medium: 'video' }).map((e) => e.cell.menuId));
    });
    it('without a shot, Color Correction is still listed (unchanged)', () => {
        const r = ok(toolEnginesText('grade', ctx));
        expect(r.lists[0].rows.some((x) => /color correction/i.test(x.name))).toBe(true);
    });
    it('the clip narrowing is the Grade card\'s own filter (its source still asks medium video)', () => {
        const src = readFileSync(join(ROOT, 'src/components/vpb/MuybridgeGradeNode.tsx'), 'utf8');
        expect(src).toMatch(/toolEngines\(GRADE_CARD\.job, truthCtx, \{ medium: 'video' \}\)/);
        expect(NAMED_JOB_TOOLS.find((t) => t.tool === 'grade')?.clipMedium).toBe('video');
    });
});

describe('TOOLS-H5 — Upscale for a clip: one list', () => {
    it('with a shot: exactly ONE list, the clip one', () => {
        const r = ok(toolEnginesText('upscale', ctx, { shot }));
        expect(r.lists.map((l) => l.query.job)).toEqual(['upscale-video']);
    });
    it('without a shot: both lists (unchanged)', () => {
        const r = ok(toolEnginesText('upscale', ctx));
        expect(r.lists.map((l) => l.query.job)).toEqual(['upscale-video', 'upscale-image']);
    });
    it('a picture job named directly for a clip says so loudly (no picture list priced as a clip)', () => {
        const r = toolEnginesText('upscale-image', ctx, { shot });
        expect(r.ok).toBe(false);
        expect(r.text).toMatch(/pictures/i);
    });
});

describe('TOOLS-H5 — every row names its output formats (the same outputPlan the cards read)', () => {
    it('an upscale engine that offers ProRes shows outputs: … PRORES4444', () => {
        const r = ok(toolEnginesText('upscale', ctx, { shot }));
        const rows = r.lists[0].rows;
        const flash = rows.find((x) => /flashvsr/i.test(x.name));
        expect(flash, 'FlashVSR in the clip upscale list').toBeTruthy();
        for (const row of rows) {
            const [manifestId, modelId] = row.id.split('|');
            const want = outputPlan({ manifestId, modelId, name: row.name }).formats.filter((p) => p.offered).map((p) => p.short).join('/');
            expect(row.outputs, row.id).toBe(want);
        }
        expect(flash!.outputs.toUpperCase().replace(/\s+/g, '')).toContain('PRORES4444');
        const line = r.text.split('\n').find((l) => l.includes(flash!.name))!;
        expect(line).toMatch(/· outputs: .*ProRes 4444/i);
        // An engine that offers nothing says so in plain words: per row when at least half the list offers a
        // format, else ONCE under the list (UPRES 2026-12-08 — fold limit on the big lists).
        const none = rows.filter((x) => !x.outputs);
        if (none.length * 2 <= rows.length) {
            for (const row of none) expect(r.text.split('\n').find((l) => l.includes(`. ${row.name} ·`))).toMatch(/· outputs: maker default only$/);
        } else {
            expect(r.text).toContain('(an engine with no "outputs" word: maker default only)');
            for (const row of none) expect(r.text.split('\n').find((l) => l.includes(`. ${row.name} ·`))).not.toMatch(/· outputs:/);
        }
    });
    it('a list where no engine offers a format says "maker default only" ONCE (fold limit), not per row', () => {
        const r = ok(toolEnginesText('image-to-video', ctx));
        if (r.lists[0].rows.every((x) => !x.outputs)) {
            expect(r.text).not.toMatch(/· outputs:/);
            expect(r.text.match(/outputs: maker default only/g)?.length).toBe(1);
        }
    });
});

describe('TOOLS-H5 — header size is real pixels', () => {
    it('a 1280×704 shot prints 1280×704, never 720p', () => {
        const r = ok(toolEnginesText('upscale', ctx, { shot }));
        const head = r.text.split('\n')[0];
        expect(head).toContain('1280×704');
        expect(head).not.toContain('720p');
    });
    it('a shot with only a label prints "exact size shown after the first take", never the label (TOOLS-AD4)', () => {
        const r = ok(toolEnginesText('upscale', ctx, { shot: { name: 'Shot 2', durationSec: 5, resolution: '480p' } }));
        expect(r.text.split('\n')[0]).toContain('exact size shown after the first take');
        expect(r.text.split('\n')[0]).not.toContain('480p');
    });
});
