/* MAKER OFFICIAL MATCH lock (owner, 2026-11-14: "they need to match one-to-one to what this manufacturer offers";
   job maker-official-match). Every StoryTown LTX recipe is compared to the OFFICIAL Lightricks / ComfyUI file the docs
   name for it (src/lib/maker-official-map.ts; files vendored unchanged in vendor/ltx-official/), value by value:
   (a) each official UI file is read BY INPUT NAME (nested subgraphs too) with the widget order generated from the
       pinned node sources (vendor/ltx-official/nodes/widget-order.json); control_after_generate extras are skipped;
   (b) official node -> our node by id (ComfyUI's own `outer:inner` conversion), or the pair's explicit nodeMap — never
       by position;
   (c) every literal input must equal LTX's; a difference passes only when workflows/<recipe>/maker-diff.json lists it
       with the same values and a plain reason (a user setting whose makerDefault = LTX's value · an app input · a
       documented exception with its doc · a whole node with its reason). Missing / extra nodes the same way;
   (d) every settings row's makerDefault = LTX's value of the node input it lands on (or a documented exception);
   (e) manifest.source = the pairing (file, revision, doc, basis 'official'); every LTX recipe is paired — with an official
       file, or (no official file exists) in MAKER_NODE_DOCS with basis 'node-docs', where every setting's makerDefault
       must be the NODE's documented default (vendor/ltx-official/nodes/node-defaults.json, from the pinned node source);
   (g) nodes we ADD to an official path (Auto length, the Dev build) are off at the maker default: the run follows LTX's
       own nodes (checked by walking the graph through the switches at the maker defaults);
   (f) it bites: one sigma, one strength, one default changed -> it fails with a plain line.
   The full list: `node scripts/ltx-recipes/official-compare.ts`. Fix a graph: scripts/ltx-recipes/maker/official.py. */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { MAKER_NODE_DOCS, MAKER_OFFICIAL_MAP, OFFICIAL_SOURCES, officialSource } from '@/lib/maker-official-map';
import { applyMakerSettings, type MakerChoices, type MakerManifestPart } from '@/lib/maker-settings';
import { check, checkNodeDocs, readOfficial, readOurs, readManifest, widgetNames, type ApiGraph } from '../../scripts/ltx-recipes/official-compare';

const read = (p: string) => readFileSync(p, 'utf8');
const LTX = readdirSync('workflows')
    .filter((d) => !d.startsWith('_') && existsSync(`workflows/${d}/workflow.json`) && existsSync(`workflows/${d}/manifest.json`))
    .filter((d) => /"LTX|LTXV|ltx-2/.test(read(`workflows/${d}/workflow.json`)))
    .sort();
const pair = (r: string) => {
    const p = MAKER_OFFICIAL_MAP.find((x) => x.recipe === r);
    if (!p) throw new Error(`no official pairing for ${r}`);
    return p;
};
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe('MAKER OFFICIAL MATCH: every LTX recipe matches the maker\'s file, value by value', () => {
    it('every LTX recipe is paired with an official file, once', () => {
        const paired = [...MAKER_OFFICIAL_MAP.map((p) => p.recipe), ...MAKER_NODE_DOCS.map((p) => p.recipe)];
        expect(LTX.filter((d) => !paired.includes(d)), 'LTX recipes with no official file (or node-docs row) in maker-official-map.ts').toEqual([]);
        expect(paired.filter((r, i) => paired.indexOf(r) !== i), 'paired twice').toEqual([]);
        expect(paired.filter((r) => !LTX.includes(r)), 'paired but not an LTX recipe folder').toEqual([]);
    });

    it('the official files are vendored, with their source + revision in vendor/ltx-official/README.md', () => {
        const readme = read('vendor/ltx-official/README.md');
        for (const p of MAKER_OFFICIAL_MAP) {
            expect(existsSync(`vendor/ltx-official/${p.official}`), p.official).toBe(true);
            expect(readme, `README names ${officialSource(p.official).revision}`).toContain(officialSource(p.official).revision);
        }
        for (const s of OFFICIAL_SOURCES) expect(readme).toContain(s.revision);
        const wo = JSON.parse(read('vendor/ltx-official/nodes/widget-order.json'));
        for (const k of Object.keys(wo.sources)) expect(readme, `README names the ${k} node source revision`).toContain(wo.sources[k].revision);
    });

    it('reads widgets by name, skipping control_after_generate ("fixed" / "randomize")', () => {
        expect(widgetNames('RandomNoise', [42, 'fixed'], 't')).toEqual({ noise_seed: 42 });
        expect(widgetNames('PrimitiveInt', [193, 'randomize'], 't')).toEqual({ value: 193 });
        expect(widgetNames('VAEDecodeTiled', [512, 64, 64, 8], 't')).toEqual({ tile_size: 512, overlap: 64, temporal_size: 64, temporal_overlap: 8 });
        const tg = widgetNames('TextGenerateLTX2Prompt', ['', 600, 'on', 0.7, 64, 0.95, 0.05, 1.15, 0, 0, false, true], 't');
        expect(tg).toMatchObject({ max_length: 600, sampling_mode: 'on', 'sampling_mode.temperature': 0.7, 'sampling_mode.top_k': 64, use_default_template: true });
        expect(() => widgetNames('KSamplerSelect', ['euler', 'extra'], 't')).toThrow(/doesn't fit/);
        // nested subgraphs flatten the way ComfyUI converts them: the template's stage-2 sigmas are 405:395
        const t2v = readOfficial('comfy-templates/video_ltx2_5_t2v.json');
        expect(t2v.get('405:395')?.inputs.sigmas).toEqual({ lit: '0.85, 0.7250, 0.4219, 0.0' });
        // a promoted subgraph widget takes the outer node's value (two-stage example: Prompt Enhance "cond" = true)
        expect(readOfficial('2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json').get('5014:5556')?.inputs.switch).toEqual({ lit: true });
    });

    for (const p of MAKER_OFFICIAL_MAP) {
        it(`${p.recipe} = ${p.official} (every difference listed with a reason)`, () => {
            const fails = check(p);
            expect(fails, `\n${fails.join('\n')}\n`).toEqual([]);
            const m = readManifest(p.recipe) as { source?: { file: string; revision: string; doc: string } };
            // what the settings panel shows = the list the lock accepted (each reason once, with its count)
            const md = JSON.parse(read(`workflows/${p.recipe}/maker-diff.json`)) as { differences: { reason: string; doc?: string }[] };
            const want = new Map<string, { reason: string; doc?: string; places: number }>();
            for (const e of md.differences) {
                const r = want.get(e.reason) ?? { reason: e.reason, ...(e.doc ? { doc: e.doc } : {}), places: 0 };
                r.places += 1;
                want.set(e.reason, r);
            }
            expect((m as { makerDifferences?: unknown }).makerDifferences ?? [], `${p.recipe}: manifest.makerDifferences (re-run scripts/ltx-recipes/maker-diff.ts)`).toEqual([...want.values()]);
            expect(m.source, `${p.recipe}: manifest.source`).toEqual({ file: `vendor/ltx-official/${p.official}`, revision: officialSource(p.official).revision, doc: p.doc, basis: 'official' });
        });
    }

    for (const r of MAKER_NODE_DOCS) {
        it(`${r.recipe}: no official file — built from node docs (${r.node}); every maker default = the node's documented default`, () => {
            const fails = checkNodeDocs(r);
            expect(fails, `\n${fails.join('\n')}\n`).toEqual([]);
        });
    }

    describe('Auto length + the Dev build: off at the maker default, so the run is LTX\'s own path', () => {
        // which nodes a run really uses: walk back from the outputs, through each switch's CHOSEN branch only
        const used = (g: ApiGraph, roots: string[]) => {
            const seen = new Set<string>();
            const lit = (v: unknown): unknown => (Array.isArray(v) && typeof v[0] === 'string' ? lit(g[v[0]]?.inputs.value) : v);
            const walk = (id: string) => {
                if (seen.has(id) || !g[id]) return;
                seen.add(id);
                const n = g[id];
                const ins = n.class_type === 'ComfySwitchNode'
                    ? { switch: n.inputs.switch, pick: lit(n.inputs.switch) === true ? n.inputs.on_true : n.inputs.on_false }
                    : n.inputs;
                for (const v of Object.values(ins)) if (Array.isArray(v) && typeof v[0] === 'string') walk(v[0]);
            };
            roots.forEach(walk);
            return seen;
        };
        const ADDED = /^(L_head|L_pred|D_ms|D_pA|D_pV|D_guider|D_sched|D_lora)$/;
        const run = (recipe: string, choices: MakerChoices) => {
            const g = clone(readOurs(recipe)) as ApiGraph;
            const m = readManifest(recipe) as MakerManifestPart & { outputs: { nodeId: string }[] };
            applyMakerSettings(m, g as never, choices);
            return { g, nodes: used(g, m.outputs.map((o) => o.nodeId)) };
        };
        for (const recipe of ['text-image-to-video', 'image-to-video', 'video-two-stage-hires', 'text-image-to-video-draft', 'image-to-video-draft']) {
            it(`${recipe}: at the maker defaults (Auto off, Dev off) no added node runs; each switch picks LTX's own node`, () => {
                const { g, nodes } = run(recipe, {});
                expect([...nodes].filter((id) => ADDED.test(id)), 'added nodes on the maker-default path').toEqual([]);
                const pair = MAKER_OFFICIAL_MAP.find((p) => p.recipe === recipe)!;
                // what was there before Auto / Dev: LTX's own nodes + the kept differences already listed (e.g. the optional style LoRA)
                const md = JSON.parse(read(`workflows/${recipe}/maker-diff.json`)) as { differences: { nodeId: string; input: string }[] };
                const before = new Set([...[...readOfficial(pair.official).keys()].map((k) => pair.nodeMap?.[k] ?? k),
                    ...md.differences.filter((e) => e.input === '*' && !/^(L_|D_|S_dev$|S_lengthAuto$)/.test(e.nodeId)).map((e) => e.nodeId)]);
                for (const sw of ['L_frames', 'L_secs', 'D_swG', 'D_swS', 'D_swM'].filter((id) => g[id])) {
                    const src = (g[sw].inputs.on_false as [string, number])[0];
                    expect(before.has(src), `${sw} at the maker default feeds ${src}: must be LTX's own node (or one already listed)`).toBe(true);
                }
                // it bites: picking Auto / Dev really routes through the added nodes
                const on = run(recipe, { lengthMode: 'auto', ...(g.S_dev ? { modelBuild: 'dev' } : {}) }).nodes;
                expect(on.has('L_pred')).toBe(true);
                if (g.S_dev) expect(on.has('D_guider') && on.has('D_lora')).toBe(true);
            });
        }
    });

    describe('it bites (each change below must fail with a plain line)', () => {
        it('one sigma changed', () => {
            const p = pair('video-two-stage-hires');
            const g = clone(readOurs(p.recipe)) as ApiGraph;
            g['4985'].inputs.sigmas = '0.9, 0.725, 0.421875, 0.0';
            const fails = check(p, { graph: g });
            expect(fails.join('\n')).toMatch(/node 4985 .*ManualSigmas.* · sigmas · LTX "0\.909375, 0\.725, 0\.421875, 0\.0" · ours "0\.9, 0\.725, 0\.421875, 0\.0"/);
        });
        it('one strength changed', () => {
            const p = pair('image-to-video');
            const g = clone(readOurs(p.recipe)) as ApiGraph;
            g['4970'].inputs.strength = 0.9;                     // the i2v template re-injects the picture at 1.0 in stage 2 (398:349)
            expect(check(p, { graph: g }).join('\n')).toMatch(/node 4970 .*LTXVImgToVideoInplace.* · strength · LTX 1 · ours 0\.9/);
        });
        it('one setting default changed', () => {
            const p = pair('image-to-video');
            const m = clone(readManifest(p.recipe)) as { settings: { key: string; makerDefault: unknown }[] };
            m.settings.find((s) => s.key === 'imageStrength')!.makerDefault = 0.8;
            expect(check(p, { manifest: m }).join('\n')).toMatch(/setting imageStrength · node 5514:3159\.strength · LTX default 0\.7 · our default 0\.8/);
        });
        it('a listed difference whose value changed is stale', () => {
            const p = pair('ltx-water');
            const g = clone(readOurs(p.recipe)) as ApiGraph;
            g['4852'].inputs.filename_prefix = 'somewhere-else';
            expect(check(p, { graph: g }).join('\n')).toMatch(/node 4852 .*filename_prefix.*the listed values are stale/);
        });
        it('a node-docs recipe: one default changed, or claimed as an official file', () => {
            const r = MAKER_NODE_DOCS.find((x) => x.recipe === 'ltx-extend')!;
            const m = clone(readManifest(r.recipe)) as { settings: { key: string; makerDefault: unknown }[]; source: Record<string, unknown> };
            m.settings.find((s) => s.key === 'frameOverlap')!.makerDefault = 24;
            expect(checkNodeDocs(r, { manifest: m }).join('\n')).toMatch(/setting frameOverlap · documented default 16 · our default 24/);
            const m2 = clone(readManifest(r.recipe)) as { source: Record<string, unknown> };
            m2.source.basis = 'official';
            expect(checkNodeDocs(r, { manifest: m2 }).join('\n')).toMatch(/manifest.source must be .*node-docs/);
        });
        it('an extra node nobody listed', () => {
            const p = pair('ltx-upscale-x4');
            const g = clone(readOurs(p.recipe)) as ApiGraph;
            g.X1 = { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } };
            expect(check(p, { graph: g }).join('\n')).toMatch(/node X1 \(KSamplerSelect\) · whole node · LTX null · ours "KSamplerSelect" — ours has this node; LTX's file doesn't/);
        });
    });
});
