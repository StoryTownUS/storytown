/* TOOLS-G2b lock (owner, 2026-11-07): Recast's engine pills come from the GRID —
 * never a hand-kept ENGINE_LABELS map. `recastPills(engines, savedId)` (pure, in
 * PerfReimagineBody.tsx) is the ONE pill builder; this test proves:
 *   (a) every toolEngines('video-to-video', ctx, {ability:'performance-transfer'}) cell
 *       becomes a pill, Auto first;
 *   (b) an OLD saved engine id ('runway-act-two' etc.) still selects the SAME model's pill;
 *   (c) an unknown saved id stays selected and flagged "not available with your keys" —
 *       never silently switched to Auto;
 *   (d) PerfReimagineBody.tsx itself carries no literal engine-id list any more. */
import { sameModelCells } from '@/lib/studio-bridge/same-model-doors';
import { readFileSync } from 'fs';
import { describe, it, expect } from 'vitest';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import { cellBaseFacts } from '@/lib/studio-bridge/cell-facts';
import { GRID } from '@/lib/studio-bridge/grid';
import { recastPills } from '@/components/vpb/PerfReimagineBody';

const TODAY = new Date().toISOString().slice(0, 10);
const ALL_FIELDS = new Set<string>();
for (const r of GRID) for (const c of r.cells) { const f = cellBaseFacts(c).keyField; if (f) ALL_FIELDS.add(f); }

const CTX_ALL_KEYS: TruthContext = { keyBag: ALL_FIELDS, gpuReachable: true, today: TODAY };
const CTX_NO_KEYS: TruthContext = { keyBag: new Set(), gpuReachable: false, today: TODAY };

/** Distinct models (a model sold on several doors counts once). */
const models = (engines: { manifestId: string; modelId: string }[]) =>
    new Set(engines.map((e) => { const id = `${e.manifestId}|${e.modelId}`; return sameModelCells(id).sort()[0] ?? id; })).size;

const OLD_SAVED_IDS = ['higgsfield-genjutsu', 'luma-ray-edit', 'runway-act-two', 'kling-motion', 'ltx-control'];

describe('TOOLS-G2b — recastPills(engines, savedId) is the ONE Recast engine-pill builder', () => {
    it('every toolEngines cell for performance-transfer becomes a pill, Auto first', () => {
        const engines = toolEngines('video-to-video', CTX_ALL_KEYS, { ability: 'performance-transfer' });
        expect(engines.length).toBeGreaterThanOrEqual(5); // the 5 TOOLS-G2a gave a cell

        const pills = recastPills(engines, 'auto');
        expect(pills[0]).toMatchObject({ id: 'auto', label: 'Auto', selected: true });
        // same-model-doors-tools: a model on several doors is ONE pill (its id = one of its doors).
        expect(pills.length).toBe(models(engines) + 1);
        for (const engine of engines) {
            const id = `${engine.manifestId}|${engine.modelId}`;
            const pill = pills.find(p => p.id === id || sameModelCells(id).includes(p.id));
            expect(pill).toBeTruthy();
            if (pill!.id === id) expect(pill!.usable).toBe(engine.truth.usable);
        }
    });

    it.each(OLD_SAVED_IDS)('an old saved id (%s) still selects its SAME model pill, never Auto', (oldId) => {
        const engines = toolEngines('video-to-video', CTX_ALL_KEYS, { ability: 'performance-transfer' });
        const pills = recastPills(engines, oldId);
        const selected = pills.find(p => p.selected);
        expect(selected).toBeTruthy();
        expect(selected!.id).not.toBe('auto');
        // Exactly one pill selected, and it is NOT an "unmatched" extra (same count as models+1 = matched).
        expect(pills.length).toBe(models(engines) + 1);
    });

    it('a locked old saved id stays selected (not usable), never falls back to Auto', () => {
        const engines = toolEngines('video-to-video', CTX_NO_KEYS, { ability: 'performance-transfer' });
        const pills = recastPills(engines, 'runway-act-two');
        const selected = pills.find(p => p.selected);
        expect(selected).toBeTruthy();
        expect(selected!.id).not.toBe('auto');
        expect(selected!.usable).toBe(false);
    });

    it('an unknown saved id with no matching cell stays selected and flagged, never Auto', () => {
        const engines = toolEngines('video-to-video', CTX_ALL_KEYS, { ability: 'performance-transfer' });
        const pills = recastPills(engines, 'some-retired-engine-id');
        const selected = pills.find(p => p.selected);
        expect(selected).toBeTruthy();
        expect(selected!.id).toBe('some-retired-engine-id');
        expect(selected!.usable).toBe(false);
        expect(selected!.reason).toMatch(/not available/);
        // No Auto pill is selected.
        expect(pills.find(p => p.id === 'auto')!.selected).toBe(false);
    });

    it('an empty/unset saved id selects Auto', () => {
        const engines = toolEngines('video-to-video', CTX_ALL_KEYS, { ability: 'performance-transfer' });
        const pills = recastPills(engines, '');
        expect(pills.find(p => p.id === 'auto')!.selected).toBe(true);
    });

    it('PerfReimagineBody.tsx carries NO literal engine-id list any more', () => {
        const src = readFileSync(new URL('../components/vpb/PerfReimagineBody.tsx', import.meta.url), 'utf8');
        expect(src).not.toMatch(/ENGINE_LABELS/);
        expect(src).not.toContain('higgsfield-genjutsu');
        expect(src).not.toContain('runway-act-two');
        expect(src).not.toContain('luma-ray-edit');
        expect(src).not.toContain('kling-motion');
        expect(src).not.toContain('ltx-control');
    });
});
