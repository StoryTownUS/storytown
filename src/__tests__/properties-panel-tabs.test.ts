import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { PROPERTY_TABS } from '../components/vpb/muybridge-properties-panel';
import { modelTakesInput, inputRole, INPUT_DEFS } from '../components/vpb/SegmentSettings';
import { CLIP_TOOLS, RUNS_HINT } from '@/lib/clip-tools';
import { modelsForJob, type JobSpec } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/capability-map.data';

/* ─── The Properties panel's TABS + TOOLS (t_411ec85b, re-tabbed t_fee640cf) ──────────
   the owner (v1.97, 2026-10-24) puts the shot's settings behind FOUR tabs (Inputs /
   Direction / Advanced / Tools). Nothing else shows under any tab. The old Sound TAB is
   gone — its single "Synced sound" row lives in Direction. WHICH settings exist is still
   read from the chosen model's own spec — never the mockup's example models. These tests pin:
     • the tab set and order
     • an input the model can't take is GREYED, never hidden (modelTakesInput)
     • the Tools grid is the FULL CLIP_TOOLS video list — the take menu's own array, all 26
       tools, ONE list never a second copy
   ─────────────────────────────────────────────────────────────────────────────────── */

/* The panel's own source — the tab bodies are JSX, so where a row LIVES is only pinned by reading it. */
const PANEL = fs.readFileSync(path.resolve(__dirname, '../components/vpb/SegmentSettings.tsx'), 'utf8');

const spec = (over: Partial<JobSpec>): JobSpec => ({ job: 'text-to-video', inputs: ['text'], output: 'video', ...over });

describe('Properties panel: tabs', () => {
    it('is exactly Inputs / Direction / Advanced / Tools, in that order', () => {
        expect([...PROPERTY_TABS]).toEqual(['Inputs', 'Direction', 'Advanced', 'Tools']);
    });

    it('has no Sound tab — its one row moved into Direction', () => {
        expect([...PROPERTY_TABS]).not.toContain('Sound');
    });

    it('nothing folds any more — no fold component, and no fold state in the panel', () => {
        // t_fee640cf: the Advanced + "Delivery & timeline" folds are the Advanced TAB now, plain rows.
        expect(PANEL).not.toMatch(/advOpen|delOpen/);
        // The component and its import went with them; a `<Fold …>` render would mean a fold is back.
        expect(PANEL).not.toMatch(/<Fold\b/);
        expect(PANEL).not.toMatch(/import\s*\{[^}]*\bFold\b[^}]*\}/);
    });
});

describe('Properties panel: inputs', () => {
    it('names the four inputs in the mockup order', () => {
        expect(INPUT_DEFS.map(d => d.name)).toEqual(['First frame', 'Last frame', 'Audio', 'Source video']);
    });

    it('a model that takes only text reports no picture/audio/video inputs — its rows grey, never hide', () => {
        const textOnly = spec({ inputs: ['text'] });
        // text-only still shows a first-frame row (text IS the seed of an image), but audio/video grey out.
        expect(modelTakesInput(textOnly, 'audio')).toBe(false);
        expect(modelTakesInput(textOnly, 'video')).toBe(false);
    });

    it("a model that takes audio says so — the Audio row is live, not 'Unavailable'", () => {
        expect(modelTakesInput(spec({ inputs: ['audio', 'text?'] }), 'audio')).toBe(true);
    });

    it('a model that takes first+last has a live Last frame row', () => {
        expect(modelTakesInput(spec({ inputs: ['image', 'first-last'] }), 'last')).toBe(true);
    });

    it('the Inputs tab OPENS with Model / Duration / Aspect ratio / Resolution — the card\'s own pickers (owner GO 2026-11-13)', () => {
        // 2026-11-13 SUPERSEDES t_91af2849 ("no field on both card and panel"): the panel shows them again, but as the SAME
        // components the card draws (one component, one store value each) — never a copy. Lock: shot-card-panel-round2-lock.
        const from = PANEL.indexOf('onPick={setTab}');
        const inputs = PANEL.slice(PANEL.indexOf("{tab === 'Inputs' && (", from), PANEL.indexOf("{tab === 'Direction' && (", from));
        const order = ['k="Model"><ModelMenu', 'k="Duration"><DurationPicker', 'k="Aspect ratio"><AspectPicker', 'k="Resolution"><ResolutionPicker', '<FramesRow'];
        const at = order.map(k => inputs.indexOf(k));
        expect(at.every(i => i >= 0), JSON.stringify(at)).toBe(true);
        expect([...at].sort((x, y) => x - y)).toEqual(at);
        expect(inputs).not.toContain('k="Shape"');
    });

    it('the REAL map never makes every input unavailable for any connected video job', () => {
        // Sanity: for a plain image-to-video model the First frame row must be live.
        const i2v = modelsForJob(CAPABILITY_MAP, 'image-to-video');
        expect(i2v.length).toBeGreaterThan(0);
        expect(modelTakesInput(i2v[0].spec, 'first')).toBe(true);
    });

    it('spells the role from the job, not from a per-model table', () => {
        expect(inputRole('extend', 'video', true)).toBe('Continue from end');
        expect(inputRole('text-to-video', 'video', true)).toBe('Motion / style reference');
        expect(inputRole('text-to-video', 'audio', true)).toBe('Driving track');
        expect(inputRole('text-to-video', 'first', true)).toBe('Opening frame');
    });
});

describe('Properties panel: tools', () => {
    it('is the FULL CLIP_TOOLS list — one list, never a second copy', () => {
        // 2026-10-24 the owner: the 26-tool small grid (+ Merge and Grade, M-TOOLS-WIRE 2026-11-08 → 28), straight from src/lib/clip-tools.ts.
        // 27 apply to a VIDEO (the shot); 'Voice Changer' is the one audio-only tool.
        // LTX GPU tools 2026-11-11: + 4K / 8K, Alpha Matte, Slow Motion (your GPU) → 31.
        expect(CLIP_TOOLS.length).toBe(41); // + Upscale 2x, Upscale 4x, Refine Details (your GPU) gpu-smoke-fixes 2026-11-15; + Finish in high quality (draft-finish 2026-11-15, grayed until smoked); + Cinemagraph (your GPU, grayed) 2026-11-12; + Union Control + Reimagine (your GPU, bc4b46af) 2026-11-14; + Long Shot, Instant Shave, Cross-Eyed (your GPU, grayed until smoked; Extend reuses its row) maker-length-builds 2026-11-15
        expect(CLIP_TOOLS.filter(t => t.on === 'video').length).toBe(40); // + the 3 GPU upscale / refine rows (gpu-smoke-fixes 2026-11-15)
        expect(CLIP_TOOLS.filter(t => t.on === 'audio').map(t => t.id)).toEqual(['voice-changer']);
        const names = CLIP_TOOLS.map(t => t.name);
        expect(names).toContain('New Take');
        expect(names).toContain('Finish…'); // FINISH vs UPSCALE 2026-12-08: 'make-it-4k' row = "Finish…" (id kept), opens its model's sizes
        expect(names).toContain('Upscale…');
        // the panel lists the MENU rows (CLIP_MENU_TOOLS = CLIP_TOOLS minus the GPU engines that live inside a tool)
        expect(PANEL).toMatch(/CLIP_MENU_TOOLS\.filter\(t => t\.on === 'video'/);
        expect(names).toContain('Voice Changer');
    });

    it('every tool carries the icon key the grid renders (ICONLY_PICKS[t.icon])', () => {
        for (const t of CLIP_TOOLS) {
            expect(typeof t.icon, `${t.id} must have an icon key`).toBe('string');
            expect(t.icon.length).toBeGreaterThan(0);
        }
    });

    it('every tool carries a run hint for its tooltip (RUNS_HINT[t.runs])', () => {
        for (const t of CLIP_TOOLS) {
            expect(RUNS_HINT[t.runs], `${t.id} must map to a runs hint`).toBeTruthy();
        }
    });
});
