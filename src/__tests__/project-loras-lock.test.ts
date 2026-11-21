// PROJECT LoRAs LOCK (owner 2026-11-19, docs/ad/project-loras.md). A trained LoRA is a Story Bible entry of type 'lora'
// (a PROJECT asset); ONE resolver `shotLora` answers "which LoRA does this shot use" for the card, the run, the job line
// and the AD; a LoRA never silently drops; Training lives in Settings, not the Visualize menu.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';

vi.mock('@/lib/training/training-storage', () => ({
    uploadClip: vi.fn(), clipDownloadUrls: vi.fn(async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://store.example/${p}?sig`]))),
    versionUploadUrl: vi.fn(), storedSize: vi.fn(async () => 428_000_000),
}));
vi.mock('@/lib/providerStore', async (orig) => ({
    ...(await orig<typeof import('@/lib/providerStore')>()),
    getProviderConfig: () => ({ comfyMachines: { cloud: { url: 'https://pod-8888.proxy.runpod.net', token: 't'.repeat(40) } } }),
}));
let gpuList: string[] = [];
vi.mock('@/lib/ai/comfyui-client', async (orig) => ({
    ...(await orig<typeof import('@/lib/ai/comfyui-client')>()),
    listLoras: vi.fn(async () => gpuList), refreshLoras: vi.fn(),
}));

import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { useTrainingStore } from '@/stores/training-store';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';
import {
    LORA_SLOT_RECIPES, NO_SLOT_LINE, STYLE_LORA_DEFAULT_STRENGTH, createProjectLora, keepLoraVersion, loraRef, readyShotLora,
    setLoraUse, setLoraVersion, shotLora, isStoryEntity,
} from '@/lib/project-lora';
import { setShotStyleLora } from '@/lib/style-lora';
import { shotSettings, takeSettings } from '@/components/vpb/ltx/use-segment-runner';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS, confirmChange } from '@/lib/assistant-director/ad-change-check';
import { findBibleCard } from '@/lib/entity-name-key';
import { mergeScriptIntoBible } from '@/hooks/use-entity-extraction';
import { storyCards } from '@/lib/assistant-director/ad-bible-tools';
import { castFolders } from '@/components/bible/cast-folders';
import { stageTabLabel } from '@/components/AppHeader';
import { SETTINGS_TABS, settingsTabFromWord } from '@/lib/settings-tabs';
import { ProjectLorasView, LORA_PRO_LINE } from '@/components/bible/ProjectLorasPanel';
import { NO_TARGET_LINE } from '@/components/training/TrainingStudio';
import type { BibleEntity, Project } from '@/lib/schema';
import type { Segment } from '@/lib/segments';
import { useCloudGpuStore as gpuSplitStore } from '@/lib/cloud-gpu/cloud-gpu';
import { beforeEach as gpuSplitBeforeEach } from 'vitest';
// gpu split (2026-11-20): training talks to the TRAINING rental (training-store connectedPod) — ready at the same pod
gpuSplitBeforeEach(() => gpuSplitStore.setState({ rental: null, training: { podId: 'pod', url: 'https://pod-8888.proxy.runpod.net', token: 't'.repeat(40),
  gpu: 'NVIDIA A100-SXM4-80GB', costPerHr: 2, maxHours: 3, profile: 'train', rentedAt: new Date().toISOString(), phase: 'ready', detail: 'ready to train',
  minutesLeft: null, busyWith: [], idleSince: null, idleWarned: false, lastChecked: 0 } }));

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const GPU = 'comfyui|ltx-2.5-i2v-single-stage-distilled';
const FILE = 'storytown/train-job1-step2000.safetensors';
const seg = (over: Partial<Segment> = {}): Segment => ({ id: 's1', timelineId: 't', trackId: 'v1', start: 0, duration: 5, job: 'image-to-video',
    prompt: 'the horns answer', status: 'idle', source: {}, modelPick: GPU, ...over } as unknown as Segment);

let orch: BibleEntity;
function seed(opts: { trained?: boolean; installed?: boolean; use?: BibleEntity['lora'] extends infer L ? L extends { useOn?: infer U } ? U : never : never } = {}) {
    useProjectStore.setState({ project: { id: 'p1', name: 'Klotho', bibleEntities: [], scenes: [
        { id: 'sc1', order: 0, heading: 'INT. HALL - NIGHT', characterIds: [] }, { id: 'sc2', order: 1, heading: 'EXT. STEPS - DAY', characterIds: [] }],
    shotRows: [{ id: 'row2', sceneId: 'sc2', characterIds: [] }], binAssets: [] } as never });
    const st = useProjectStore.getState();
    // the Orchestra background GROUP (a character) and the Orchestra LoRA share a name — they must never be confused
    st.addBibleEntity('character', 'Orchestra', 'sixty players', { source: 'user', castKind: 'background-group' } as never);
    orch = st.addBibleEntity('lora', 'Orchestra', '', { source: 'user', lora: { learns: 'music', trigger: 'ORCHESTRA_ST', useOn: opts.use,
        versions: opts.trained === false ? [] : [{ step: 2000, path: 'u1/d1/versions/step_2000.safetensors', bytes: 428_000_000, name: 'Orchestra v1',
            keptAt: '2026-11-19T00:00:00Z', jobId: 'job1', ...(opts.installed === false ? {} : { gpuFile: FILE }) }] } });
    useSegments.setState({ segments: [seg()] });
}
const proj = () => useProjectStore.getState().project as Project;

beforeEach(() => {
    gpuList = [FILE];
    setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
    seed();
});
afterEach(() => vi.unstubAllGlobals());

describe('ONE resolver: shotLora(shot, project, pick)', () => {
    it('no pick + no default → none; "Use on new shots: all" → every GPU shot; a scene default beats all; a hand pick wins; None beats the default', () => {
        expect(shotLora(seg(), proj(), GPU)).toBeNull();
        seed({ use: 'all' });
        expect(shotLora(seg(), proj(), GPU)).toMatchObject({ from: 'default', name: 'Orchestra', file: FILE, sends: true, strength: STYLE_LORA_DEFAULT_STRENGTH });
        const other = useProjectStore.getState().addBibleEntity('lora', 'Night look', '', { source: 'user', lora: { learns: 'look', useOn: { sceneIds: ['sc2'] },
            versions: [{ step: 1, path: 'u1/d2/versions/step_1.safetensors', bytes: 1, name: 'Night v1', keptAt: '', gpuFile: 'storytown/night.safetensors' }] } });
        expect(shotLora(seg({ shotRowId: 'row2' }), proj(), GPU)?.entryId).toBe(other.id);   // scene 2's default
        expect(shotLora(seg({ styleLora: loraRef(orch.id) }), proj(), GPU)?.from).toBe('shot');
        expect(shotLora(seg({ styleLora: 'none' }), proj(), GPU)).toBeNull();                // None is a real choice
        expect(shotLora(seg(), proj(), 'fal|ltx-2.5-fast')).toBeNull();                       // a default rides only on GPU shots
    });
    it('identity by id; an OLD shot holding a file name keeps working (named by its Bible entry when one owns it)', () => {
        expect(shotLora(seg({ styleLora: FILE, styleLoraStrength: 0.7 }), proj(), GPU)).toMatchObject({ name: 'Orchestra', file: FILE, strength: 0.7, sends: true });
        expect(shotLora(seg({ styleLora: 'LTX/old-grain.safetensors' }), proj(), GPU)).toMatchObject({ name: 'old-grain', file: 'LTX/old-grain.safetensors', sends: true });
        expect(shotLora(seg({ styleLora: 'bible:gone' }), proj(), GPU)).toMatchObject({ sends: false, needs: 'gone' });
    });
    it('never silent: no slot / not your GPU → the plain line; not installed → "isn\'t on your GPU yet"; untrained → train it', () => {
        expect(shotLora(seg({ styleLora: loraRef(orch.id) }), proj(), 'fal|ltx-2.5-fast')).toMatchObject({ sends: false, line: NO_SLOT_LINE });
        expect(shotLora(seg({ styleLora: loraRef(orch.id) }), proj(), 'comfyui|ltx-cinemagraph')).toMatchObject({ sends: false, line: NO_SLOT_LINE });
        expect(shotLora(seg({ styleLora: loraRef(orch.id) }), proj(), GPU, ['storytown/other.safetensors']))
            .toMatchObject({ sends: false, needs: 'install', line: 'The Orchestra LoRA isn\'t on your GPU yet — install it.' });
        seed({ trained: false });
        expect(shotLora(seg({ styleLora: loraRef(orch.id) }), proj(), GPU)).toMatchObject({ sends: false, needs: 'train' });
    });
    it('LORA_SLOT_RECIPES = exactly the recipes whose manifest declares style_lora + lora_strength', () => {
        const withSlot = readdirSync(join(process.cwd(), 'workflows')).flatMap((d) => {
            const f = join(process.cwd(), 'workflows', d, 'manifest.json');
            if (!existsSync(f)) return [];
            const m = JSON.parse(readFileSync(f, 'utf8')) as { id: string; inputs?: { role: string }[] };
            const roles = (m.inputs ?? []).map((i) => i.role);
            return roles.includes('style_lora') && roles.includes('lora_strength') ? [m.id] : [];
        });
        expect([...LORA_SLOT_RECIPES].sort()).toEqual([...new Set(withSlot)].sort());
    });
    it('the card, the run, the job line and the AD read it through shotLora (no second reader)', () => {
        for (const f of ['src/components/vpb/SegmentSettings.tsx', 'src/components/vpb/ltx/use-segment-runner.ts', 'src/lib/assistant-director/ad-muybridge-tools.ts',
            'src/lib/assistant-director/ad-read-backs-muybridge.ts', 'src/lib/style-lora.ts']) expect(read(f), f).toMatch(/shotLora\(/);
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).not.toMatch(/seg\.styleLora/);              // the run never reads the raw field
        expect(runner).toMatch(/readyShotLora\(seg, `comfyui\|\$\{cell\.modelId\}`\)/);
    });
});

describe('the run + the job line', () => {
    it('shotSettings sends the resolved file + strength (a default too); the take says the LoRA by its Bible name', () => {
        seed({ use: 'all' });
        expect(shotSettings(seg())).toMatchObject({ styleLora: FILE, styleLoraStrength: 1 });
        expect(takeSettings(seg(), 'LTX 2.5 · your GPU')['Style LoRA']).toBe('Orchestra (Orchestra v1) at 1 — the project default');
        expect(shotSettings(seg({ styleLora: 'none' })).styleLora).toBeUndefined();
        expect(takeSettings(seg({ modelPick: 'fal|ltx-2.5-fast', styleLora: loraRef(orch.id) }), 'LTX 2.5 Fast')['Style LoRA']).toContain(NO_SLOT_LINE);
    });
    it('a project LoRA not on the GPU: the run installs it first (from storage onto the SHOTS GPU), else STOPS with the plain line', async () => {
        seed({ installed: false });
        // gpu split: the version goes FROM STORAGE onto the shots GPU (putVersionOnShotsGpu → the gate's /gate/loras)
        gpuSplitStore.setState({ rental: { ...gpuSplitStore.getState().training!, podId: 'shots', url: 'https://shots-8888.proxy.runpod.net', profile: 'render', detail: 'ready' } });
        const s = seg({ styleLora: loraRef(orch.id) });
        gpuList = [];
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'no such job' }), { status: 404 })));
        await expect(readyShotLora(s, GPU)).rejects.toThrow(/The Orchestra LoRA isn't on your GPU yet — install it/);
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (String(url) === 'https://shots-8888.proxy.runpod.net/gate/loras') { gpuList = [FILE]; return new Response(JSON.stringify({ lora_name: FILE, bytes: 1 }), { status: 200 }); }
            return new Response('{}', { status: 404 });
        }));
        expect(await readyShotLora(s, GPU)).toMatchObject({ sends: true, file: FILE });
        expect(proj().bibleEntities.find((e) => e.id === orch.id)?.lora?.versions[0].gpuFile).toBe(FILE); // remembered on the entry
    });
});

describe('the card slot (setShotStyleLora): by entry id, None, default, strength centred on Lightricks\' 1.0', () => {
    it('writes by id and reads back through the resolver; strength 0–2', async () => {
        expect(await setShotStyleLora('s1', { lora: loraRef(orch.id), strength: 0.6 })).toMatchObject({ ok: true, styleLora: loraRef(orch.id), name: 'Orchestra', strength: 0.6 });
        expect(await setShotStyleLora('s1', { lora: 'none' })).toMatchObject({ ok: true, styleLora: 'none' });
        expect((await setShotStyleLora('s1', { lora: 'bible:nope' })).ok).toBe(false);
        expect(STYLE_LORA_DEFAULT_STRENGTH).toBe(1);
        const card = read('src/components/vpb/SegmentSettings.tsx');
        expect(card).toMatch(/type="range" aria-label="Style LoRA strength" min=\{0\} max=\{STYLE_LORA_MAX_STRENGTH\}/);
        expect(card).toMatch(/optgroup label="This project"/);
        expect(card).toMatch(/GPU_ONLY_HINT/);
        expect(read('src/lib/project-lora.ts')).toContain('Runs on your GPU (LTX). Pick your GPU as the engine to use a LoRA.');
        for (const f of ['src/components/vpb/SegmentSettings.tsx', 'src/components/vpb/MuybridgeOutputNode.tsx'])
            expect(read(f), f).not.toMatch(/models\/loras\/LTX\/|24 GB card|LTX-2\.5 \(local\)/);
    });
});

describe('trap 1: a LoRA entry is a project asset — never pruned, extracted, a cast member or a story card', () => {
    it('the script merge keeps it; story / cast / card finders never see it unless asked for LoRAs', () => {
        mergeScriptIntoBible([{ id: 'l1', type: 'scene_heading', text: 'INT. HALL - NIGHT' }, { id: 'l2', type: 'character', text: 'MARA' }, { id: 'l3', type: 'dialogue', text: 'Again.' }] as never);
        mergeScriptIntoBible([] as never);
        const ents = proj().bibleEntities;
        expect(ents.find((e) => e.id === orch.id)?.lora?.versions).toHaveLength(1);
        expect(ents.filter((e) => e.type === 'lora')).toHaveLength(1);         // never re-extracted / doubled
        expect(storyCards().some((e) => e.type === 'lora')).toBe(false);
        expect(JSON.stringify(castFolders(ents, new Set()))).not.toContain(orch.id);
        expect(findBibleCard(ents, 'Orchestra')).toMatchObject({ entry: { type: 'character' } });            // the group, not ambiguous
        expect(findBibleCard(ents, 'Orchestra', { kinds: ['lora'] })).toMatchObject({ entry: { id: orch.id } });
        expect(isStoryEntity(orch)).toBe(false);
    });
});

describe('trap 3 + 6: durable versions; the project round-trips through the cloud save with its LoRA entry', () => {
    it('a kept training version lands on the entry with its storage path (never blob:), in use', async () => {
        useTrainingStore.setState({ target: { kind: 'music', entityId: orch.id, name: 'Orchestra' }, choices: { preset: 'music', trigger: 'ORCHESTRA_ST' } as never,
            consent: false, kept: {}, job: { jobId: 'job2', datasetId: 'd2', startedAt: 0, published: { 3000: { step: 3000, path: 'u1/d2/versions/step_3000.safetensors', bytes: 428_000_000 } }, publishErrors: {} } });
        await useTrainingStore.getState().keepVersion(3000, 'Orchestra v2');
        const l = proj().bibleEntities.find((e) => e.id === orch.id)!.lora!;
        expect(l.versions.at(-1)).toMatchObject({ step: 3000, path: 'u1/d2/versions/step_3000.safetensors', jobId: 'job2', name: 'Orchestra v2' });
        expect(l.inUse).toBe(3000);
        expect(JSON.stringify(l)).not.toMatch(/blob:|data:/);
    });
    it('stripRuntimeFields (the Supabase save) keeps the entry whole', async () => {
        const { SupabaseRepository } = await import('@/lib/supabase-repository');
        const clean = (SupabaseRepository.prototype as unknown as { stripRuntimeFields: (p: Project) => Project }).stripRuntimeFields.call({}, proj());
        const back = JSON.parse(JSON.stringify(clean)) as Project;
        expect(back.bibleEntities.find((e) => e.id === orch.id)).toEqual(proj().bibleEntities.find((e) => e.id === orch.id));
    });
});

describe('trap 4: Training is Pro — Free sees the group read-only with one plain line', () => {
    it('writes refuse on Free; the view shows the Pro line and no buttons', async () => {
        setPersonaAccount({ userId: 'u1', tier: 'free', proStorageGb: null, savedPick: null });
        expect(await createProjectLora('Look', 'style')).toMatchObject({ ok: false, error: expect.stringContaining('Pro plan') });
        expect(await setLoraUse(orch.id, 'all')).toMatchObject({ ok: false });
        const noop = async () => null;
        const html = renderToStaticMarkup(React.createElement(ProjectLorasView, { entries: [orch], scenes: [], paid: false, onCreate: noop, onVersion: () => {}, onUse: () => {}, onInstall: () => {} }));
        expect(html).toContain(LORA_PRO_LINE);
        expect(html).not.toMatch(/data-lora-add|data-lora-train|Install it/);
        const paid = renderToStaticMarkup(React.createElement(ProjectLorasView, { entries: [orch], scenes: [], paid: true, onCreate: noop, onVersion: () => {}, onUse: () => {}, onInstall: () => {} }));
        expect(paid).toMatch(/Train more/);
        expect(paid).toContain(`/training?entity=${orch.id}&amp;kind=music`);
    });
});

describe('trap 5: Training lives in Settings, not the Visualize menu; /training stays the page', () => {
    it('header, Settings tab, deep link, both doors named', () => {
        expect(read('src/components/AppHeader.tsx')).not.toMatch(/label: 'Training Studio', href: '\/training'/);
        expect(stageTabLabel('visualize', '/training')).toBe('Visualize');
        expect(stageTabLabel('visualize', '/bible')).toBe('Story Bible');
        expect(existsSync(join(process.cwd(), 'src/app/(pipeline)/training/page.tsx'))).toBe(true);
        expect(SETTINGS_TABS.find((t) => t.id === 'training')?.label).toBe('Training');
        expect(settingsTabFromWord('training studio')).toBe('training');
        expect(read('src/components/SettingsPanel.tsx')).toMatch(/activeTab === 'training' && <TrainingTab \/>/);
        expect(NO_TARGET_LINE).toMatch(/project LoRA/);
        expect(NO_TARGET_LINE).toMatch(/Train this actor/);
    });
});

describe('the AD: one door each, the same functions, read back', () => {
    it('newProjectLora / setProjectLora / openTraining are CONFIRMS; the shot LoRA by NAME through setShotSettings', async () => {
        for (const k of ['newProjectLora', 'setProjectLora', 'openTraining']) expect(k in CONFIRMS, k).toBe(true);
        let r = await getADTool('newProjectLora')!.run({ name: 'Night look', kind: 'style' });
        expect(r.ok, r.message).toBe(true);
        expect((await confirmChange('newProjectLora', {}, r)).ok).toBe(true);
        expect((await getADTool('newProjectLora')!.run({ name: 'night LOOK', kind: 'style' })).ok).toBe(false); // one name rule
        r = await getADTool('setProjectLora')!.run({ lora: 'Orchestra', use: 'scenes', scenes: '2' });
        expect(r.ok, r.message).toBe(true);
        expect((await confirmChange('setProjectLora', { use: 'scenes' }, r)).ok).toBe(true);
        expect(proj().bibleEntities.find((e) => e.id === orch.id)?.lora?.useOn).toEqual({ sceneIds: ['sc2'] });
        r = await getADTool('setShotSettings')!.run({ segmentId: 's1', styleLora: 'Orchestra', styleLoraStrength: 0.8 });
        expect(r.ok, r.message).toBe(true);
        expect(useSegments.getState().segments[0]).toMatchObject({ styleLora: loraRef(orch.id), styleLoraStrength: 0.8 });
        const v = await confirmChange('setShotSettings', { segmentId: 's1', styleLora: 'Orchestra', styleLoraStrength: 0.8 }, r);
        expect(v.ok, v.message).toBe(true);
        expect(v.message).toContain('Orchestra');
        expect((await getADTool('setShotSettings')!.run({ segmentId: 's1', styleLora: 'Nope' })).message).toMatch(/No project LoRA is called "Nope". This project's LoRAs: Orchestra, Night look/);
        const open = await getADTool('openTraining')!.run({ lora: 'orchestra' });
        expect(open).toMatchObject({ ok: true, data: { navigateTo: `/training?entity=${encodeURIComponent(orch.id)}&kind=music` } });
        const status = await getADTool('bibleStatus')!.run({});
        expect(status.message).toMatch(/Project LoRAs[^\n]*\n- Orchestra — learns Motion, the sound drives it \(Music → picture\) · trigger word ORCHESTRA_ST/);
    });
    it('version choice is one action, two doors (panel + setProjectLora call setLoraVersion)', async () => {
        await keepLoraVersion(orch.id, { step: 4000, path: 'u1/d1/versions/step_4000.safetensors', bytes: 1, name: 'Orchestra v2', keptAt: '' });
        expect((await setLoraVersion(orch.id, 2000)).ok).toBe(true);
        const r = await getADTool('setProjectLora')!.run({ lora: 'Orchestra', version: 'Orchestra v2' });
        expect(r.ok, r.message).toBe(true);
        expect((await confirmChange('setProjectLora', { version: 'Orchestra v2' }, r)).ok).toBe(true);
        expect(read('src/components/bible/ProjectLorasPanel.tsx')).toMatch(/setLoraVersion\(id, step\)/);
        expect(read('src/lib/assistant-director/ad-lora-tools.ts')).toMatch(/await setLoraVersion\(e\.id, v\.step\)/);
    });
});
