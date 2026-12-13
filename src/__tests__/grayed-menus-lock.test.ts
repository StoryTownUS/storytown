/* GRAYED-MENUS lock (owner 2026-11-11): "every model visible, unreachable ones grayed out". Every engine menu lists
   every model for that job from the grid; the ones the user's keys can't reach are grayed (not selectable) with what
   unlocks them ("add a fal.ai key" / "add a Runway key"). Never hidden. ONE helper feeds the menus: `engineMenu`
   (studio-bridge/tool-engines) over `cellTruth(...).unlock`. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { engineMenu, toolEngines } from '@/lib/studio-bridge/tool-engines';
import { GRID } from '@/lib/studio-bridge/grid';
import { toolEnginePicks } from '@/components/vpb/tool-engine-picks';
import { buildModelOptions } from '@/components/vpb/SegmentSettings';
import { rankModels } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models';

const FAL_ONLY = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-11' };

describe('GRAYED-MENUS: a fal-only key bag still sees every model', () => {
    it('engineMenu lists every grid cell for the job (none hidden)', () => {
        for (const job of ['text-to-video', 'image-to-video', 'video-to-video', 'text-to-image', 'upscale-video', 'text-to-speech', 'lipsync'] as const) {
            const cells = GRID.flatMap((r) => r.cells.filter((c) => c.jobs.includes(job)));
            expect(engineMenu(job, FAL_ONLY).length, job).toBe(cells.length);
        }
    });

    it('Runway / Higgsfield / OpenAI cells are grayed with their unlock line; fal cells are selectable', () => {
        const all = [...engineMenu('text-to-video', FAL_ONLY), ...engineMenu('video-to-video', FAL_ONLY), ...engineMenu('text-to-image', FAL_ONLY)];
        for (const [door, words] of [['Runway', 'add a Runway key'], ['Higgsfield', 'add a Higgsfield key'], ['OpenAI', 'add an OpenAI key']] as const) {
            const rows = all.filter((e) => e.engine.doorName === door);
            expect(rows.length, door).toBeGreaterThan(0);
            for (const r of rows) {
                expect(r.disabled, r.id).toBe(true);
                expect(r.unlock, r.id).toBe(words);
                expect(r.label, r.id).toContain(`— ${words}`);
            }
        }
        const fal = all.filter((e) => e.engine.doorName === 'fal.ai' && e.engine.truth.status !== 'closed' && e.engine.truth.status !== 'not-connected');
        expect(fal.length).toBeGreaterThan(0);
        for (const r of fal) expect(r.disabled, r.id).toBe(false);
    });

    it('the tool-card pills keep the locked engines, grayed, with the unlock words', () => {
        const picks = toolEnginePicks('video-to-video', FAL_ONLY, 'auto');
        const runway = picks.filter((p) => p.doorName === 'Runway');
        expect(runway.length).toBeGreaterThan(0);
        for (const p of runway) { expect(p.usable).toBe(false); expect(p.label).toMatch(/— add a Runway key$/); }
        expect(picks.length - 1 + picks.flatMap((p) => p.alsoIds ?? []).length).toBe(toolEngines('video-to-video', FAL_ONLY).length); // same endpoint twice = one pill
    });

    it('the shot Model menu keeps the locked models, off, in "Needs a key"', () => {
        const groups = buildModelOptions(rankModels(CAPABILITY_MAP, 'text-to-video', FAL_ONLY));
        const locked = groups.find((g) => g.lockedKey === 'key');
        expect(locked?.rows.length).toBeGreaterThan(0);
        for (const r of locked!.rows) { expect(r.off).toBe(true); expect(r.why).toMatch(/key/); }
    });

    it('every picture-engine menu reads the one helper (Generate sheet, Make box, image tool / Upscale menu, Bible)', () => {
        const root = join(__dirname, '..');
        for (const f of ['components/assistant-director/GenerateSheet.tsx', 'components/assistant-director/MakeBox.tsx', 'components/vpb/ImageEngineSelect.tsx', 'components/VisualBiblePanel.tsx']) {
            expect(readFileSync(join(root, f), 'utf8'), f).toMatch(/\bengineMenu\(/);
        }
        // The lip-sync menu disables what can't run instead of hiding it.
        expect(readFileSync(join(root, 'components/vpb/MuybridgeCard.tsx'), 'utf8')).toMatch(/disabled=\{!o\.ready\}/);
    });
});
