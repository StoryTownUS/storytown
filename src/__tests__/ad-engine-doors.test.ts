/* BRIDGE GRID 4d — the AD's engine list names the door (via fal / via OpenRouter) from the grid.
   Pure tests: engineRows carries `door` from the real GRID; listVideoEngines' words ("via <door>")
   only fire when the SAME model sits on more than one door in the list; setVideoEngine's lookup
   (engineRowFor) accepts "<name> via <door>" as an exact pick and lists it in an ambiguous refusal. */
import { describe, it, expect } from 'vitest';
import { GRID } from '@/lib/studio-bridge/grid';
import { engineRows, engineRowFor, engineDisplayName, type EngineRow } from '@/lib/assistant-director/ad-muybridge-tools';

// Pick a REAL grid row with >=2 doors (never hard-code an id — the live model lineup rotates).
const multiDoorRow = GRID.find((r) => r.cells.length >= 2 && new Set(r.cells.map((c) => c.door.doorName)).size >= 2);
if (!multiDoorRow) throw new Error('fixture needs a GRID row with >=2 doors — none found; pick another signal or ask Axon');

type Ranked = Parameters<typeof engineRows>[0][number];
const rankedFor = (cell: (typeof multiDoorRow.cells)[number]): Ranked => ({
    model: { manifestId: cell.door.manifestId, modelId: cell.doorModelId, name: multiDoorRow.name, keyNeeded: cell.door.keyField },
    spec: { pricePerSec: null },
    unlocked: true,
    fit: null,
});
const multiRows = (): EngineRow[] => engineRows(multiDoorRow.cells.map(rankedFor), { machine: 'GPU', reachable: null });

describe('BRIDGE GRID 4d — engineRows carries the door', () => {
    it('two rows of one model on two doors each carry their OWN door (never guessed, never swapped into name)', () => {
        const rows = multiRows();
        expect(rows.length).toBe(multiDoorRow.cells.length);
        for (const r of rows) {
            expect(r.door, r.id).toBeTruthy();
            expect(r.name).toBe(multiDoorRow.name); // name stays the maker's official name — never the door
        }
        const doors = new Set(rows.map((r) => r.door));
        expect(doors.size, 'each row has a distinct door').toBe(rows.length);
    });

    it('an id with no grid cell omits `door` (no guess) — GPU rows say "your GPU"', () => {
        const noGrid = engineRows(
            [{ model: { manifestId: 'nobody', modelId: 'x', name: 'Nobody X', keyNeeded: 'fal' }, spec: {}, unlocked: true, fit: null }],
            { machine: 'GPU', reachable: null },
        );
        expect(noGrid[0].door).toBeUndefined();
        const gpuRow = engineRows(
            [{ model: { manifestId: 'comfyui', modelId: 'whatever', name: 'Local Thing', keyNeeded: 'comfyui' }, spec: {}, unlocked: true, fit: null }],
            { machine: 'Your 3090', reachable: true },
        );
        expect(gpuRow[0].door).toBe('your GPU');
    });
});

describe('BRIDGE GRID 4d — listVideoEngines words ("via <door>")', () => {
    it('every row of a same-named multi-door model shows "<name> via <door>"', () => {
        const rows = multiRows();
        for (const r of rows) expect(engineDisplayName(rows, r)).toBe(`${r.name} — via ${r.door}`);
    });

    it('a single-door row in its OWN list keeps plain words — unchanged', () => {
        const rows = multiRows();
        const solo = rows[0];
        expect(engineDisplayName([solo], solo)).toBe(solo.name);
    });
});

describe('BRIDGE GRID 4d — setVideoEngine accepts "<name> via <door>"', () => {
    it('"<name> via <door>" (case-insensitive) picks the exact one row', () => {
        const rows = multiRows();
        const target = rows[0];
        const got = engineRowFor(rows, `${target.name} via ${target.door}`.toUpperCase(), true);
        expect('row' in got && got.row?.id).toBe(target.id);
    });

    it('the plain name is still refused when ambiguous, listing "<name> · <door> — <id>" one per line (owner 2026-11-14)', () => {
        const rows = multiRows();
        const got = engineRowFor(rows, rows[0].name, true);
        expect('refused' in got).toBe(true);
        if ('refused' in got) {
            for (const r of rows) {
                expect(got.refused).toContain(r.id);
                expect(got.refused).toContain(`- ${r.name} · ${r.door} — ${r.id}`);
            }
        }
    });
});
