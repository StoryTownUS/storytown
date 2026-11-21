/* DEV STG LOCK (GPU smoke 2026-11-15, DEV2: "Dev with STG scale 0 STILL crashes").
   ComfyUI-LTXVideo's MultimodalGuider runs its STG (perturbed) pass — the stg.py PatchAttention that hit LTX bug #579 —
   when ANY modality's GuiderParameters has stg != 0 (guiders/multimodal_guider.py `any(params.do_perturbed() ...)`,
   parameters.py `do_perturbed = not isclose(stg_scale, 0)`). Our "Dev: STG" setting wrote only the VIDEO parameters
   (D_pV); the AUDIO ones (D_pA) stayed at 1.0, so "0 = off" still ran the STG pass. This lock applies the app's own
   settings function to every Dev graph and walks the graph from the stage-1 sampler: every GuiderParameters reaching
   the Dev guider must carry the setting's value. */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { applyMakerSettings, type MakerManifestPart } from '@/lib/maker-settings';

type Node = { class_type: string; inputs: Record<string, unknown> };
type Graph = Record<string, Node>;
const link = (v: unknown) => (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' ? (v[0] as string) : null);
const load = (d: string) => ({
    g: JSON.parse(readFileSync(`workflows/${d}/workflow.json`, 'utf8')) as Graph,
    m: JSON.parse(readFileSync(`workflows/${d}/manifest.json`, 'utf8')) as MakerManifestPart,
});
const WITH_STG = readdirSync('workflows').filter((d) => existsSync(`workflows/${d}/manifest.json`)
    && readFileSync(`workflows/${d}/manifest.json`, 'utf8').includes('"stgScale"'));

/** The guider the stage-1 sampler really uses once switches resolve (switch value read off the graph after settings). */
function stage1Guider(g: Graph): string {
    const s1 = Object.keys(g).find((k) => g[k].class_type === 'SamplerCustomAdvanced' && link(g[k].inputs.latent_image) === '5514:4528')!;
    let id = link(g[s1].inputs.guider)!;
    while (g[id].class_type === 'ComfySwitchNode') {
        const on = g[link(g[id].inputs.switch)!].inputs.value === true;
        id = link(g[id].inputs[on ? 'on_true' : 'on_false'])!;
    }
    return id;
}
/** Every GuiderParameters chained into a guider's `parameters`. */
function paramsOf(g: Graph, guider: string): string[] {
    const out: string[] = [];
    for (let id = link(g[guider].inputs.parameters); id; id = link(g[id].inputs.parameters)) out.push(id);
    return out;
}

describe('Dev STG setting reaches every STG guidance node of the Dev build', () => {
    it('the three two-stage graphs carry the Dev STG setting', () => {
        expect(WITH_STG.sort()).toEqual(['image-to-video', 'text-image-to-video', 'video-two-stage-hires']);
    });
    for (const d of WITH_STG) {
        for (const stg of [0, 1.2]) {
            it(`${d}: modelBuild=dev, stgScale=${stg} → the Dev sampler's guider has stg ${stg} on picture AND sound`, () => {
                const { g, m } = load(d);
                applyMakerSettings(m, g, { modelBuild: 'dev', stgScale: stg });
                const guider = stage1Guider(g);
                expect(g[guider].class_type).toBe('MultimodalGuider');
                const params = paramsOf(g, guider);
                expect(params.map((p) => g[p].inputs.modality).sort()).toEqual(['AUDIO', 'VIDEO']);
                for (const p of params) expect(g[p].inputs.stg, `${d} ${p} (${g[p].inputs.modality})`).toBe(stg);
            });
        }
        it(`${d}: every GuiderParameters / STG guider in the graph is a target of stgScale (no dead knob)`, () => {
            const { g, m } = load(d);
            const targets = m.settings!.find((s) => s.key === 'stgScale')!.targets!.map((t) => `${t.nodeId}.${t.fieldName}`).sort();
            const stgNodes = Object.keys(g).filter((k) => g[k].class_type === 'GuiderParameters' || /STGGuider/.test(g[k].class_type));
            expect(targets).toEqual(stgNodes.map((k) => `${k}.stg`).sort());
        });
        it(`${d}: the default build (distilled) never reaches an STG guider`, () => {
            const { g, m } = load(d);
            applyMakerSettings(m, g, {});
            expect(g[stage1Guider(g)].class_type).toBe('CFGGuider');
        });
    }
});
