// @vitest-environment jsdom
/* LOCK — GUARD Q2 (owner OK 2026-11-18): ONE TRUTH + the Klotho check 12 leftovers
   (~/StoryTown/handoffs/klotho-check-12-2026-11-18.md, KC12-1…KC12-6). No paid call, no network.
     KC12-1  the AD's "Ready for a Reference to Video shot" list = the panel's usable list EXACTLY, shape rule included
             (Wan3.0 / Grok Imagine Video 1.5 / HappyHorse 1.1 out for a 2.39:1 shot; Higgsfield in) — 1A-like + 1C-like
     KC12-2  the Ingredients pay card's size = takeMadeSize over EVERY take of the shot (the engine's own take says it)
     KC12-3  the make card says the wait from waitRuns ("usually about a minute"), never a price
     KC12-4  MiniMax H3's Resolution list = the sizes fal's OpenAPI says it makes (480P/768P/2K/4K); the others greyed "made at …"
     KC12-5  no AD sentence about an "id" reaches the chat; a made-up id is refused BY THE ENGINE'S NAME, never "that engine"
     KC12-6  the zoomed-out (light) card says the shot's job word in full ("Reference to Video")
     ONE TRUTH  scripts/check-one-truth.mjs passes on the repo and FAILS a fake file that re-implements a fact */
import 'fake-indexeddb/auto';
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlow, ReactFlowProvider, type Node, type NodeProps } from '@xyflow/react';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey', 'higgsfieldKey']), gpuReachable: false, today: '2026-11-18' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/capability-keys', async (orig) => ({ ...(await orig<object>()), userKeySet: () => new Set(['fal', 'higgsfield']) }));
vi.mock('@/lib/assistant-director/ad-job-quote', async (orig) => ({ ...(await orig<object>()), quoteVideoJob: async () => ({ usd: 1, sizeText: null }) }));

import { CAPABILITY_MAP } from '@/lib/menu-models';
import type { KeyName } from '@/lib/capability-map';
import { rankShotModels, shotEngines, shotJobOf, shotJobLabel, type StartFrom } from '@/lib/shot-video-plan';
import { planModels, modelMenuGroups, resolutionChoices } from '@/components/vpb/SegmentSettings';
import { videoCell, cellSizeWords, takeMadeSize, modelDoorAspects, doorSizes, noToolWords, shotShape } from '@/components/vpb/ltx/video-cell';
import { listVideoEngines, switchShotPickTo } from '@/lib/assistant-director/ad-muybridge-tools';
import { dropIdTalk } from '@/lib/assistant-director/ad-honesty-grounded';
import { plainToolWords } from '@/lib/assistant-director/ad-loop';
import { plainEngineWords } from '@/lib/assistant-director/ad-plain-names';
import { useSegments } from '@/stores/segment-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { useProjectStore } from '@/stores/project-store';
import { createProject } from '@/lib/schema';
import { speedNodeTypes, LOD_ZOOM } from '@/components/vpb/canvas-speed';
import { nodeTypes } from '@/components/vpb/canvas-node-types';

const KEYS = new Set<KeyName>(['fal', 'higgsfield']);
const FILM = '2.39:1';
const REF = 'fal-minimax-h3-max-ref|minimax-h3-max';
const HIGGS = 'higgsfield|higgsfield/cinema-studio/4.0';
const idOf = (m: { manifestId: string; modelId: string }) => `${m.manifestId}|${m.modelId}`;
const nameOf = (id: string) => CAPABILITY_MAP.find((m) => idOf(m) === id)!.name;
const shot = (id: string, startFrom: StartFrom) => ({ id, job: 'text-to-video' as const, startFrom, duration: 5, prompt: 'The conductor raises the wand', status: 'idle' });

/** The panel's usable engines for a shot: the Model menu's rows (modelMenuGroups = what ModelMenu draws), minus
 *  "Can't make this shot" and "Needs a key", minus greyed rows. */
function panelUsable(seg: ReturnType<typeof shot>): string[] {
    const ranked = rankShotModels(CAPABILITY_MAP, seg, KEYS, seg.duration);
    const cant = planModels(shotJobOf(seg), KEYS, seg.duration, seg).cant;
    const fit = { tool: seg.startFrom, hasPicture: true, hasSound: false, hasRefs: true, aspect: FILM, seconds: 5, job: shotJobOf(seg), aspectsOf: modelDoorAspects };
    return modelMenuGroups({ ranked, cant }, seg.startFrom, fit, seg).filter((g) => g.lockedKey !== 'cant' && g.lockedKey !== 'key')
        .flatMap((g) => g.rows.filter((r) => !r.off).map((r) => String(r.value))).sort();
}

beforeAll(() => {
    const g = globalThis as unknown as { ResizeObserver?: unknown };
    g.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => { useOutputAspect.setState({ aspect: FILM }); });

describe('GUARD Q2 · KC12-1 — the AD\'s "Ready for" list IS the panel\'s usable list (shape rule included)', () => {
    for (const [name, tool] of [['1A-like (Ingredients)', 'ingredients'], ['1C-like (First frame)', 'first-frame']] as const) {
        it(`${name}: listVideoEngines' ready engines == the panel's usable engines, at the film's 2.39:1`, async () => {
            const seg = shot(`seg-${tool}`, tool);
            useSegments.setState({ segments: [seg as never] });
            const panel = panelUsable(seg);
            expect(panel.length).toBeGreaterThan(1);
            const list = await listVideoEngines.run({ segmentId: seg.id });
            const ad = (list.data as { engines: Array<{ id: string; ready: boolean }> }).engines.filter((e) => e.ready).map((e) => e.id).sort();
            expect(ad).toEqual(panel);
            // the pay card / run decider (videoCell) takes every one of them, and only them
            for (const id of panel) {
                const c = await videoCell({ job: 'text-to-video', want: id, seconds: 5, aspect: FILM, startFrom: tool });
                expect('error' in c ? c.error : '', id).toBe('');
            }
        });
    }
    it('1A: Wan3.0 / Grok Imagine Video 1.5 / HappyHorse 1.1 are off (shape), as on the panel; Higgsfield + MiniMax H3 Max Reference are in', async () => {
        const seg = shot('seg-1a', 'ingredients');
        useSegments.setState({ segments: [seg as never] });
        const panel = panelUsable(seg);
        expect(panel).toContain(REF);
        expect(panel).toContain(HIGGS);
        const offShape = shotEngines(CAPABILITY_MAP, seg, KEYS, 5).filter((r) => !shotEngines(CAPABILITY_MAP, seg, KEYS, 5, shotShape(seg, FILM)).includes(r)).map((r) => r.model.name);
        for (const n of ['Wan3.0', 'Grok Imagine Video 1.5', 'HappyHorse 1.1']) {
            const hit = offShape.find((x) => x.startsWith(n));
            expect(hit, `${n} is off for the shot's shape: ${offShape.join(', ')}`).toBeTruthy();
            expect(panel.map(nameOf)).not.toContain(hit);
        }
        // makeSegment's engine check (the error row the director saw): the shape reason by its name, and the
        // "Ready for" lines never list an engine the panel can't use
        const wan = CAPABILITY_MAP.find((m) => m.name.startsWith('Wan3.0') && shotEngines(CAPABILITY_MAP, seg, KEYS, 5).some((r) => r.model === m))!;
        const no = await switchShotPickTo({ segmentId: seg.id, engine: idOf(wan) }, { dryRun: true });
        expect(no).toMatch(/^Wan3\.0[^:]* can't make this shot: it makes [^—]+— this shot is 2\.39:1\./);
        const listed = [...(no ?? '').matchAll(/^- (.+?) — (\S+)/gm)].map((m) => m[2]);
        expect(listed.length).toBeGreaterThan(0);
        for (const id of listed) expect(panel, id).toContain(id);
    });
});

describe('GUARD Q2 · KC12-2 — the Ingredients pay card\'s size = takeMadeSize over every take', () => {
    const takes = [{ Model: 'Kling 4.0 Flash · fal.ai', Resolution: '1464×628' }, { Model: 'MiniMax H3 Max Reference · fal.ai', Resolution: '1568×672' }];
    it('takeMadeSize reads the take THIS engine made (shown first, then the rest)', () => {
        expect(takeMadeSize(takes, 'MiniMax H3 Max Reference')).toBe('1568×672');
        expect(takeMadeSize(takes, 'Kling 4.0 Flash')).toBe('1464×628');
        expect(takeMadeSize(takes, 'Wan3.0')).toBeNull();
        expect(takeMadeSize(takes[0], 'Kling 4.0 Flash')).toBe('1464×628');
    });
    it('the card on MiniMax H3 Max Reference says 1568×672 — never "exact size shown after the first take"', async () => {
        const c = await videoCell({ job: 'text-to-video', want: REF, seconds: 5, aspect: FILM, startFrom: 'ingredients', take: takes });
        if ('error' in c) throw new Error(c.error);
        expect(c.sizeText).toBe('1568×672');
        expect(cellSizeWords(c)).toBe('1568×672');
        expect(c.notes.join(' ')).not.toMatch(/exact size shown after the first take/);
    });
});

describe('GUARD Q2 · KC12-4 — MiniMax H3\'s sizes are the ones fal says it makes', () => {
    // fal OpenAPI (minimax/h3/text-to-video + image-to-video, research/fal-video-formats-2026-10-18.json):
    //   resolution enum ["480P", "768P", "2K", "4K"]; the manifest maps 768P/2K/4K → 720p/1440p/4k (480P not exposed).
    it('doorSizes = 720p (768P), 1440p (2K), 4k — 1080p is NOT one of them', () => {
        expect([...doorSizes('fal-minimax-h3', 'minimax-h3')].sort()).toEqual(['1440p', '4k', '720p']);
    });
    it('the Resolution list offers exactly those; 1080p / 480p are greyed with "made at …"', () => {
        const m = CAPABILITY_MAP.find((x) => idOf(x) === 'fal-minimax-h3|minimax-h3')!;
        const rows = resolutionChoices(m.jobs[0], m.manifestId, '1080p', false, m.modelId, '21:9');
        const on = rows.filter((r) => !r.off && r.value).map((r) => String(r.value));
        for (const v of on) expect(['720p', '1440p', '4k'], v).toContain(v);
        const film = rows.find((r) => r.value === '')!;
        expect(film.off).toBe(true);
        expect(film.label).toMatch(/made at/);
        for (const r of rows.filter((x) => x.value === '480p' || x.value === '1080p')) { expect(r.off, String(r.value)).toBe(true); expect(r.label).toMatch(/made at/); }
    });
});

describe('GUARD Q2 · KC12-5 — no id talk in the chat; a made-up id is refused by the engine\'s NAME', () => {
    it('an AD sentence about an id is dropped; the rest stays', () => {
        expect(dropIdTalk("The engine I tried — MiniMax H3 Max Reference — isn't the right id. I'll use MiniMax H3 Max Reference.")).toBe("I'll use MiniMax H3 Max Reference.");
        expect(plainToolWords("I'd make it now. Its ID is wrong.")).toBe("I'd make it now.");
        expect(dropIdTalk('Shot 1A is ready.')).toBe('Shot 1A is ready.');
    });
    it('a made-up id on a shown line → the engine\'s name, never "that engine"', () => {
        expect(plainEngineWords('"fal-minimax-h3-max-reference|minimax-h3-max" is not an engine')).toMatch(/MiniMax H3 Max Reference/);
        expect(plainEngineWords('"fal-minimax-h3-max-reference|minimax-h3-max" is not an engine')).not.toMatch(/that engine/);
        expect(noToolWords('fal-minimax-h3-max-reference|minimax-h3-max', 'first-frame')).toMatch(/^MiniMax H3 Max Reference has no First frame mode/);
        expect(noToolWords('zzz-nothing|nope', 'ingredients')).toMatch(/^The engine asked for is not an engine that makes a Reference to Video shot/);
    });
});

describe('GUARD Q2 · KC12-6 — the light (zoomed-out) card says the job word in full', () => {
    let host: HTMLDivElement | null = null; let root: Root | null = null;
    afterEach(() => { act(() => { root?.unmount(); }); root = null; host?.remove(); host = null; });
    const types = speedNodeTypes(nodeTypes as unknown as Record<string, React.ComponentType<NodeProps>>, ['groupNode']);
    it.each([['ingredients', 'Reference to Video'], ['first-frame', 'Image to Video']] as const)('%s → "%s" at fit zoom', (tool, word) => {
        useProjectStore.setState({ project: { ...createProject('t'), id: 'p-q2', binAssets: [], mediaShapes: {} } });
        useSegments.setState({ segments: [shot('s1', tool) as never] });
        expect(shotJobLabel(shot('s1', tool))).toBe(word);
        host = document.createElement('div'); host.style.width = '1000px'; host.style.height = '800px';
        document.body.appendChild(host); root = createRoot(host);
        const nodes: Node[] = [{ id: 'segment-s1', type: 'segmentNode', position: { x: 0, y: 0 }, data: { segmentId: 's1' } }];
        act(() => { root!.render(<ReactFlowProvider><ReactFlow nodes={nodes} edges={[]} nodeTypes={types} defaultViewport={{ x: 0, y: 0, zoom: LOD_ZOOM / 2 }} minZoom={0.02} /></ReactFlowProvider>); });
        const job = host.querySelector('[data-lite] [data-lite-job]');
        expect(job?.textContent).toBe(word);
        expect(host.textContent).not.toMatch(/Ref→Video|Image→Video/);
    });
});

describe('GUARD Q2 — ONE TRUTH: scripts/check-one-truth.mjs', () => {
    const run = (root?: string) => spawnSync(process.execPath, ['scripts/check-one-truth.mjs', ...(root ? ['--root', root] : [])], { cwd: process.cwd(), encoding: 'utf8' });
    it('passes on the repo', () => {
        const r = run();
        expect(r.status, r.stderr).toBe(0);
    });
    const BAD: Array<[string, string]> = [
        ['job word', "export const w = (seg: any) => startFromJob(seg)?.label ?? 'Text to Video';"],
        ['job word', 'export const w = (seg: any) => TOOL_NAME[seg.job];'],
        ['engines', "export const ff = Object.entries(START_MODES).filter(([, m]) => m.firstFrame);"],
        ['wait words', 'export const w = `the wait is usually about ${n} min`;'],
        ['wait words', "export const r = (runs: any[]) => runs.filter((x) => x.waitKind === 'finished');"],
        ['made size', 'export const px = (take: any) => take.Resolution;'],
        ['price', "export const usd = videoCostUsd('minimax-h3', 5, '720p');"],
        ['make started', 'export const held = (s: string) => claimsRunning(s);'], // FIX R1 (KC13-1)
        ["can't reason", "export const why = `StoryTown's door for it has no ${job} endpoint wired`;"], // FIX R1 (KC13-6)
    ];
    it.each(BAD)('a fake file that re-implements the %s fails it', (fact, code) => {
        const dir = mkdtempSync(join(tmpdir(), 'one-truth-'));
        try {
            mkdirSync(join(dir, 'src', 'lib'), { recursive: true });
            writeFileSync(join(dir, 'src', 'lib', 'clean.ts'), '// the wait is usually about 2 min — a comment quoting it is fine\nexport const ok = 1;\n');
            expect(run(dir).status).toBe(0);
            writeFileSync(join(dir, 'src', 'lib', 'bad.ts'), code + '\n');
            const r = run(dir);
            expect(r.status).toBe(1);
            expect(r.stderr).toContain(`src/lib/bad.ts:1 [${fact}]`);
        } finally { rmSync(dir, { recursive: true, force: true }); }
    });
});
