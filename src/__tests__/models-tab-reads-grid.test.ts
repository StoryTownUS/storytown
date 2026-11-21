import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { buildModelGrid, MODEL_TOOLS } from '@/lib/observability/model-grid';
import { GRID } from '@/lib/studio-bridge/grid';
import { CAPABILITY_TO_JOB } from '@/lib/menu-models-builder';
import type { Capability } from '@/lib/studio-bridge/types';

// BRIDGE GRID 4c — the owner's Models tab is a WINDOW onto the Bridge's one list
// (studio-bridge/grid.ts GRID), never its own second list, for the 8 picture/video tools.
const GRID_TOOLS: Capability[] = [
    'text-to-video', 'image-to-video', 'keyframed-start-end', 'keyframed-multi',
    'video-to-video', 'audio-to-video', 'text-to-image', 'instruct-edit',
];
const LEGACY_TOOLS: Capability[] = ['lipsync', 'text-to-speech', 'music-generation', 'sound-effects', 'llm-chat'];

const doorId = (d: { manifestId: string; modelId: string }) => `${d.manifestId}|${d.modelId}`;

describe('models tab reads the grid (no second list)', () => {
    const grid = buildModelGrid();
    const byTool = new Map(grid.map((t) => [t.tool, t]));

    it('every MODEL_TOOLS entry is covered by exactly one of GRID_TOOLS/LEGACY_TOOLS', () => {
        expect(new Set([...GRID_TOOLS, ...LEGACY_TOOLS])).toEqual(new Set(MODEL_TOOLS.map((t) => t.tool)));
    });

    describe.each(GRID_TOOLS)('%s', (tool) => {
        const job = CAPABILITY_TO_JOB[tool];

        it('has a mapped menu Job', () => {
            expect(job).toBeTruthy();
        });

        it('(a) every tab model+door for this tool exists in GRID for that job', () => {
            const tabModels = byTool.get(tool)!.models;
            for (const m of tabModels) {
                const gridRow = GRID.find((r) => r.name === m.name);
                expect(gridRow, `tab model "${m.name}" (${tool}) has no GRID row of the same name`).toBeTruthy();
                const gridDoorIds = new Set(
                    gridRow!.cells.filter((c) => c.jobs.includes(job!)).map((c) => `${c.door.manifestId}|${c.doorModelId}`),
                );
                for (const d of m.doors) {
                    expect(gridDoorIds.has(doorId(d)), `tab door ${doorId(d)} on "${m.name}" (${tool}) is not a GRID cell for job "${job}"`).toBe(true);
                }
            }
        });

        it('(a) every GRID cell for that job appears in the tab', () => {
            const tabDoorIds = new Set(byTool.get(tool)!.models.flatMap((m) => m.doors.map(doorId)));
            for (const row of GRID) {
                for (const cell of row.cells) {
                    if (!cell.jobs.includes(job!)) continue;
                    const id = `${cell.door.manifestId}|${cell.doorModelId}`;
                    expect(tabDoorIds.has(id), `GRID cell ${id} (row "${row.name}", job "${job}") is missing from the tab`).toBe(true);
                }
            }
        });
    });

    it('(b) lip-sync/voice/music/sound-effects/writing are byte-identical to the pre-4c fixture', () => {
        const fixture: [string, string, string[], string[], string | null, string | null][] = JSON.parse(
            readFileSync(join(__dirname, 'fixtures', 'models-tab-before-4c.json'), 'utf8'),
        );
        for (const tool of LEGACY_TOOLS) {
            const before = fixture.filter((row) => row[0] === tool).map(([, name, labels, ids, provenOn, price]) => ({
                name, labels: [...labels].sort(), ids: [...ids].sort(), provenOn, price,
            }));
            const after = byTool.get(tool)!.models.map((m) => ({
                name: m.name,
                labels: [...new Set(m.doors.map((d) => d.label))].sort(),
                ids: [...m.doors.map(doorId)].sort(),
                provenOn: m.provenOn,
                price: m.price,
            }));
            expect(after, `tool "${tool}" (LEGACY) must equal the pre-4c fixture exactly`).toEqual(before);
        }
    });

    it('(c) model-grid.ts source no longer reads VIDEO_SAME_MODEL_DOORS / VIDEO_ENGINE_NAMES', () => {
        const src = readFileSync(join(__dirname, '..', 'lib', 'observability', 'model-grid.ts'), 'utf8');
        expect(src).not.toMatch(/VIDEO_SAME_MODEL_DOORS/);
        expect(src).not.toMatch(/VIDEO_ENGINE_NAMES/);
        expect(src).not.toMatch(/from '@\/lib\/ai\/video-router'/);
    });
});
