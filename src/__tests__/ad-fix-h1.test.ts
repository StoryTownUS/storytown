/* AD-FIX H1 (Klotho rerun 4, 2026-11-17) — engines and money: the price said = the price billed; "cheapest" / "best"
   are answered by the app; engine names by one resolver. No paid calls.
     KR4-5  one price function: listVideoEngines / setVideoEngine / the pay card / "how much?" = videoCell's price at the
            REAL send = the manifest responseTransformer's cost (what Usage logs as estimatedCost).
     KR4-4  listVideoEngines sort: cheapest by this job's real price; best by the app's quality ranking.
     KR4-6  "fal-kling-v4|kling-4.0", "Kling 4.0", "kling 3 pro", "MiniMax Turbo" resolve; "Kling Pro" asks; "Kling 4.0" is never Flash; a refusal never
            says an engine can't do what its own job list says it does.
     KR4-7  a linked shot is called by its board code ("Shot 1B"), never a stale canvas letter.
     KR4-10 the started line says the clip LENGTH as a length and the WAIT as a wait. */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/capability-keys', async (orig) => ({ ...(await orig<object>()), userKeySet: () => new Set(['fal']) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-17' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { rankModels as rank } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models';
import { videoCell } from '@/components/vpb/ltx/video-cell';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { resolveEngine } from '@/lib/engine-names';
import {
    enginePrices, sortEngineRows, qualityRankOf, engineRows, engineRowFor, unknownEngineWords, listVideoEngines, setVideoEngine,
    type EngineRow,
} from '@/lib/assistant-director/ad-muybridge-tools';
import { startedResult } from '@/lib/assistant-director/ad-background-job';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useProjectStore } from '@/stores/project-store';

const ctx = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-17' } as never;
const rankModels = (job: string) => rank(CAPABILITY_MAP, job as never, ctx, 5);

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-17T12:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

/** What Usage logs for a run: the manifest's own responseTransformer cost for the send the decider made. */
function usageCost(manifestId: string, send: { seconds: number; resolution?: string; aspect: string }): number {
    const m = getProviderById(manifestId)!;
    const r = m.responseTransformer({ video: { url: 'https://x/v.mp4' } }, { capability: 'image-to-video', prompt: '', duration: send.seconds, resolution: send.resolution, aspectRatio: send.aspect } as never);
    return (r as { cost: number }).cost;
}

const ENGINES = [
    { id: 'fal-minimax-h3-max-turbo|minimax-h3-max-turbo', manifest: 'fal-minimax-h3-max-turbo' },
    { id: 'fal-kling-v3|kling-v3.0-pro', manifest: 'fal-kling-v3' },
    { id: 'fal-seedance-2.5|seedance-2.5', manifest: 'fal-seedance-2.5' },
];
const SHOT = { job: 'image-to-video', seconds: 5, aspect: '21:9', startPicture: true, startPictureSize: { w: 1584, h: 672 } };

describe('KR4-5 — one price function: quote(engine, shot) === the cost Usage logs for that run', () => {
    for (const e of ENGINES) {
        it(`${e.id}: the decider's price at the real send = the manifest's Usage cost`, async () => {
            const cell = await videoCell({ ...SHOT, want: e.id }, { ctx, filmResolution: '1080p' });
            if ('error' in cell) throw new Error(cell.error);
            expect(cell.pick).toBe(e.id);
            expect(cell.usd).not.toBeNull();
            expect(cell.usd).toBe(usageCost(e.manifest, cell.send));
        });
    }
    it('MiniMax H3 Max Turbo 5 s sent at 1080P (2210×938) is $0.40 — not the 768p base $0.20', async () => {
        const cell = await videoCell({ ...SHOT, want: ENGINES[0].id }, { ctx, filmResolution: '1080p' });
        if ('error' in cell) throw new Error(cell.error);
        expect(cell.send.resolution).toBe('1080p');
        expect(cell.usd).toBeCloseTo(0.4, 4);
    });
    it('the list (enginePrices) says the SAME number the run logs, at the size the run will send (the engine default)', async () => {
        const rows = ENGINES.map((e) => ({ id: e.id, name: e.id, how: 'your key', ready: true, makesThisLength: true, pricePerSec: 0.04, proven: true })) as EngineRow[];
        const prices = await enginePrices({ job: 'image-to-video', seconds: 5, rows, ctx });
        for (const e of ENGINES) {
            const cell = await videoCell({ job: 'image-to-video', seconds: 5, aspect: '16:9', want: e.id }, { ctx });
            if ('error' in cell) throw new Error(cell.error);
            expect(prices.get(e.id)?.usd, e.id).toBe(usageCost(e.manifest, cell.send));
        }
        expect(prices.get(ENGINES[0].id)?.words).toMatch(/^\$0\.20 for 5 s at /);   // the engine default (720p), no film size
    });
    it('LOCK: the list, setVideoEngine, the pay card and "how much?" all price through videoCell (no second price path)', () => {
        const tools = readFileSync('src/lib/assistant-director/ad-muybridge-tools.ts', 'utf8');
        const prices = tools.slice(tools.indexOf('export async function enginePrices'), tools.indexOf('export const VIDEO_QUALITY_RANK'));
        expect(prices).toContain('videoCell(');
        expect(prices).toContain("videoAskFor({ key: 'makeSegment' }");
        const pick = tools.slice(tools.indexOf('export async function pickShotEngine'), tools.indexOf('export async function unknownEngineWords'));
        expect(pick).toContain('enginePrices(');
        expect(pick).not.toMatch(/videoCostUsd\(|resolvePricingKey\(/);
        // AD-FIX I1: listVideoEngines and makeSegment's sort read ONE ranked list (rankedEngines), priced by enginePrices.
        const list = tools.slice(tools.indexOf('export async function rankedEngines'), tools.indexOf('/** Map an engine row id'));
        expect(list).toContain('enginePrices(c)');
        expect(list).toContain('await rankedEngines(args, sort)');
        // "how much?" (lookUpPrice → estimateADJobAsync) and the pay card price a video through the same decider.
        const budget = readFileSync('src/lib/assistant-director/ad-budget.ts', 'utf8');
        const rp = budget.slice(budget.indexOf('async function resolveAndPriceVideo'), budget.indexOf('export function estimateADToolCost'));
        expect(rp).toContain('videoAskFor(tool, args)');
        expect(rp).toContain('videoCell(ask)');
        // Usage: each engine's estimator and its responseTransformer use the same videoCostUsd key.
        // previs-5-true-price: Seedance 2.5's one price function is seedance25Usd (normal + video-reference rate).
        for (const [file, call] of [['fal-kling-v3.ts', "videoCostUsd('kling-v3.0-pro'"], ['fal-seedance-2.5.ts', 'seedance25Usd(req)']]) {
            const src = readFileSync(`src/lib/studio-bridge/manifests/${file}`, 'utf8');
            expect(src.split(call).length - 1, file).toBe(2);
        }
        expect(readFileSync('src/lib/studio-bridge/manifests/fal-minimax-h3-max-extras.ts', 'utf8')).toContain("makeResponseTransformer('fal-minimax-h3-max-turbo', 'minimax-h3-max-turbo')");
    });
});

const row = (name: string, extra: Partial<EngineRow> = {}): EngineRow => ({ id: `m|${name}`, name, how: 'your key', ready: true, makesThisLength: true, pricePerSec: null, proven: true, ...extra });

describe('KR4-4 — "cheapest" / "best" are the app\'s order, never memory', () => {
    it('cheapest: by this job\'s real price, lowest first (Gen-4 Turbo $0.25 before $0.60); GPU after priced; not-ready out', () => {
        const rows = [row('A'), row('Gen-4 Turbo'), row('C'), row('GPU', { how: 'your GPU' }), row('Off', { ready: false })];
        const usd: Record<string, number> = { 'm|A': 0.6, 'm|Gen-4 Turbo': 0.25, 'm|C': 0.2 };
        expect(sortEngineRows(rows, 'cheapest', (r) => usd[r.id]).map((r) => r.name)).toEqual(['C', 'Gen-4 Turbo', 'A', 'GPU']);
    });
    it('best: the quality ranking — top tiers over Flash / Turbo; only engines that make the shot in one go', () => {
        const rows = [row('Kling 4.0 Flash'), row('MiniMax H3 Max Turbo'), row('Kling 3.0 Pro'), row('Kling 4.0'), row('MiniMax H3 Max'), row('Veo 3.1 (Standard)', { makesThisLength: false })];
        expect(sortEngineRows(rows, 'best', () => null).map((r) => r.name)).toEqual(['Kling 4.0', 'MiniMax H3 Max', 'Kling 3.0 Pro', 'Kling 4.0 Flash', 'MiniMax H3 Max Turbo']);
        for (const [top, fast] of [['Kling 4.0', 'Kling 4.0 Flash'], ['MiniMax H3 Max', 'MiniMax H3 Max Turbo'], ['LTX-2.5 Pro', 'LTX-2.5 Fast'], ['Seedance 2.0', 'Seedance 2.0 Fast'], ['Gen-4.5', 'Gen-4 Turbo']]) {
            expect(qualityRankOf(top), top).toBeLessThan(qualityRankOf(fast));
        }
        expect(qualityRankOf('Seedance 2.0 (via OpenRouter)')).toBe(qualityRankOf('Seedance 2.0'));
    });
    it('listVideoEngines takes sort + forShot and its description says to ALWAYS use sort for cheapest/best', async () => {
        const ids = listVideoEngines.params.map((p) => p.id);
        expect(ids).toEqual(expect.arrayContaining(['sort', 'forShot']));
        expect(listVideoEngines.description).toMatch(/ALWAYS call this with sort/);
        expect(listVideoEngines.description).toMatch(/never from memory/);
        const bad = await listVideoEngines.run({ job: 'image-to-video', seconds: 5, sort: 'fastest' });
        expect(bad.ok).toBe(false);
        const r = await listVideoEngines.run({ job: 'image-to-video', seconds: 5, sort: 'cheapest' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/^CHEAPEST FIRST/);
        const ranked = (r.data as { ranked: Array<{ usd?: number | null }> }).ranked;
        const priced = ranked.map((x) => x.usd).filter((u): u is number => typeof u === 'number');
        expect(priced.length).toBeGreaterThan(1);
        expect(priced).toEqual([...priced].sort((a, b) => a - b));
    });
});

describe('KR4-6 — one resolver for the engine names people say', () => {
    const ranked = rankModels('image-to-video');
    const id = (r: { model: { manifestId: string; modelId: string } }) => `${r.model.manifestId}|${r.model.modelId}`;
    const view = (r: (typeof ranked)[number]) => ({ ...r.model, door: 'fal.ai' });
    it('"fal-kling-v4|kling-4.0" (the live junk), "Kling 4.0", "kling 3 pro", "MiniMax Turbo" → one engine each', () => {
        expect(resolveEngine(ranked, 'fal-kling-v4|kling-4.0', view).map(id)).toEqual(['fal-kling-v4|kling-v4']);
        expect(resolveEngine(ranked, 'Kling 4.0', view).map(id)).toEqual(['fal-kling-v4|kling-v4']);
        expect(resolveEngine(ranked, 'kling 3 pro', view).map(id)).toEqual(['fal-kling-v3|kling-v3.0-pro']);
        expect(resolveEngine(ranked, 'MiniMax Turbo', view).map(id)).toEqual(['fal-minimax-h3-max-turbo|minimax-h3-max-turbo']);
    });
    it('"Kling 4" is Kling 4.0, never Flash (also when Kling 4.0 isn\'t in the list); "Kling Pro" fits two → a plain question', () => {
        const rows = engineRows(ranked, { machine: 'Render box', reachable: false });
        const four = engineRowFor(rows, 'Kling 4', true);
        expect('row' in four && four.row?.id).toBe('fal-kling-v4|kling-v4');
        const noFull = rows.filter((r) => r.id !== 'fal-kling-v4|kling-v4');
        const none = engineRowFor(noFull, 'Kling 4.0', true);
        expect('row' in none && none.row).toBeUndefined();
        const r = engineRowFor(rows, 'Kling Pro', true);
        expect('refused' in r && r.refused).toMatch(/^Which one do you mean by "Kling Pro"\?/);
        expect('refused' in r && r.refused).toMatch(/Kling 3\.0 Pro/);
        expect('refused' in r && r.refused).toMatch(/Kling 2\.6 Pro/);
        expect('refused' in r && r.refused).toMatch(/Nothing was changed/);
    });
    it('a refusal never says an engine can\'t do what its own job list says (Kling 4.0 makes image-to-video)', async () => {
        const rows = engineRows(ranked, { machine: 'Render box', reachable: false }).filter((r) => !r.id.startsWith('fal-kling-v4|'));
        const words = await unknownEngineWords('Kling 4.0', { job: 'image-to-video', rows });
        expect(words).toMatch(/Kling 4\.0 does make an image to video shot/);
        expect(words).not.toMatch(/can'?not|can't make|not an engine that can/i);
        const none = await unknownEngineWords('Zorbo 9', { job: 'image-to-video', rows });
        expect(none).toMatch(/No engine is called "Zorbo 9"/);
        expect(none).not.toMatch(/can'?not|can't make/i);
    });
    it('setVideoEngine takes the board name ("1B") and asks on a name that fits several', () => {
        expect(setVideoEngine.precheck).toBeTypeOf('function');
        expect(setVideoEngine.description).toMatch(/question listing them/);
    });
});

describe('KR4-7 — a linked shot is "Shot 1B", never a stale canvas letter', () => {
    it('shotName prefers the board code over a live label written before the link', () => {
        useProjectStore.setState({ project: { scenes: [{ id: 'sc1', order: 0 }], shotRows: [{ id: 'r1', sceneId: 'sc1', order: 0 }, { id: 'r2', sceneId: 'sc1', order: 1 }] } } as never);
        useSegmentWired.getState().set('seg-b', { label: 'A' });
        const shots = [{ id: 'seg-a', start: 0, shotRowId: 'r1' }, { id: 'seg-b', start: 5, shotRowId: 'r2' }];
        expect(shotName('seg-b', shots)).toBe('Shot 1B');
        useSegmentWired.getState().set('seg-b', { label: '1B' });
        expect(shotName('seg-b', shots)).toBe('Shot 1B');
    });
    it('pickShotEngine drops a stale length notice and names the shot + the NEW engine', () => {
        const src = readFileSync('src/lib/assistant-director/ad-muybridge-tools.ts', 'utf8');
        const pick = src.slice(src.indexOf('export async function pickShotEngine'), src.indexOf('export async function unknownEngineWords'));
        expect(pick.indexOf('takeLengthNotice(c.full.id);')).toBeLessThan(pick.indexOf('update(c.full.id'));
        expect(pick).toContain('${who} will be made with ${label}');
        expect(pick).not.toContain('This shot will be made with');
    });
});

describe('KR4-10 — the clip length is a length, the wait is a wait', () => {
    it('"a 5-second clip (the wait is usually under a minute)" — never a bare "(about 5 s)"', () => {
        const r = startedResult({ what: 'Shot 1A', engine: 'MiniMax H3 Max Turbo · fal.ai', aboutS: 5, clipS: 5, jobId: 'shot:a' }, Promise.resolve({ ok: true, message: '' }));
        expect(r.say).toBe('Started — Shot 1A is making on MiniMax H3 Max Turbo · fal.ai — a 5-second clip (the wait is usually under a minute). I\'ll tell you when it lands.');
        expect(r.say).not.toMatch(/\(about \d+ s\)/);
        const long = startedResult({ what: 'Shot 1B', engine: 'Kling 3.0 Pro · fal.ai', aboutS: 180, clipS: 5, jobId: 'shot:b' }, Promise.resolve({ ok: true, message: '' }));
        expect(long.say).toContain('a 5-second clip (the wait is usually about 3 min)');
    });
});
