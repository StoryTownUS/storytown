/* BRIDGE GRID 4b — the SOURCE FLIP: the grid becomes the ONE list, MENU_MODELS is read off it.
   Nothing the user sees changes. See src/lib/studio-bridge/grid.ts header for the flip's rules. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MENU_MODELS } from '@/lib/menu-models';
import { GRID } from '@/lib/studio-bridge/grid';
import fixture from './fixtures/menu-models-before-4b.json';

type FixtureRow = [string, string, string[], boolean, boolean, string[], string, string];

function projectToday(models: readonly { manifestId: string; modelId: string; name: string;
    jobs: { job: string }[]; proven?: boolean; wired?: boolean; aliases?: string[];
    keyNeeded: string; provider: string }[]): FixtureRow[] {
    return models.map(m => [
        `${m.manifestId}|${m.modelId}`,
        m.name,
        [...new Set(m.jobs.map(j => j.job))].sort(),
        m.proven ?? true,
        m.wired ?? true,
        m.aliases ?? [],
        m.keyNeeded,
        m.provider,
    ]);
}

describe('BRIDGE GRID 4b: grid is the source, MENU_MODELS is a window onto it', () => {
    it('today\'s MENU_MODELS, projected the same way, equals the frozen fixture EXACTLY (ids, order, fields)', () => {
        const projected = projectToday(MENU_MODELS);
        expect(projected).toEqual(fixture as FixtureRow[]);
    });

    it('MENU_MODELS is exactly menuModelsFromGrid(GRID) — same objects, same order', () => {
        // BRIDGE GRID 4c review fix: GRID also carries `routedOnly` cells folded in from the
        // same-model door table (VIDEO_SAME_MODEL_DOORS) — real doors, but never a MENU_MODELS
        // entry (menus must not change in that card). Exclude them from this count/order check.
        const everyCell = GRID.flatMap(row => row.cells).filter(c => !c.routedOnly);
        expect(everyCell.length).toBe(MENU_MODELS.length);
        // MENU_MODELS[i] must be the grid cell's own menuModel, round-tripped by sourceIndex —
        // never a value rebuilt independently from the grid's narrower display fields.
        const bySourceIndex = [...everyCell].sort((a, b) => a.sourceIndex - b.sourceIndex);
        for (let i = 0; i < MENU_MODELS.length; i++) {
            expect(bySourceIndex[i].menuModel).toBe(MENU_MODELS[i]);
        }
    });

    it('grid.ts does NOT import MENU_MODELS (the menu-models.ts value) — only its builder', () => {
        const raw = readFileSync(join(process.cwd(), 'src/lib/studio-bridge/grid.ts'), 'utf-8');
        // Strip comments first — the file's own header PROSE discusses MENU_MODELS to explain
        // the fence it enforces; only real import/require statements are the thing under test.
        const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        expect(code).not.toMatch(/\bimport\s*\{[^}]*\bMENU_MODELS\b[^}]*\}\s*from/);
        expect(code).not.toMatch(/\bfrom\s+['"]@\/lib\/studio-bridge['"]/);
        expect(code).not.toMatch(/\brequire\(\s*['"]@\/lib\/studio-bridge['"]\s*\)/);
        // grid.ts must not import '../menu-models' AT ALL — that file imports GRID back from
        // here, so importing from it would restore the cycle that crashed module load (TDZ).
        expect(code).not.toMatch(/\bfrom\s+['"]\.\.\/menu-models['"]/);
        // It DOES import the builder from its own cycle-free module — the whole point of the flip.
        expect(code).toMatch(/\bimport\s*\{[^}]*\bbuildMenuModels\b[^}]*\}\s*from\s*['"]\.\.\/menu-models-builder['"]/);
    });

    it('the grid itself still has no duplicate/missing cells (grid-shape invariant holds post-flip)', () => {
        // BRIDGE GRID 4c review fix: `routedOnly` cells (same-model door table) add real doors
        // that were never a MENU_MODELS entry — they don't count against this parity check,
        // but their ids must still never collide with a real cell's id (checked below too).
        const allCells = GRID.flatMap(row => row.cells);
        const ids = allCells.map(c => c.menuId);
        expect(new Set(ids).size).toBe(ids.length);
        expect(allCells.filter(c => !c.routedOnly).length).toBe(MENU_MODELS.length);
    });
});
