/* ═══════════════════════════════════════════════════════════════
   LTX-LATEST lock (owner 2026-12-10: "don't retire LTX, make sure we have the latest one, LTX is at 2.5").
   LOCKS.md row "LTX = the latest on fal".
   1. No card offers an LTX endpoint missing from fal's list (snapshot fixtures/fal-ltx-list-2026-12-10.json); the 19B
      rows stay on the grid, CLOSED, in no menu.
   2. A fal 410 / 404 = "retired by its maker" — never "unreachable" (the AD said "fal unreachable" on a live 410).
   3. LTX 2.5 Shot Edit: Guide Frames pinned, max 10 — the strip, Make it and the wire.
   4. A saved card on 19B says so and pre-picks LTX-2.3 22B (never runs it); each LTX 2.3 Quality row opens on its model.
   No network, fake keys only.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import SNAPSHOT from './fixtures/fal-ltx-list-2026-12-10.json';
import { PROVIDERS, getProviderById } from '@/lib/studio-bridge/registry';
import { GRID, guideFramesOf } from '@/lib/studio-bridge/grid';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { refuseRetiredModel } from '@/lib/studio-bridge/routing';
import { guideBlock, type GuidePin } from '@/lib/studio-bridge/guide-frames';
import { isFalRetiredAnswer, retiredByFalWords } from '@/lib/studio-bridge/provider-job-failed';
import { httpFailWords } from '@/lib/http-fail-words';
import { classifyFailure } from '@/lib/assistant-director/ad-errors';
import { TOOLS, TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { changeEngineRows, retiredPick } from '@/components/vpb/change-card-facts';
import { CLIP_TOOLS } from '@/lib/clip-tools';
import type { GenerationRequest } from '@/lib/studio-bridge/types';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

const LISTED = new Set((SNAPSHOT as { endpoints: string[] }).endpoints);
const CTX: TruthContext = { keyBag: new Set(['falKey', 'runwayKey', 'lumaKey', 'klingAccessKey', 'klingSecretKey', 'akoolKey', 'higgsfieldKey', 'openrouterKey', 'replicateKey', 'googleKey']), gpuReachable: false, today: '2026-12-10' };
const CHANGE = TOOLS.filter(t => t.inputMedia === 'video' && t.gridJob === 'video-to-video' && t.runState === 'byok');
const OFFERED = new Set([
    ...CHANGE.flatMap(t => changeEngineRows(TOOL_BY_KEY[t.key]!, CTX, '').map(r => r.id)),
    ...(['grade', 'upscale-video'] as const).flatMap(j => toolEngines(j, CTX).map(e => e.cell.menuId)),
]);
const spec = (id: string) => getProviderById(id.split('|')[0])?.models.find(m => m.id === id.split('|')[1]);
/** The fal endpoint a model sends to (its technicalName, door words stripped). */
const endpointOf = (id: string) => (spec(id)?.technicalName ?? '').replace(/ \(.*$/, '');
const P19 = 'fal-ltx|ltx-2-19b', P19D = 'fal-ltx|ltx-2-19b-distilled', P22 = 'fal-ltx|ltx-2-3-22b-v2v', SHOT = 'fal-ltx|ltx-2-5-shot-edit';
const req = (model: string, extra: Record<string, unknown> = {}) => ({
    type: 'video', capability: 'video-to-video', prompt: 'night', sourceVideo: 'https://example.test/clip.mp4', duration: 5,
    providerOptions: { model, ...extra },
}) as unknown as GenerationRequest;

describe('1 · every LTX a card offers is on fal\'s list; 19B is closed, kept', () => {
    it('each offered LTX model sends to an endpoint fal lists', () => {
        const ltx = [...OFFERED].filter(id => /ltx/i.test(endpointOf(id)));
        expect(ltx).toEqual(expect.arrayContaining([P22, SHOT, 'fal-ltx-25-hdr|ltx-2-5-sdr-to-hdr', 'fal-ltx-quality-effects|ltx-2-3-quality-day-to-night']));
        for (const id of ltx) expect(LISTED.has(endpointOf(id)), `${id} → ${endpointOf(id)}`).toBe(true);
    });
    it('LTX-2 19B (+ Distilled): still grid rows, closed by the maker, on no card', () => {
        for (const id of [P19, P19D]) {
            const cell = GRID.flatMap(r => r.cells).find(c => c.menuId === id);
            expect(cell?.retiringAt, id).toBe('2026-12-10');
            expect(OFFERED.has(id), id).toBe(false);
            expect(LISTED.has(endpointOf(id)), id).toBe(false);
        }
    });
    it('a send naming 19B is refused before anything goes out, in the maker-retired words', () => {
        expect(() => refuseRetiredModel(getProviderById('fal-ltx')!, req('ltx-2-19b'))).toThrow(/LTX-2 19B Video to Video was retired by its maker on 2026-12-10.*Nothing was sent/);
        expect(() => refuseRetiredModel(getProviderById('fal-ltx')!, req('ltx-2-3-22b-v2v'))).not.toThrow();
    });
    it('LTX-2.3 22B takes 19B\'s jobs, has no first/last frame, and a no-model performance transfer runs it (not 19B)', async () => {
        for (const ability of ['restyle-video', 'reimagine-performance', 'performance-transfer', 'relight-video', 'background-video'] as const) {
            expect(spec(P22)?.capabilities, ability).toContain(ability);
        }
        expect(guideFramesOf(P22)).toBeUndefined();
        const m = getProviderById('fal-ltx')!;
        const out = await m.requestTransformer({ ...req(''), capability: 'performance-transfer', providerOptions: {} } as never);
        expect(out.url).toBe('https://queue.fal.run/fal-ai/ltx-2.3-22b/video-to-video');
        await expect(async () => m.requestTransformer(req('ltx-2-3-22b-v2v', { controls: { pose: { enabled: true } } }))).rejects.toThrow(/no pose guide/);
    });
});

describe('2 · a fal 410 / 404 is "retired by its maker", never "unreachable"', () => {
    it('the words', () => {
        expect(isFalRetiredAnswer(410, '')).toBe(true);
        expect(isFalRetiredAnswer(404, '', true)).toBe(true);   // submit: no such endpoint
        expect(isFalRetiredAnswer(404, '')).toBe(false);        // a poll: no such request — not a retirement
        expect(retiredByFalWords('LTX-2 19B')).toMatch(/was retired by its maker/);
        expect(httpFailWords('Restyle', 410, 'gone')).toMatch(/retired by its maker/);
        const mapped = getProviderById('fal-ltx')!.errorMapper(410, '{"detail":"This endpoint is deprecated and no longer available."}');
        expect(mapped.userMessage).toMatch(/retired by its maker/);
        expect(mapped.userMessage).not.toMatch(/unreachable|reach|connection/i);
        expect(mapped.retryable).toBe(false);
    });
    it('the AD never types a retired model as "network" (its next move would offer a retry)', () => {
        expect(classifyFailure('Video routing failed: fal.ai LTX submit error (410): {"detail":"This endpoint is deprecated and no longer available."}')).not.toBe('network');
        expect(classifyFailure(retiredByFalWords('This LTX model (fal-ai/ltx-2-19b/video-to-video)') + ' (HTTP 410)')).toBe('tool-unavailable');
    });
});

describe('3 · LTX 2.5 Shot Edit: guide frames pinned, max 10', () => {
    const pins = (n: number): GuidePin[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, at: i * 0.2, lookKey: `new-pic:p:${i}` }));
    it('the strip', () => {
        expect(guideFramesOf(SHOT)).toEqual({ kind: 'pinned', min: 1, max: 10 }) // LTX-FIX: fal requires keyframes;
        expect(guideBlock(guideFramesOf(SHOT), pins(10))).toBeNull();
        expect(guideBlock(guideFramesOf(SHOT), pins(11), {}, 'LTX 2.5 Shot Edit')).toMatch(/at most 10 guide frames.*remove 1/);
    });
    it('the wire: keyframes [{image_url, time}], required, ≤ 10', async () => {
        const m = getProviderById('fal-ltx')!;
        const card = (n: number) => ({ cardSettings: { keyframes: Array.from({ length: n }, (_, i) => `https://example.test/${i}.png`), keyframe_times: Array.from({ length: n }, (_, i) => i * 0.5) } });
        const out = await m.requestTransformer(req('ltx-2-5-shot-edit', card(2)));
        expect(out.url).toBe('https://queue.fal.run/lightricks/ltx-2.5/shot-edit');
        expect((out.body as Record<string, unknown>).keyframes).toEqual([{ image_url: 'https://example.test/0.png', time: 0 }, { image_url: 'https://example.test/1.png', time: 0.5 }]);
        await expect(async () => m.requestTransformer(req('ltx-2-5-shot-edit', card(11)))).rejects.toThrow(/at most 10/);
        await expect(async () => m.requestTransformer(req('ltx-2-5-shot-edit', { cardSettings: {} }))).rejects.toThrow(/at least one guide frame/);
    });
});

describe('4 · old cards + the preset rows', () => {
    it('a saved 19B pick: the words + LTX-2.3 22B pre-picked', () => {
        expect(retiredPick(P19, '2026-12-10')).toEqual({ words: 'LTX-2 19B was retired by fal — pick another', next: P22 });
        expect(retiredPick(P19D, '2026-12-10')?.words).toBe('LTX-2 19B Distilled was retired by fal — pick another');
        expect(retiredPick(P22, '2026-12-10')).toBeNull();
        for (const t of CHANGE) {
            const rows = changeEngineRows(TOOL_BY_KEY[t.key]!, CTX, P19).map(r => r.id);
            if (spec(P19)?.capabilities?.includes(t.gridAbility!)) expect(rows, t.key).toContain(P22); // the successor is on every card 19B was
        }
    });
    it('Day to Night / Clean Plate / Water / Layout to Render open on their LTX 2.3 Quality model, on that card', () => {
        const want: Record<string, string> = { 'day-to-night': 'day-to-night', 'clean-plate': 'clean-plate', water: 'water-simulation', 'layout-to-render': 'render-to-real' };
        for (const [row, job] of Object.entries(want)) {
            const t = CLIP_TOOLS.find(x => x.id === row)!;
            expect(t.engine, row).toBe(`fal-ltx-quality-effects|ltx-2-3-quality-${job}`);
            expect(endpointOf(t.engine!)).toBe(`fal-ai/ltx-2.3-quality/${job}`);
            expect(changeEngineRows(TOOL_BY_KEY[t.modifier!]!, CTX, '').map(r => r.id), row).toContain(t.engine);
        }
    });
    it('every registered LTX model names its endpoint (no hidden LTX row)', () => {
        const ltx = PROVIDERS.filter(p => p.id.startsWith('fal-ltx')).flatMap(p => p.models.map(m => `${p.id}|${m.id}`));
        expect(ltx).toEqual(expect.arrayContaining([P19, P19D, P22, SHOT]));
    });
});
