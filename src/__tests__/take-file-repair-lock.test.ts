/** LOCK — TAKE FILE REPAIR (owner GO 2026-12-11). The old pinAssetPath bug saved earlier takes of a session under ANOTHER
 *  take's media key. A one-time repair on load (flag in the saved cut) points each take back at its OWN file, only from
 *  records of THAT take; ambiguous → untouched + "file may be wrong — check"; logged with old key (`repairedFrom`);
 *  a second load changes nothing. */
import { describe, it, expect } from 'vitest';
import { repairTakeFiles, FILE_CHECK, FILE_MAY_BE_WRONG, FILE_REPAIRED, TAKE_FILE_REPAIR_V, type RepairCut } from '@/components/vpb/ltx/take-file-repair';
import { MAKER_FOUND_IN } from '@/components/vpb/ltx/take-label';
import { takeNeedsRecipe, withTakeRecipe, takeHeaderName } from '@/components/vpb/ltx/take-label';

const T = Date.parse('2026-12-10T12:00:00Z');
const key = (ms: number, r: string) => `edit-take-video:p1:${ms}-${r}`;
const k1 = key(T - 5_000, 'aaa'), k2 = key(T + 120_000 - 4_000, 'bbb'), k3 = key(T + 240_000 - 3_000, 'ccc');
const take = (at: number, extra: Record<string, unknown> = {}) => ({ path: '', createdAt: at, width: 640, height: 360, ...extra });

function cut(takeKeys: Record<number, string>, takes = [take(T), take(T + 120_000, { settings: { Model: 'Day to Night', [MAKER_FOUND_IN]: 'Bin recipe' } }), take(T + 240_000)]): RepairCut {
    const asset = { id: 'a1', type: 'video', path: '', prompt: 'Shot 1A', createdAt: T, takes, activeTakeIndex: 1 } as never;
    return { project: { assets: [asset], timelines: [{ clips: [{ id: 'c1', assetId: 'a1' }] }] }, mediaKeys: { a1: takeKeys[1] }, takeKeys: { a1: takeKeys } };
}

describe('take-file-repair-lock', () => {
    it('3 takes, two saved with the 3rd\'s key → each back on its OWN key, old key kept, filler re-runs', () => {
        const { cut: out, record } = repairTakeFiles(cut({ 0: k3, 1: k3, 2: k3 }), { versions: [], binKeys: [k1, k2, k3] });
        expect(out.takeKeys!.a1).toEqual({ 0: k1, 1: k2, 2: k3 });
        expect(out.mediaKeys!.a1).toBe(k2);                                         // the active take's key follows
        const t = out.project.assets![0].takes!;
        expect(t.map((x) => x.repairedFrom)).toEqual([k3, k3, undefined]);
        expect(t[1].settings?.[FILE_CHECK]).toBe(FILE_REPAIRED);
        expect(t[1].settings?.Model).toBeUndefined();                               // the filler's guess off the wrong file
        expect(t[1].width).toBeUndefined();                                         // measured again
        expect(takeNeedsRecipe(t[1])).toBe(true);
        expect(t[2].settings?.[FILE_CHECK]).toBeUndefined();                        // the owner is untouched
        expect(record!.changed.map((c) => [c.take, c.from, c.to])).toEqual([[1, k3, k1], [2, k3, k2]]);
        expect(record!.changed[0].evidence).toMatch(/Bin take file/);
        expect(record!.flagged).toEqual([]);
    });

    it('a version record of THAT take (landed within a minute) is evidence too', () => {
        const binDrop = 'bin-gen:p1:xyz';
        const { cut: out } = repairTakeFiles(cut({ 0: k1, 1: k1, 2: k3 }), { versions: [{ clipId: 'c1', mediaKey: binDrop, madeBy: 'Day to Night', at: T + 120_400 }], binKeys: [k1, k3, binDrop] });
        expect(out.takeKeys!.a1).toEqual({ 0: k1, 1: binDrop, 2: k3 });
    });

    it('ambiguous (two files could be it) or no record → untouched + flagged, never a guess', () => {
        const kX = key(T + 120_000 - 9_000, 'xxx');
        const { cut: out, record } = repairTakeFiles(cut({ 0: k1, 1: k1, 2: k1 }), { versions: [], binKeys: [k1, k2, kX] });
        expect(out.takeKeys!.a1).toEqual({ 0: k1, 1: k1, 2: k1 });
        const t = out.project.assets![0].takes!;
        expect(t[1].settings?.[FILE_CHECK]).toBe(FILE_MAY_BE_WRONG);
        expect(t[2].settings?.[FILE_CHECK]).toBe(FILE_MAY_BE_WRONG);
        expect(t[0].settings?.[FILE_CHECK]).toBeUndefined();                        // its own key (k1 fits its landing)
        expect(record!.flagged.map((f) => f.take)).toEqual([2, 3]);
        expect(record!.changed).toEqual([]);
    });

    it('a key held by another take elsewhere is never a candidate', () => {
        const other = { id: 'a2', type: 'video', path: '', prompt: '', createdAt: T, takes: [take(T + 119_000)] } as never;
        const c = cut({ 0: k1, 1: k1, 2: k3 });
        c.project.assets!.push(other); c.takeKeys!.a2 = { 0: k2 };
        const { cut: out } = repairTakeFiles(c, { versions: [], binKeys: [k1, k2, k3] });
        expect(out.takeKeys!.a1[1]).toBe(k1);
        expect(out.project.assets![0].takes![1].settings?.[FILE_CHECK]).toBe(FILE_MAY_BE_WRONG);
    });

    it('second load = no changes (the flag), and a clean cut gets the flag with nothing changed', () => {
        const first = repairTakeFiles(cut({ 0: k3, 1: k3, 2: k3 }), { versions: [], binKeys: [k1, k2, k3] }).cut;
        expect(first.takeFileRepair?.v).toBe(TAKE_FILE_REPAIR_V);
        const again = repairTakeFiles(first, { versions: [], binKeys: [k1, k2, k3] });
        expect(again.record).toBeNull();
        expect(again.cut).toBe(first);
        const clean = repairTakeFiles(cut({ 0: k1, 1: k2, 2: k3 }), { versions: [], binKeys: [k1, k2, k3] });
        expect(clean.record).toMatchObject({ changed: [], flagged: [] });
        expect(clean.cut.takeKeys).toEqual({ a1: { 0: k1, 1: k2, 2: k3 } });
    });
});

describe('take-file-repair-lock — v2: a repaired take\'s maker + size come from its OWN evidence (Axon live check)', () => {
    // a cut v1 already repaired: Take 2 re-pointed, but it still carries the OLD file's maker + size (v1 kept a Model
    // with no "Maker found in" row, and the strict filler never re-checks such a Model)
    const at = T + 120_400;
    const v1Cut = (): RepairCut => {
        const c = cut({ 0: k1, 1: 'bin-gen:p1:kling', 2: k3 }, [take(T), take(T + 120_000, { repairedFrom: k3, width: 1472, height: 624,
            settings: { Model: 'Wan2.2-Animate (replace)', 'Made with': 'Replace', Resolution: '1472×624', Prompt: 'rain', [FILE_CHECK]: FILE_REPAIRED } }), take(T + 240_000)]);
        c.takeFileRepair = { v: 1, at: T + 999_000, flagged: [], changed: [{ assetId: 'a1', takeCreatedAt: T + 120_000, take: 2, clipIds: ['c1'], from: k3, to: 'bin-gen:p1:kling',
            evidence: `shot version record (fal-kling-o3-edit|kling-o3-edit-standard, ${new Date(at).toISOString()})` }] };
        return c;
    };
    it('after load: Model = the evidence record\'s model, its date said, old size gone → measured from the new file', () => {
        const { cut: out, record } = repairTakeFiles(v1Cut(), { versions: [], binKeys: [] });
        expect(out.takeKeys!.a1).toEqual({ 0: k1, 1: 'bin-gen:p1:kling', 2: k3 });               // no re-pointing again
        const t = out.project.assets![0].takes![1];
        expect(t.settings?.Model).toBe('Kling 3.0 Omni Edit (Standard)');
        expect(t.settings?.[MAKER_FOUND_IN]).toBe(`shot version record ${new Date(at).toISOString()}`);
        expect(t.settings?.Resolution).toBeUndefined();
        expect(t.settings?.Prompt).toBe('rain');                                                  // its own rows stay
        expect(t.width).toBeUndefined();
        expect(t.repairedFrom).toBe(k3);
        expect(takeNeedsRecipe(t)).toBe(true);                                                     // → the filler measures the NEW file
        const filled = withTakeRecipe(t, { modelName: '', size: '1280×720' });                    // what the filler writes
        expect([filled.width, filled.height, filled.settings?.Model]).toEqual([1280, 720, 'Kling 3.0 Omni Edit (Standard)']);
        expect(takeHeaderName(1, filled)).toBe('Kling 3.0 Omni Edit (Standard)');
        expect(record!.v).toBe(2);
        expect(record!.restamped!.map((r) => r.take)).toEqual([2]);
        expect(out.project.assets![0].takes![0]).toEqual(v1Cut().project.assets![0].takes![0]);    // takes v1 didn't move: untouched
    });
    it('second load = no change (v2 flag); a fresh repair stamps the evidence maker straight away', () => {
        const first = repairTakeFiles(v1Cut(), { versions: [], binKeys: [] }).cut;
        const again = repairTakeFiles(first, { versions: [], binKeys: [] });
        expect(again.record).toBeNull();
        expect(again.cut).toBe(first);
        const binDrop = 'bin-gen:p1:xyz';
        const fresh = repairTakeFiles(cut({ 0: k1, 1: k1, 2: k3 }, [take(T), take(T + 120_000, { settings: { Model: 'Wan2.2-Animate (replace)', 'Made with': 'Replace' } }), take(T + 240_000)]),
            { versions: [{ clipId: 'c1', mediaKey: binDrop, madeBy: 'ltx-2-3-quality-day-to-night', at }], binKeys: [k1, k3, binDrop] }).cut;
        const t = fresh.project.assets![0].takes![1];
        expect(t.settings?.Model).toBe('LTX 2.3 Quality Day to Night');                           // a bare model id → its official name
        expect(t.settings?.[MAKER_FOUND_IN]).toMatch(/^shot version record 2026-12-10T/);
    });
});

describe('take-file-repair-lock — wired', () => {
    it('v1 failure modes stay fixed: drain waits for the takes; the new file\'s size is the record; this load\'s flag wins the save', async () => {
        const fs = await import('node:fs');
        const ai = fs.readFileSync('src/components/vpb/ltx/use-clip-ai.ts', 'utf8');
        expect(ai).toMatch(/drainRepairedTakes\(r => !!takeOf\(r\)\)/);
        expect(ai).toMatch(/\}, \[liveAssets\]\);/);
        expect(ai).toMatch(/got && take\.repairedFrom \? \{ Resolution: got \}/);
        const persist = fs.readFileSync('src/components/vpb/ltx/ltx-persist.ts', 'utf8');
        expect(persist).toMatch(/takeFileRepair: repairFlag\.get\(projectId\) \?\? prev\?\.takeFileRepair/);
    });

    it('load runs the repair before the keys resolve; every save keeps the flag', async () => {
        const src = (await import('node:fs')).readFileSync('src/components/vpb/ltx/ltx-persist.ts', 'utf8');
        const load = src.slice(src.indexOf('export async function loadLtxProject'));
        expect(load.indexOf('saved = runTakeFileRepair(projectId, saved)')).toBeGreaterThan(0);
        expect(load.indexOf('saved = runTakeFileRepair(')).toBeLessThan(load.indexOf('resolveMediaUrls('));
        expect(src).toMatch(/takeFileRepair: repairFlag\.get\(projectId\) \?\? prev\?\.takeFileRepair/);
    });
});
