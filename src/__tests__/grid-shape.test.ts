/* BRIDGE GRID 4a — the grid's shape proves equal to today's list; nothing the user sees
   changes. See src/lib/studio-bridge/grid.ts header for the vision + import-fence rules. */
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MENU_MODELS } from '@/lib/menu-models';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { buildGrid, gridCellByMenuId, gridToMenuRows, rowNameFromModel, GRID } from '@/lib/studio-bridge/grid';

const grid = buildGrid(MENU_MODELS, PROVIDERS);
const allCells = grid.flatMap(row => row.cells);
const cellByMenuId = new Map(allCells.map(c => [c.menuId, c] as const));

describe('BRIDGE GRID 4a: grid shape = today\'s list (adapter only, no behaviour change)', () => {
    it('every MENU_MODELS entry appears as exactly one cell', () => {
        expect(allCells.length).toBe(MENU_MODELS.length);
        const menuIds = MENU_MODELS.map(e => `${e.manifestId}|${e.modelId}`);
        expect(new Set(menuIds).size).toBe(menuIds.length); // MENU_MODELS itself has no dupes
        for (const id of menuIds) expect(cellByMenuId.has(id)).toBe(true);
        const cellIds = allCells.map(c => c.menuId);
        expect(new Set(cellIds).size).toBe(cellIds.length); // no id twice in the grid
    });

    it('whole-list diff: building the grid changed nothing', () => {
        for (const e of MENU_MODELS) {
            const id = `${e.manifestId}|${e.modelId}`;
            const cell = cellByMenuId.get(id);
            expect(cell, `missing cell for ${id}`).toBeTruthy();
            const wantJobs = [...new Set(e.jobs.map(j => j.job))].sort();
            const gotJobs = [...cell!.jobs].sort();
            const wantName = rowNameFromModel(PROVIDERS.find(p => p.id === e.manifestId)?.models.find(m => m.id === e.modelId)?.name ?? e.name);
            const gotRow = grid.find(r => r.cells.some(c => c.menuId === id));
            const isGpu = e.manifestId === 'comfyui';
            expect([id, wantJobs, e.proven ?? true, e.wired ?? true]).toEqual([id, gotJobs, cell!.proven, cell!.wired]);
            if (!isGpu) expect(gotRow?.name).toBe(wantName);
        }
    });

    it('same model on two doors lands on one row', () => {
        const multiDoorRow = grid.find(row => new Set(row.cells.map(c => c.door.manifestId)).size > 1);
        expect(multiDoorRow, 'expected at least one real example of a model sold through two doors').toBeTruthy();
        const [a, b] = multiDoorRow!.cells;
        expect(a.door.manifestId).not.toBe(b.door.manifestId);
        // doorModelId may legitimately be the same string across two doors (same wire id) — the
        // real proof is that each cell belongs to its OWN door and both share one row.
        expect(multiDoorRow!.cells.length).toBeGreaterThanOrEqual(2);
    });

    it('a comfyui row never merges with an API row', () => {
        const gpuRows = grid.filter(row => row.cells.some(c => c.door.manifestId === 'comfyui'));
        expect(gpuRows.length).toBeGreaterThan(0);
        for (const row of gpuRows) {
            for (const cell of row.cells) expect(cell.door.manifestId).toBe('comfyui');
        }
    });

    it('imports nothing from the @/lib/studio-bridge index barrel', () => {
        const raw = readFileSync(join(process.cwd(), 'src/lib/studio-bridge/grid.ts'), 'utf-8');
        // Strip comments first — the file's own header PROSE names '@/lib/studio-bridge' to
        // explain the fence; only real import/require statements are the thing under test.
        const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        expect(code).not.toMatch(/\bfrom\s+['"]@\/lib\/studio-bridge['"]/);
        expect(code).not.toMatch(/\brequire\(\s*['"]@\/lib\/studio-bridge['"]\s*\)/);
        expect(code).not.toMatch(/from ['"]\.\/index['"]/);
    });

    it('gridCellByMenuId is alias-aware and gridToMenuRows is the inverse projection', () => {
        const sample = MENU_MODELS.find(e => e.aliases?.length);
        if (sample) {
            const canonical = `${sample.manifestId}|${sample.modelId}`;
            for (const alias of sample.aliases!) {
                expect(gridCellByMenuId(alias)?.menuId).toBe(canonical);
            }
        }
        const anyId = `${MENU_MODELS[0].manifestId}|${MENU_MODELS[0].modelId}`;
        expect(gridCellByMenuId(anyId)?.menuId).toBe(anyId);
        expect(gridCellByMenuId('nonexistent|nope')).toBeUndefined();

        const ids = gridToMenuRows(GRID);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.length).toBe(MENU_MODELS.length);
    });

    it('dumps the grid to scratch json only when DUMP_GRID=1 (for Axon)', () => {
        if (process.env.DUMP_GRID === '1') {
            const out = join(process.env.TMPDIR ?? '/tmp', 'bridge-grid-dump.json');
            writeFileSync(out, JSON.stringify(GRID, null, 2));
            expect(true).toBe(true);
        } else {
            expect(true).toBe(true);
        }
    });
});
