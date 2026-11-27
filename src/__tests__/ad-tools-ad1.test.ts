/**
 * TOOLS-AD1 — the AD reads the GRID's truth about engines, never "no engine" for a job the grid
 * carries engines for; and a job with engines but NO canvas card (clean plate, colorize, HDR)
 * says exactly that ("has engines, there's no card for it on the canvas yet"), never "can run here".
 * Plus: Grade has its AD door (TOOLS-H2 — pinned here so the card's two holes stay closed together).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    getToolCardAdder: () => () => { throw new Error('must not place a card'); },
}));

import { GRID } from '@/lib/studio-bridge/grid';
import { gridJobs, resolveToolJob, toolEnginesText, NO_ENGINE_TOOLS } from '@/lib/assistant-director/ad-tool-engines';
import { jobWords, canvasCardJobs, hasNoCanvasCard, MATTE_CARD_JOB, listModelsText } from '@/lib/assistant-director/ad-model-catalog';
import { addToolCard, TOOL_CARD_KINDS } from '@/lib/assistant-director/ad-muybridge-tools';
import { FINISHING_CARDS, FINISHING_KINDS } from '@/components/vpb/finishing-cards';
import { GRADE_CARD } from '@/components/vpb/grade-card';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

const ROOT = process.cwd();
const ctx = (keys: string[]): TruthContext => ({ keyBag: new Set(keys), gpuReachable: false, today: '2026-11-07' });
const cellsOf = (job: string) => GRID.flatMap((r) => r.cells).filter((c) => (c.jobs as string[]).includes(job));

describe('TOOLS-AD1 hole 1 — no "no engine" for any grid job with engines (loop over the grid)', () => {
    const jobs = gridJobs().filter((j) => cellsOf(j).length > 0);
    it('the grid really has engines for refine, decompress and clean plate (the owner\'s three)', () => {
        for (const j of ['refine', 'decompress', 'clean-plate']) expect(jobs, j).toContain(j);
    });
    it.each(jobs.map((j) => [j]))('%s: its words, its id and its label all resolve to engines', (j) => {
        for (const w of [j, jobWords(j), jobWords(j).toUpperCase()]) {
            expect(resolveToolJob(w).kind, `${j} via "${w}"`).not.toBe('no-engine');
        }
        expect(NO_ENGINE_TOOLS.map((t) => t.label.toLowerCase())).not.toContain(jobWords(j).toLowerCase());
    });
    it('the owner\'s words: Refine Details, Decompression, Clean plate → their grid jobs', () => {
        const want: Record<string, string> = { 'Refine Details': 'refine', 'refine details': 'refine', Decompression: 'decompress', decompression: 'decompress', 'Clean plate': 'clean-plate', 'clean plate': 'clean-plate' };
        for (const [w, job] of Object.entries(want)) {
            const r = resolveToolJob(w);
            expect(r.kind, w).toBe('engines');
            if (r.kind === 'engines') expect(r.queries.map((q) => q.job), w).toContain(job);
        }
    });
    it('Merge still truly has no engine (it is done in the browser) — that answer stays', () => {
        expect(resolveToolJob('merge').kind).toBe('no-engine');
        expect(NO_ENGINE_TOOLS.map((t) => t.tool)).toContain('merge');
    });
});

describe('TOOLS-AD1 — engines but no canvas card: say exactly that', () => {
    it('the card jobs come from the card tables (Matte + Grade + every finishing card)', () => {
        expect(canvasCardJobs()).toEqual([MATTE_CARD_JOB, GRADE_CARD.job, ...FINISHING_KINDS.map((k) => FINISHING_CARDS[k].job)]);
        expect(readFileSync(join(ROOT, 'src/components/vpb/MuybridgeMatteNode.tsx'), 'utf8')).toContain(`toolEngines('${MATTE_CARD_JOB}'`);
        for (const j of ['refine', 'decompress', 'upscale-video', 'grade']) expect(hasNoCanvasCard(j), j).toBe(false);
    });
    it('clean plate has engines but no card → "has engines, no card on the canvas yet", never "can run here"', () => {
        expect(hasNoCanvasCard('clean-plate')).toBe(true);
        const res = toolEnginesText('clean plate', ctx(['falKey']));
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        expect(res.text).toMatch(/Clean plate has engines, but there's no card for it on the canvas yet/);
        expect(res.text).not.toMatch(/no engine yet|can run here|can run in this browser now/);
        expect(res.text).toMatch(/none can run yet \(no card on the canvas\)/);
    });
    it('refine / decompression keep their normal "can run here" list (they have cards)', () => {
        for (const w of ['refine details', 'decompression']) {
            const res = toolEnginesText(w, ctx(['falKey']));
            expect(res.ok, w).toBe(true);
            if (res.ok) expect(res.text, w).not.toMatch(/no card|no engine yet/);
        }
    });
    it('the model shelf\'s finishing line marks the cardless jobs, and never counts them as "can run now"', () => {
        const { text } = listModelsText(ctx(['falKey']), { medium: 'video' });
        const line = text.split('\n').find((l) => /^ {2}clean plate: /.test(l));
        expect(line, text.slice(0, 400)).toBeDefined();
        expect(line).toMatch(/ \(no card on the canvas yet\)$/);
        expect(line).not.toMatch(/can run now/);
        const refine = text.split('\n').find((l) => /^ {2}refine: /.test(l));
        expect(refine).toBeDefined();
        expect(refine).not.toMatch(/no card/);
    });
    it('addToolCard "clean plate" says engines exist but no card — not "which tool card?"', async () => {
        const r = await addToolCard.run({ kind: 'clean plate', clipId: 'c1' } as never);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/^Clean plate has engines, but there's no card for it on the canvas yet/);
        expect(r.message).toContain(TOOL_CARD_KINDS.join(', '));
    });
});

describe('TOOLS-AD1 hole 2 — Grade has its AD door (the same tool-card tools as the others)', () => {
    it('grade is a tool-card kind of addToolCard / makeToolCard', () => {
        expect(TOOL_CARD_KINDS).toContain('grade');
    });
});
