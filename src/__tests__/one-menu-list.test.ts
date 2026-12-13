/* ONE model list lock (2026-11-06): the shot's Model menu, the default pick and the AD's
   listVideoEngines/setVideoEngine read MENU_MODELS (src/lib/menu-models.ts), built from the
   Studio Bridge manifests. Live test found Kling 4.0 Flash missing from both doors and a new
   shot defaulting to the UNPROVEN MiniMax H3 Max Turbo. */
import { describe, it, expect } from 'vitest';
import { PROVIDERS, getProviderById } from '@/lib/studio-bridge/registry';
import { CAPABILITY_CATEGORY, type Capability } from '@/lib/studio-bridge/types';
import { MENU_MODELS, CAPABILITY_TO_JOB, keyNameForField, isPictureOrVideoJob, buildMenuModels, MANIFEST_SOURCE_NOTE, NOT_WIRED_NOTE, findMenuModel } from '@/lib/menu-models';
import { CAPABILITY_MAP as RESEARCH } from '@/lib/capability-map.data';
import { proofsFor, MODEL_PROOFS } from '@/lib/studio-bridge/proofs';
import type { ProviderManifest } from '@/lib/studio-bridge/types';
import { rankModels, chosenModel, JOB_LABEL, JOB_MEDIUM, type Job, type KeyName, type ModelCapability } from '@/lib/capability-map';

const live = PROVIDERS.filter(p => !p.comingSoon);
const jobsOf = (caps: Capability[]) => [...new Set(caps.map(c => CAPABILITY_TO_JOB[c]).filter((j): j is Job => !!j && isPictureOrVideoJob(j)))];

describe('one menu list = the Studio Bridge manifests', () => {
    it('maps every Bridge capability explicitly to a Job (or null)', () => {
        for (const c of Object.keys(CAPABILITY_CATEGORY) as Capability[]) expect(CAPABILITY_TO_JOB, c).toHaveProperty(c);
        for (const j of Object.values(CAPABILITY_TO_JOB)) if (j) expect(JOB_LABEL).toHaveProperty(j);
        expect(CAPABILITY_TO_JOB['keyframed-start-end']).toBe('first-last-frame');
        expect(CAPABILITY_TO_JOB['keyframed-multi']).toBe('keyframes');
        expect(CAPABILITY_TO_JOB['upscale']).toBe('upscale-image');
        expect(CAPABILITY_TO_JOB['extend-video']).toBe('extend');
    });

    it('every live video/picture manifest model is in the menu for at least one of its jobs (derived rows: only jobs its manifest has)', () => {
        for (const p of live) {
            if (p.id === 'comfyui' || !keyNameForField(p.auth.clientField)) continue;
            const can = jobsOf(p.capabilities);
            if (!can.length) continue;
            for (const m of p.models) {
                const e = MENU_MODELS.find(x => x.manifestId === p.id && x.modelId === m.id);
                expect(e, `${p.id}|${m.id} (${m.name}) missing from the menu`).toBeTruthy();
                const vp = e!.jobs.filter(j => isPictureOrVideoJob(j.job)).map(j => j.job);
                expect(vp.length, `${p.id}|${m.id}`).toBeGreaterThan(0);
                // TOOLS-G2a (2026-11-07): a model with its OWN `capabilities` (maker-docs ability)
                // can carry a job the manifest's wide top-level list doesn't — that's the whole
                // point of the per-model override (modelJobs() bypasses manifestJobs(p) for it).
                // This "derived-only-from-the-door's-list" check applies only when the model has
                // no override of its own.
                if (e!.source === 'manifest' && !m.capabilities?.length) for (const j of vp) expect(can, `${p.id}|${m.id} lists ${j}`).toContain(j);
            }
        }
    });

    it('a manifest model with no research entry is in the menu for EVERY job its manifest advertises (unit permitting)', () => {
        for (const e of MENU_MODELS.filter(x => x.source === 'manifest')) {
            expect(e.notStated).toContain(MANIFEST_SOURCE_NOTE);
            expect(e.sources[0]).toMatch(/^studio-bridge manifest: /);
        }
        const flash = MENU_MODELS.find(x => x.manifestId === 'fal-kling-v4-flash')!;
        expect(flash.jobs.map(j => j.job).sort()).toEqual(['image-to-video', 'text-to-video']);
        const k4 = MENU_MODELS.find(x => x.manifestId === 'fal-kling-v4')!;
        expect(k4.jobs.map(j => j.job).sort()).toEqual(['first-last-frame', 'image-to-video', 'text-to-video']);
        expect(k4.jobs[0].maxSec).toBe(30);
    });

    it('no video/picture menu entry points at a non-live manifest or a model the manifest does not carry', () => {
        for (const e of MENU_MODELS) {
            if (!e.jobs.some(j => isPictureOrVideoJob(j.job))) continue;      // sound has its own list
            if (e.manifestId === 'comfyui' || e.manifestId.includes(':')) continue; // GPU workflows / router doors
            const p = getProviderById(e.manifestId);
            expect(p && !p.comingSoon, `${e.manifestId} not live`).toBeTruthy();
            // a model the maker offers that the manifest doesn't carry is KEPT, marked not wired
            const carried = p!.models.some(m => m.id === e.modelId);
            expect(carried || e.wired === false, `${e.manifestId}|${e.modelId} not a manifest model and not marked wired:false`).toBe(true);
            if (!carried) expect(e.proven).toBe(false);
            expect(jobsOf(p!.capabilities).length, `${e.manifestId} advertises no video/picture job`).toBeGreaterThan(0);
        }
        // IC-Light was retired from every menu by emptying its capabilities — it must not come back.
        expect(MENU_MODELS.find(e => e.manifestId === 'fal-iclight')).toBeUndefined();
        const ids = MENU_MODELS.map(e => `${e.manifestId}|${e.modelId}`);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('a pick of a manifest-only model passes pickAllowsJob (segments reads the menu list)', async () => {
        const { pickAllowsJob } = await import('@/lib/segments');
        expect(pickAllowsJob('fal-kling-v4-flash|kling-v4-flash', 'text-to-video')).toBe(true);
        expect(pickAllowsJob('fal-kling-v4-flash|kling-v4-flash', 'first-last-frame')).toBe(false);
    });

    it('a saved pick by the old research id still finds its (re-keyed) model', async () => {
        const old = 'fal-ltx|lightricks/ltx-2.5/image-to-video/fast';
        const ranked = rankModels(MENU_MODELS, 'image-to-video', new Set<KeyName>(['fal']), 5);
        expect(chosenModel(ranked, old)?.model.modelId).toBe('ltx-2-5-fast');
        const { pickAllowsJob } = await import('@/lib/segments');
        expect(pickAllowsJob(old, 'image-to-video')).toBe(true);
    });

    it('Kling 4.0 Flash is pickable for text-to-video (menu + AD rank the same list)', () => {
        const r = rankModels(MENU_MODELS, 'text-to-video', new Set<KeyName>(['fal']), 5);
        const hit = r.find(x => x.model.manifestId === 'fal-kling-v4-flash' && x.model.modelId === 'kling-v4-flash');
        expect(hit?.unlocked).toBe(true);
    });

    it('the default text-to-video engine on a fal-only key bag is a PROVEN engine', () => {
        for (const sec of [3, 5, 8, 10, 15]) {
            const top = chosenModel(rankModels(MENU_MODELS, 'text-to-video', new Set<KeyName>(['fal']), sec), undefined)!;
            expect(top.unlocked).toBe(true);
            expect(getProviderById(top.model.manifestId)?.wireVerified, `${sec}s → ${top.model.name}`).toBe(true);
        }
    });

    it('proven = THIS model has a logged real run (proofs.ts), not just a verified door (live check 2026-11-07: Gen-4 Turbo default)', () => {
        const ALL = new Set<KeyName>(['fal', 'google', 'ltx', 'runway', 'luma', 'openrouter', 'openai', 'higgsfield']);
        for (const keys of [new Set<KeyName>(['fal']), ALL]) {
            for (const sec of [5, 8]) {
                const top = chosenModel(rankModels(MENU_MODELS, 'text-to-video', keys, sec), undefined)!;
                expect(top.model.proven, `${[...keys]} ${sec}s → ${top.model.name}`).toBe(true);
                // a door with per-model proofs logged → the default is a model with its own logged run
                const doorLogged = MODEL_PROOFS.some(p => p.manifestId === top.model.manifestId);
                if (doorLogged) expect(proofsFor(top.model.manifestId, top.model.modelId).length, top.model.name).toBeGreaterThan(0);
            }
        }
        const turbo = MENU_MODELS.find(m => m.manifestId === 'runway' && m.modelId === 'gen4_turbo');
        expect(turbo?.proven).toBe(false);
        expect(MENU_MODELS.find(m => m.manifestId === 'runway' && m.modelId === 'gen4.5')?.proven).toBe(true);
    });

    it("a model's own capabilities (maker docs) narrow its door's list (Runway: Gen-4 Turbo picture→video only, Aleph 2.0 edit only)", () => {
        const turbo = MENU_MODELS.find(m => m.manifestId === 'runway' && m.modelId === 'gen4_turbo')!;
        expect(turbo.jobs.map(j => j.job)).not.toContain('text-to-video');
        const t2v = rankModels(MENU_MODELS, 'text-to-video', new Set<KeyName>(['runway']), 5).map(r => r.model.modelId);
        expect(t2v).not.toContain('gen4_turbo');
        // TOOLS-C3 (2026-11-07): Aleph 2.0 is reused for the 'grade' job (prompt-driven
        // video re-look) — its own capabilities now carry both jobs.
        expect(MENU_MODELS.find(m => m.manifestId === 'runway' && m.modelId === 'aleph2')!.jobs.map(j => j.job).sort()).toEqual(['grade', 'video-to-video']);
        expect(MENU_MODELS.find(m => m.manifestId === 'runway' && m.modelId === 'gen4.5')!.jobs.map(j => j.job)).not.toContain('video-to-video');
    });

    it('unproven engines rank after proven ones the keys reach, but an explicit pick still wins', () => {
        const ranked = rankModels(MENU_MODELS, 'text-to-video', new Set<KeyName>(['fal']), 5);
        const firstUnproven = ranked.findIndex(r => r.unlocked && r.model.proven === false);
        const lastProven = ranked.map(r => r.unlocked && r.model.proven !== false).lastIndexOf(true);
        if (firstUnproven >= 0) expect(lastProven).toBeLessThan(firstUnproven);
        const turbo = 'fal-minimax-h3-max-turbo|minimax-h3-max-turbo';
        expect(chosenModel(ranked, turbo)?.model.modelId).toBe('minimax-h3-max-turbo');
    });

    it('drops research rows whose manifest is gone and re-keys a fal endpoint id to the manifest model id', () => {
        const row = (manifestId: string, modelId: string, name: string): ModelCapability => ({
            manifestId, provider: 'x', modelId, name, keyNeeded: 'fal', sources: ['doc'], verified: '2026-11-06',
            jobs: [{ job: 'text-to-image', inputs: ['text'], output: 'image', extras: ['seed'] }],
        });
        const out = buildMenuModels([row('no-such-manifest', 'm', 'Gone'), row('fal-esrgan', 'fal-ai/esrgan', 'Real-ESRGAN')], PROVIDERS);
        expect(out.find(e => e.manifestId === 'no-such-manifest')).toBeUndefined();
        // the research row keeps its job + numbers under the manifest's own id; the manifest's
        // upscale job (no research for it here) is added beside it, marked as not researched.
        const es = out.filter(e => e.manifestId === 'fal-esrgan');
        expect(es).toHaveLength(1);
        expect(es[0].modelId).toBe('esrgan');
        expect(es[0].source).toBe('research');
        expect(es[0].jobs.map(j => j.job)).toEqual(['text-to-image', 'upscale-image']);
        expect(es[0].jobs[0].extras).toEqual(['seed']);
        expect(es[0].notStated?.some(n => n.startsWith('upscale-image: not researched'))).toBe(true);
    });
});


/* ── Review fixes (2026-11-07) ── */
const AV = (ids: string[]) => ({ videoProviders: ids.map(id => ({ id, name: id, desc: '', capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'audio-to-video', 'extend-video', 'video-to-video'], available: true })),
    video: new Set<string>(), lipsync: new Set<string>() }) as never;

describe('A — a model the maker offers but StoryTown has not wired is SHOWN, never dropped, never a default', () => {
    const ltx = (id: string) => MENU_MODELS.find(e => e.manifestId === 'ltx-direct' && e.modelId === id);

    it('LTX 2.3 Pro (retake + extend), LTX SDR→HDR and LTX Reframe stay in the list, wired:false + proven:false + the note', () => {
        for (const [id, jobs] of [['ltx-2-3-pro', ['extend', 'retake']], ['video-to-video-hdr', ['hdr']], ['video-to-video-reframe', ['reframe']]] as const) {
            const e = ltx(id);
            expect(e, `ltx-direct|${id} dropped`).toBeTruthy();
            expect(e!.wired).toBe(false);
            expect(e!.proven).toBe(false);
            expect(e!.notStated).toContain(NOT_WIRED_NOTE);
            expect(e!.jobs.map(j => j.job).sort()).toEqual([...jobs].sort());
            const research = RESEARCH.find(r => r.manifestId === 'ltx-direct' && r.modelId === id)!;
            expect(e!.name).toBe(research.name);           // its research id + name are kept
        }
        // the wired LTX models are untouched
        expect(ltx('ltx-2-5-pro')?.wired).toBeUndefined();
        expect(ltx('ltx-2-5-fast')?.wired).toBeUndefined();
    });

    it('a not-wired model is never the default pick, and a pick of it is REFUSED by name — never swapped', async () => {
        const keys = new Set<KeyName>(['ltx']);
        for (const job of ['extend', 'retake', 'hdr', 'reframe'] as Job[]) {
            const ranked = rankModels(MENU_MODELS, job, keys, 5);
            const top = chosenModel(ranked, undefined);
            if (top) expect(top.model.wired, `${job} default = ${top.model.name}`).not.toBe(false);
        }
        const ranked = rankModels(MENU_MODELS, 'text-to-video', new Set<KeyName>(['ltx', 'fal']), 5);
        const firstNotWired = ranked.findIndex(r => r.unlocked && r.model.wired === false);
        const lastWired = ranked.map(r => r.unlocked && r.model.wired !== false).lastIndexOf(true);
        if (firstNotWired >= 0) expect(lastWired).toBeLessThan(firstNotWired);
        // the explicit pick: the LTX provider IS available (and would run ITS default model) — must refuse
        const { resolveVideoProvider } = await import('@/components/vpb/ltx/segment-provider-pick');
        for (const [pick, job, cap] of [['ltx-direct|ltx-2-3-pro', 'extend', 'extend-video'], ['ltx-direct|video-to-video-hdr', 'hdr', 'video-to-video']] as const) {
            expect(() => resolveVideoProvider(AV(['ltx-direct']), { modelPick: pick, job, duration: 5 }, cap, undefined))
                .toThrow(new RegExp(`${findMenuModel(pick)!.name.replace(/[()]/g, '.')} \\(${pick.replace('|', '\\|')}\\) is offered by the maker, not wired in StoryTown yet — nothing was made`));
        }
        // the Model menu shows it greyed, with why
        const { buildModelOptions } = await import('@/components/vpb/SegmentSettings');
        const groups = buildModelOptions(rankModels(MENU_MODELS, 'extend', new Set<KeyName>(['ltx']), 5));
        const row = groups.flatMap(g => g.rows).find(r => r.value === 'ltx-direct|ltx-2-3-pro');
        expect(row).toMatchObject({ off: true, why: NOT_WIRED_NOTE });
    }, 20_000); // cold import() of SegmentSettings: ~2 s alone, past vitest's 5 s default when check:locks runs 90 files at once

    it('buildMenuModels: live manifest + missing model → kept (wired:false); capabilities [] → dropped; re-keyed → only under the new id', () => {
        const mk = (id: string, caps: ProviderManifest['capabilities'], models: string[]): ProviderManifest =>
            ({ id, name: id, organization: 'Maker', capabilities: caps, models: models.map(m => ({ id: m, name: `${m} official`, costPerUnit: 0.1, unit: 'per-second' })),
               auth: { clientField: 'falKey' }, wireVerified: true }) as unknown as ProviderManifest;
        const row = (manifestId: string, modelId: string, job: Job): ModelCapability => ({
            manifestId, provider: 'x', modelId, name: `${modelId} research`, keyNeeded: 'fal', sources: ['doc'], verified: '2026-11-07',
            jobs: [{ job, inputs: ['video'], output: 'video' }],
        });
        const providers = [mk('live-a', ['text-to-video'], ['m1', 'm2']), mk('retired', [], ['r1']), mk('other', ['extend-video'], ['moved'])];
        const out = buildMenuModels([row('live-a', 'm-new', 'extend'), row('retired', 'r1', 'image-edit'), row('retired', 'r-new', 'extend'), row('live-a', 'moved', 'extend')], providers);
        const kept = out.find(e => e.manifestId === 'live-a' && e.modelId === 'm-new')!;
        expect(kept).toMatchObject({ wired: false, proven: false, name: 'm-new research', source: 'research' });
        expect(kept.notStated).toContain(NOT_WIRED_NOTE);
        expect(out.some(e => e.manifestId === 'retired')).toBe(false);
        expect(out.find(e => e.manifestId === 'live-a' && e.modelId === 'moved')).toBeUndefined();
        expect(out.find(e => e.manifestId === 'other' && e.modelId === 'moved')).toMatchObject({ aliases: ['live-a|moved'], name: 'moved official' });
    });

    it('the 18 LTX GPU (comfyui) rows stay exactly as researched and separate from the LTX API-key rows', () => {
        // 7 video + 1 text-to-audio + 2 upscale-video (TOOLS-C4, 2026-11-08: ltx-2.5-upscale-2x,
        // ltx-pixel-upscaler-4k-v2 — GPU door rows, owner rule: never merged with an API row)
        // + 1 Ingredients (2026-11-12: its 5 s smoke passed by eye — reference pictures on your GPU)
        // + 1 Fidelity (DFR) (owner 2026-11-12: an engine on the gate's own door — dfr-engine-lock.test.ts)
        const gpuLtx = RESEARCH.filter(r => r.manifestId === 'comfyui' && /^LTX/.test(r.name));
        // + 1 LTX 2.5 Draft row (GPU smoke 2026-11-15 T1/R2c: the real single-stage draft, workflows/text-image-to-video-draft)
        // + 3 upscale-video (ONE-DOOR 2026-12-08: ltx-upscale-x2, ltx-upscale-x4, ltx-tiled-fusion-4k — the old upscaler's GPU path)
        // + 2 engine rows (FINISH vs UPSCALE 2026-12-08: ltx-alpha-gen on the Matte card, ltx-refine-details on Refine Details)
        expect(gpuLtx).toHaveLength(18);
        for (const r of gpuLtx) {
            const m = MENU_MODELS.filter(e => e.manifestId === 'comfyui' && e.modelId === r.modelId);
            expect(m, r.modelId).toHaveLength(1);
            expect(m[0]).toEqual(r);                         // untouched: no re-key, no rename, no flags
            expect(m[0].keyNeeded).toBe('comfyui');
        }
        // the API-key LTX rows are their own entries (never folded into a GPU row, never deduped across)
        for (const id of ['ltx-2-5-pro', 'ltx-2-5-fast', 'ltx-2-3-pro']) expect(ltx(id)?.keyNeeded).toBe('ltx');
        const t2v = rankModels(MENU_MODELS, 'text-to-video', new Set<KeyName>(['ltx', 'comfyui']), 5);
        expect(t2v.some(r => r.model.manifestId === 'comfyui')).toBe(true);
        expect(t2v.some(r => r.model.manifestId === 'ltx-direct')).toBe(true);
    });
});

describe('B — every row that maps to a manifest model shows the maker\'s official name (ModelSpec.name)', () => {
    it('name = manifest ModelSpec.name; research numbers kept', () => {
        for (const e of MENU_MODELS) {
            const p = getProviderById(e.manifestId);
            const m = p?.models.find(x => x.id === e.modelId);
            if (!m || e.manifestId === 'comfyui' || !e.jobs.some(j => isPictureOrVideoJob(j.job))) continue;
            expect(e.name, `${e.manifestId}|${e.modelId}`).toBe(m.name);
        }
        const hh = MENU_MODELS.find(e => e.manifestId === 'fal-happyhorse')!;
        expect(hh.name).not.toMatch(/per fal page/);
        expect(hh.source).toBe('research');
        const f3 = MENU_MODELS.find(e => e.manifestId === 'fal-flux3')!;
        expect(f3.name).toBe(getProviderById('fal-flux3')!.models[0].name);
        const research = RESEARCH.find(r => r.manifestId === 'fal-flux3')!;
        expect(f3.jobs.find(j => j.job === research.jobs[0].job)).toEqual(research.jobs[0]); // numbers kept
    });
});

describe('C — ONE pick lookup (findMenuModel): exact id or old alias, gpu: prefix stripped, never a nearest name', () => {
    const old = 'fal-ltx|lightricks/ltx-2.5/image-to-video/fast';
    it('finds the re-keyed row by its old research id and by the gpu-prefixed spelling', () => {
        expect(findMenuModel(old)?.modelId).toBe('ltx-2-5-fast');
        expect(findMenuModel('fal-ltx|ltx-2-5-fast')?.modelId).toBe('ltx-2-5-fast');
        expect(findMenuModel('gpu:local|comfyui|ltx-2.5-two-stage-hires-v1')?.modelId).toBe('ltx-2.5-two-stage-hires-v1');
        expect(findMenuModel('fal-ltx|ltx-2-5')).toBeUndefined();          // no nearest-name match
        expect(findMenuModel(undefined)).toBeUndefined();
    });
    it('the run\'s loud stop names the model of an old-alias pick (not the raw id)', async () => {
        const { resolveVideoProvider } = await import('@/components/vpb/ltx/segment-provider-pick');
        expect(() => resolveVideoProvider(AV([]), { modelPick: old, job: 'image-to-video', duration: 5 }, 'image-to-video', undefined))
            .toThrow(new RegExp(`^${findMenuModel(old)!.name.replace(/[().]/g, '.')} isn.t available`));
    });
    it('the AD reads an alias pick as the same engine row', async () => {
        const { engineRows, findEngineRowById } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const rows = engineRows(rankModels(MENU_MODELS, 'image-to-video', new Set<KeyName>(['fal']), 5), { machine: 'GPU', reachable: null });
        expect(findEngineRowById(rows, old)?.id).toBe('fal-ltx|ltx-2-5-fast');
    });
});

describe('F — drift lock: the Bridge capability list and the engine list are the same list', () => {
    it('every live manifest model with a video/picture capability is in MENU_MODELS for EACH such job (unit permitting)', () => {
        for (const p of live) {
            if (p.id === 'comfyui' || !keyNameForField(p.auth.clientField)) continue;
            for (const m of p.models) {
                const can = jobsOf(m.capabilities?.length ? m.capabilities : p.capabilities);
                const medium = m.unit === 'per-image' ? 'image' : m.unit === 'per-second' ? 'video' : null;
                let want: Job[];
                if (m.capabilities?.length) {
                    // Mirrors modelJobs(): the model's OWN abilities (maker docs) win — e.g. lip-sync (SOUND-GRID).
                    want = can;
                } else if (medium == null) {
                    // Mirrors menu-models-builder.ts's modelJobs(): with no cost-unit medium
                    // signal, a model's OWN supportedFeatures (when they name real
                    // capabilities) win over the manifest's full capability list — never
                    // inherit a sibling model's job (owner bug, GRID check 2026-11-07: Wan
                    // 2.1 must not inherit 'text-to-image' from a sibling text-to-image
                    // model on the same manifest).
                    const own = jobsOf((m.supportedFeatures ?? []) as Capability[]).filter(j => can.includes(j));
                    want = own.length ? own : can;
                } else {
                    // Narrow by the CAPABILITY's own category (CAPABILITY_CATEGORY), not
                    // JOB_MEDIUM[job] — a mixed-media job (e.g. 'grade': fal Color Correction
                    // is pictures-only, LTX-2.3 HDR / Runway Aleph / Luma Modify / Kling Edit
                    // are video-only, same Job) has no single medium of its own. Mirrors
                    // menu-models-builder.ts's manifestJobsForMedium().
                    const capsForModel = (m.capabilities?.length ? m.capabilities : p.capabilities) as Capability[];
                    const narrowed = [...new Set(capsForModel
                        .filter(c => CAPABILITY_CATEGORY[c] === medium)
                        .map(c => CAPABILITY_TO_JOB[c])
                        .filter((j): j is Job => !!j && isPictureOrVideoJob(j)))]
                        .filter(j => can.includes(j));
                    // If the manifest's capability list maps ONLY to the OTHER medium's Job
                    // (e.g. 'relight'/'character-angle' → 'image-edit'), the model's own unit
                    // still says the real output is `medium` — fall back to the generic job
                    // for THIS medium, never the wrong-medium job (owner bug: MiniMax H3 Max
                    // Camera/Relight, per-second video models, showed under Pictures). But a
                    // manifest claiming NOTHING at all (capabilities: [], e.g. retired
                    // fal-iclight) must stay empty, never invent a job out of thin air.
                    want = narrowed.length ? narrowed
                        : can.length === 0 ? can
                        : medium === 'video' ? ['video-to-video']
                        : medium === 'image' ? ['image-edit']
                        : can;
                }
                const e = MENU_MODELS.find(x => x.manifestId === p.id && x.modelId === m.id);
                for (const j of want) expect(e?.jobs.some(s => s.job === j), `${p.id}|${m.id} (${m.name}) missing ${j}`).toBe(true);
            }
        }
    });
});
