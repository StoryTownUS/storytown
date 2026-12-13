// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   MONEY-GRID guards (owner 2026-11-11): "the engine the director picks = the one that RUNS = the
   price shown BEFORE = what the usage ledger records. Never a silent swap." Map: docs/ad/money-doors.md.
   (a) every costly AD picture tool: engine on the card == engine sent == engine logged, and the card's
       price == the Bridge's own price for the request AS SENT. Only the network is mocked.
   (b) no paid picture send is reachable without the grid: AD tools choose engines only through
       pictureCell; a named engine the keys can't run is refused before any fetch; the Bridge refuses a
       picture model that isn't on the door (executeManifest + submitAsyncJob).
   (c) every grid cell has a price — the cells that still don't are pinned and may only shrink.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const KEYS = { googleKey: 'g-key', falKey: 'f-key', openrouterKey: 'o-key', openaiKey: 'k-key', elevenlabsKey: 'e-key-0123456789' };
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ ...KEYS }), getUserApiKey: () => undefined }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
vi.mock('@/lib/image-utils', async (orig) => ({ ...(await orig<object>()), imageUrlToDataUrlForApi: async () => 'data:image/png;base64,AAAA' }));
const asset = { id: 'bin-pic', mediaKey: 'upload:p1:pic', label: 'Pic', type: 'gen', createdAt: 1 };
vi.mock('@/lib/bin-store', async (orig) => ({ ...(await orig<object>()), readBinAssets: () => [asset] }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: async () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }) }));
let putN = 0;
vi.mock('@/lib/bin-media', async (orig) => ({ ...(await orig<object>()), putMediaToBin: async () => `bin-new-${++putN}` }));
const logged: Array<{ provider: string; model?: string; estimatedCost: number }> = [];
// SOUND-GRID: the API routes answer as respondWithUsage does (result + _usage), without a Supabase write.
vi.mock('@/lib/respondWithUsage', () => ({
    respondWithUsage: (result: Record<string, unknown>, u: { provider: string; model?: string; estimatedCost?: number; channel: string; task: string }) =>
        Response.json({ ...result, _usage: { ...u, model: u.model || u.provider, estimatedCost: u.estimatedCost ?? 0, success: true } }),
}));
vi.mock('@/lib/usageStore', async (orig) => ({ ...(await orig<object>()), recordUsageEvent: (e: { provider: string; model?: string; estimatedCost: number }) => { logged.push(e); } }));

import { getADTool } from '@/lib/assistant-director/ad-tools';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { pictureCell, priceOfSend } from '@/lib/image-tools/picture-cell';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { executeManifest } from '@/lib/studio-bridge/routing';
import { GRID } from '@/lib/studio-bridge/grid';
import { cellPrice } from '@/lib/studio-bridge/cell-price';
import { isGpuCell } from '@/lib/studio-bridge/cell-facts';
import { useProjectStore } from '@/stores/project-store';
import type { Capability, GenerationRequest } from '@/lib/studio-bridge/types';
import type { EditorProviderOption } from '@/components/image-editor-providers';

/** The fake Bridge: answers as the provider it was asked for, and bills what the Bridge itself would bill
 *  (the door's costEstimator on the request as sent — routing.withBilledCost's rule when the maker says nothing). */
const sent: Array<{ preferredProvider?: string; request: GenerationRequest }> = [];
function fakeBridge() {
    sent.length = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        if (u.startsWith('data:') || u.startsWith('blob:')) return new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
        if (!u.includes('/api/studio-bridge')) return new Response('{}', { status: 404 });
        const body = JSON.parse(String(init?.body ?? '{}'));
        sent.push(body);
        const m = getProviderById(body.preferredProvider)!;
        const billed = Number(m.costEstimator(body.request).min);
        return new Response(JSON.stringify({
            provider: body.preferredProvider, outputBase64: 'iVBORw0KGgo=',
            _usage: { channel: 'image', task: body.request.capability, provider: body.preferredProvider, model: body.request.providerOptions?.model ?? body.preferredProvider, estimatedCost: billed, success: true },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
}

/** A sync engine for this job that is NOT the editor's default — proves the named one runs, not the pick. */
function namedEngine(cap: Capability): EditorProviderOption {
    const c = pictureCell(cap, '');
    if ('error' in c) throw new Error(`no engine for ${cap} in the test key bag: ${c.error}`);
    const sync = (c.options ?? []).filter((o) => !o.local && !getProviderById(o.providerId)?.asyncLifecycle);
    const pick = sync.find((o) => o.providerId !== c.engine.providerId || o.modelId !== c.engine.modelId) ?? sync[0];
    if (!pick) throw new Error(`no sync engine for ${cap}`);
    return pick;
}

class LoadedImage { naturalWidth = 1600; naturalHeight = 900; onload?: () => void; onerror?: () => void; set src(_v: string) { setTimeout(() => this.onload?.(), 0); } }

beforeEach(() => {
    logged.length = 0;
    useProjectStore.setState({ project: { id: 'p1', binAssets: [asset], bibleEntities: [], shotRows: [] } as never });
    vi.stubGlobal('Image', LoadedImage);
    URL.createObjectURL = () => 'blob:test-pic'; // jsdom has none; the fake fetch serves blob: reads
    URL.revokeObjectURL = () => {};
    fakeBridge();
});

const CASES: Array<{ tool: string; cap: Capability; args: Record<string, unknown> }> = [
    { tool: 'upscalePicture', cap: 'upscale', args: { binId: 'bin-pic', scale: '2' } },
    { tool: 'editPicture', cap: 'instruct-edit', args: { binId: 'bin-pic', prompt: 'make the sky stormy' } },
    { tool: 'anglePicture', cap: 'character-angle', args: { binId: 'bin-pic', angle: 'left34' } },
    { tool: 'enhanceFace', cap: 'image-edit', args: { binId: 'bin-pic' } },
    { tool: 'recreatePicture', cap: 'character-composite', args: { binId: 'bin-pic', prompt: 'same room at night' } },
];

describe('(a) card engine == engine sent == engine logged, card price == Bridge price for the send', () => {
    it.each(CASES)('$tool', async ({ tool, cap, args }) => {
        const eng = namedEngine(cap);
        const id = `${eng.providerId}|${eng.modelId}`;
        const a = { ...args, engine: id };
        const est = await estimateADJobAsync(getADTool(tool)!, a);
        expect(est.engine, 'the card names the engine').toContain(eng.modelName);
        expect(est.quote?.engine).toBe(est.engine);
        const r = await getADTool(tool)!.run(a);
        expect(r.ok, r.message).toBe(true);
        expect(sent).toHaveLength(1);
        const s = sent[0];
        expect(s.preferredProvider, 'sent provider').toBe(eng.providerId);
        if (eng.modelId !== eng.providerId) expect(s.request.providerOptions?.model, 'sent model').toBe(eng.modelId);
        const bridgePrice = Number(getProviderById(eng.providerId)!.costEstimator(s.request).min);
        expect(est.usd, 'the card has a price').not.toBeNull();
        expect(est.usd!, 'card price == the Bridge price for the request as sent').toBeCloseTo(bridgePrice, 6);
        expect(logged).toHaveLength(1);
        expect(logged[0].provider, 'logged provider').toBe(eng.providerId);
        expect(logged[0].estimatedCost).toBeCloseTo(bridgePrice, 6);
        expect(r.message, 'the reply names the engine that ran').toContain(eng.modelName);
    });

    it('generateImage: the named engine runs at the asked shape and size, priced as sent', async () => {
        const eng = namedEngine('text-to-image');
        const a = { prompt: 'a red door at night', aspectRatio: '16:9', providerId: `${eng.providerId}|${eng.modelId}` };
        const est = await estimateADJobAsync(getADTool('generateImage')!, a);
        expect(est.engine).toContain(eng.modelName);
        const r = await getADTool('generateImage')!.run(a);
        expect(r.ok, r.message).toBe(true);
        expect(sent[0].preferredProvider).toBe(eng.providerId);
        expect(sent[0].request.aspectRatio).toBe('16:9');
        const bridgePrice = Number(getProviderById(eng.providerId)!.costEstimator(sent[0].request).min);
        expect(est.usd).toBeCloseTo(bridgePrice, 6);
        expect(logged.map((l) => l.provider)).toEqual([eng.providerId]);
    });

    it('priceOfSend asks the door WITH the model: Google Pro is priced as Pro, not the door default', () => {
        const pro = { providerId: 'nano-banana', modelId: 'gemini-3-pro-image', modelName: 'Nano Banana Pro', route: 'Direct · Google' } as EditorProviderOption;
        const nb2 = { ...pro, modelId: 'gemini-3.1-flash-image', modelName: 'Nano Banana 2' };
        expect(priceOfSend('instruct-edit', pro).usd).not.toBe(priceOfSend('instruct-edit', nb2).usd);
    });
});

describe('(b) no paid picture send without the grid', () => {
    it('a named engine the keys can\'t run is refused before any fetch, listing what they CAN run', async () => {
        for (const { tool, args } of CASES) {
            sent.length = 0;
            const r = await getADTool(tool)!.run({ ...args, engine: 'nonsense-door|nope' });
            expect(r.ok, tool).toBe(false);
            expect(r.message, tool).toMatch(/Nothing was spent/);
            expect(r.message, tool).toMatch(/tool has /);
            expect(sent, tool).toHaveLength(0);
        }
        const g = await getADTool('generateImage')!.run({ prompt: 'a red door', providerId: 'openrouter-image|not-a-model' }).catch((e: Error) => ({ ok: false, message: e.message }));
        expect(g.ok).toBe(false);
        expect(sent).toHaveLength(0);
    });

    it('AD picture tools choose their engine only through the one decider (pictureCell)', () => {
        const dir = join(__dirname, '..', 'lib', 'assistant-director');
        for (const f of ['ad-picture-tools.ts', 'ad-media.ts', 'ad-media-export-tools.ts', 'ad-shot-picture.ts', 'ad-bible-tools.ts', 'ad-coverage-tools.ts']) {
            const src = readFileSync(join(dir, f), 'utf8');
            expect(src, f).not.toMatch(/\bpictureEngine\(|\bpickedImageEngine\(|resolveEnginePick\(/);
        }
        const bible = readFileSync(join(__dirname, '..', 'app', 'api', 'bible-auto-roll', 'route.ts'), 'utf8');
        expect(bible, 'bible-auto-roll reads the Bridge registry, never the old catalog').not.toMatch(/import \{[^}]*PROVIDER_CATALOG/);
        expect(bible).not.toMatch(/models\.find\([^)]*\)\s*\|\|\s*provider\.models\[0\]/);
    });

    it('the Bridge refuses a picture model that is not on the door (no silent default)', async () => {
        const m = getProviderById('nano-banana')!;
        const req = { type: 'image', capability: 'text-to-image', prompt: 'x', providerOptions: { model: 'gemini-nano-banana-2.1' } } as unknown as GenerationRequest;
        await expect(executeManifest(m, req, { GOOGLE_AI_API_KEY: 'g' } as never)).rejects.toThrow(/has no model "gemini-nano-banana-2\.1"/);
        expect(sent).toHaveLength(0);
        const routing = readFileSync(join(__dirname, '..', 'lib', 'studio-bridge', 'routing.ts'), 'utf8');
        expect(routing.match(/refuseModelNotOnDoor\(manifest, req\);/g)?.length, 'executeManifest + submitAsyncJob').toBe(2);
    });
});

/** Cells with no grid price on 2026-11-11 (docs/ad/money-doors.md). MAY ONLY SHRINK — delete a line when priced. */
const KNOWN_UNPRICED = new Set([
    // Hedra: no per-second rate published on hedra.com (pricing, /develop/models, v3 quickstart — read 2026-11-11).
    // (LivePortrait's old lip-sync row is gone — H-RUN-93: it is not lip-sync; perf transfer only, below.)
    'lipsync-router:hedra|character-3',
    // VIDEO-GRID + SOUND-GRID 2026-11-11: H3 Max Recast, Stable Audio, Sync, H3 Max lip-sync priced from the maker pages.
    // (The router-only Topaz Replicate row left 2026-12-08 — one door; the old upscaler is gone.)
    // VIDEO-GRID perf cells (2026-11-11): the makers publish no money price — LivePortrait (fal: "$0 per compute
    // seconds", billed by GPU time) and Akool Character Swap V5 (plan credits, "account/team pricing"). The card says
    // "price not published by <maker>" (ModelSpec.priceNote) and the AD gate always asks (mustClick).
    'fal-live-portrait|fal-ai/live-portrait', 'akool|akool-premium-multi-person',
    // model-names-docs (2026-11-24) — ADDED, needs the owner's OK: GPT-4o mini TTS replaced the deprecated TTS-1 / TTS-1 HD.
    // OpenAI bills it by TOKENS ($0.60 / 1M text in + $12 / 1M audio out, developers.openai.com/api/docs/pricing) and
    // publishes no per-character / per-minute rate → no grid $ (never a guess); the card says so, the AD gate asks.
    'openai-tts|gpt-4o-mini-tts',
]);

describe('(c) every chargeable grid cell has a price', () => {
    const unpriced: string[] = [];
    for (const r of GRID) for (const c of r.cells) {
        if (!c.wired || isGpuCell(c)) continue;
        if (c.jobs.some((j) => cellPrice(c, j).price == null)) unpriced.push(c.menuId ?? `${c.door.manifestId}|${c.doorModelId}`);
    }
    it('no NEW cell without a price', () => {
        expect(unpriced.filter((id) => !KNOWN_UNPRICED.has(id))).toEqual([]);
    });
    it('the known-unpriced list only shrinks (a priced cell must leave it)', () => {
        expect([...KNOWN_UNPRICED].filter((id) => !unpriced.includes(id))).toEqual([]);
    });
    it('Higgsfield Soul 2.0 is priced now (was $0 → Usage $0)', () => {
        expect(unpriced).not.toContain('higgsfield|higgsfield-ai/soul/v2/standard');
    });
});


/* ═══════════════════════════════════════════════════════════════
   SOUND-GRID (owner 2026-11-11: "Video and sound go through the grid"). For every sound / lip-sync door:
   card cell == sent cell == ledger cell, and the priced send == the send the server ran. The real AD tools,
   the real request builders (soundShotRequest / lipSync / adGenerateVoice) and the real API route handlers run;
   only the makers' network is faked.
   ═══════════════════════════════════════════════════════════════ */
import { soundShotRequest } from '@/components/vpb/ltx/use-segment-runner';
import { adSoundCell } from '@/lib/assistant-director/ad-sound-cell';
import { soundCell, assertRanSoundCell, SOUND_WIRES, SOUND_GRID_JOB, type SoundCell } from '@/lib/studio-bridge/sound-cell';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { registerMuybridgeReader, registerSegmentAdder, registerSegmentMaker, registerTrackAdder, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import type { Segment } from '@/lib/segments';
import { NextRequest } from 'next/server';
import { POST as voicePOST } from '@/app/api/route-voice/route';
import { POST as musicPOST } from '@/app/api/route-music/route';
import { POST as sfxPOST } from '@/app/api/route-sfx/route';
import { POST as lipsyncPOST } from '@/app/api/route-lipsync/route';

const ROUTES: Record<string, (r: NextRequest) => Promise<Response>> = {
    '/api/route-voice': voicePOST, '/api/route-music': musicPOST, '/api/route-sfx': sfxPOST, '/api/route-lipsync': lipsyncPOST,
} as never;
/** What each client sender POSTed to a sound route, what the route answered, and what reached a maker. */
const soundSent: Array<{ route: string; body: Record<string, unknown>; answer: Record<string, unknown> }> = [];
const makerCalls: Array<{ url: string; body: string }> = [];

function fakeSoundServer() {
    soundSent.length = 0;
    makerCalls.length = 0;
    const blob = (type: string) => new Response(new Blob([new Uint8Array([1, 2, 3])], { type }));
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        if (u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('https://cdn/') || u.startsWith('/api/proxy-media')) return blob(u.includes('.mp4') ? 'video/mp4' : 'audio/mpeg');
        if (ROUTES[u]) {
            const body = JSON.parse(String(init?.body ?? '{}'));
            const res = await ROUTES[u](new NextRequest(`http://test${u}`, { method: 'POST', body: JSON.stringify(body) }));
            const answer = await res.clone().json();
            soundSent.push({ route: u, body, answer });
            return res;
        }
        makerCalls.push({ url: u, body: typeof init?.body === 'string' ? init.body : '' });
        if (u.includes('/v1/voices/add')) return Response.json({ voice_id: 'cloned-voice' });
        if (u.includes('api.elevenlabs.io') || u.includes('api.openai.com/v1/audio/speech')) return blob('audio/mpeg');
        if (u.startsWith('https://queue.fal.run/')) return Response.json({ request_id: 'r1', status_url: 'https://q/status', response_url: 'https://q/result' });
        // H-RUN-93: browser-only media is hosted on fal's CDN (the user's fal key) before a fal lip-sync job is sent.
        if (u === 'https://api.fal.ai/v1/serverless/files/upload') return Response.json({ url: `https://cdn/hosted-${makerCalls.length}` });
        // H-RUN-96: a sound / clip goes up fal's own client path (initiate → PUT).
        if (u.startsWith('https://rest.alpha.fal.ai/storage/upload/initiate')) return Response.json({ upload_url: 'https://up/put', file_url: `https://cdn/hosted-${makerCalls.length}` });
        if (u === 'https://up/put') return new Response('', { status: 200 });
        if (u === 'https://q/status') return Response.json({ status: 'COMPLETED' });
        if (u === 'https://q/result') return Response.json({ audio: { url: 'https://cdn/a.mp3' }, video: { url: 'https://cdn/v.mp4' } });
        return new Response('{}', { status: 404 });
    }));
}

/** The Muybridge card's own Make it for a sound shot: the runner's request builder → the route → the ledger. */
async function cardMakeIt(id: string) {
    const seg = useSegments.getState().segments.find((x) => x.id === id)!;
    const { cell, route, body } = await soundShotRequest(seg, seg.prompt);
    const res = await fetch(route, { method: 'POST', body: JSON.stringify({ ...body, providerKeys: KEYS }) });
    const data = await res.json();
    recordUsageFromResponse(data);
    if (!res.ok) throw new Error(data.error);
    assertRanSoundCell(cell, data);
    return { ok: true as const, segmentId: id, clipId: 'c', take: 1, engine: cell.words, seconds: 1, newTake: false };
}

const emptySnap: TimelineSnapshot = {
    shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [], clips: [], segments: [], pictures: [],
    drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0,
};

/** card cell == sent cell == ledger cell; card price == ledger cost; priced send == the send the server ran. */
function expectOneDoor(card: SoundCell, estUsd: number | null, estCell: string | undefined) {
    expect(estCell, 'the pay card prices the decided cell').toBe(card.cellId);
    expect(estUsd, 'the pay card price').toBeCloseTo(card.usd, 9);
    expect(soundSent, 'one send').toHaveLength(1);
    const { body, answer } = soundSent[0];
    expect(body.cellId, 'sent cell').toBe(card.cellId);
    expect(answer.cellId, 'ran cell').toBe(card.cellId);
    expect(answer.send, 'priced send == the send the server ran').toEqual(card.send);
    expect(logged, 'exactly one ledger row').toHaveLength(1);
    expect(logged[0].provider, 'ledger provider').toBe(card.provider);
    expect(logged[0].model, 'ledger model').toBe(card.model);
    expect(logged[0].estimatedCost, 'ledger cost').toBeCloseTo(card.usd, 9);
}

describe('(d) sound + lip-sync: card cell == sent cell == ledger cell, priced send == sent send', () => {
    let n = 0;
    beforeEach(() => {
        fakeSoundServer();
        useSegments.setState({ segments: [] } as never);
        registerMuybridgeReader(() => ({ ...emptySnap, segments: [] }));
        registerTrackAdder((kind) => ({ ok: true, trackId: `t-${kind}`, trackName: 'A1', kind }));
        registerSegmentAdder((a) => {
            const seg = { id: `seg-${++n}`, trackId: a.trackId ?? '', start: a.start, duration: a.duration ?? 5, job: a.job, prompt: a.prompt } as Segment;
            useSegments.getState().add(seg);
            return { ok: true, segment: seg };
        });
        registerSegmentMaker(cardMakeIt);
        // The browser measures the voice's real length (lip-sync bills per second of it).
        vi.stubGlobal('AudioContext', class { decodeAudioData = async () => ({ duration: 6.3 }); close = async () => {}; });
    });

    const AD_SOUND: Array<{ tool: string; args: Record<string, unknown> }> = [
        { tool: 'generateVoice', args: { text: 'Maya, wait for me.', engine: 'Eleven v3 · ElevenLabs' } }, // was TTS-1 · OpenAI (deprecated; its replacement has no $)
        { tool: 'generateVoice', args: { text: 'Best available, please.' } },
        { tool: 'generateMusic', args: { prompt: 'a tense score', durationSec: 12, engine: 'Stable Audio 2.5 · fal' } },
        { tool: 'generateSfx', args: { prompt: 'thunder', durationSec: 30, engine: 'ElevenLabs Sound Effects · ElevenLabs' } }, // clamped to 22 s
    ];
    it.each(AD_SOUND)('AD $tool $args.engine', async ({ tool, args }) => {
        const card = (await adSoundCell(tool, args))!.answer as SoundCell;
        expect('error' in card, JSON.stringify(card)).toBe(false);
        const est = await estimateADJobAsync(getADTool(tool)!, args);
        expect(est.quote?.engine, 'the card names engine · provider').toBe(card.words);
        const r = await getADTool(tool)!.run(args);
        expect(r.ok, r.message).toBe(true);
        expectOneDoor(card, est.usd, est.cellId);
    }, 20000);

    it('AD makeSegment on an existing sound shot (its own pick, its own length)', async () => {
        useSegments.getState().add({ id: 'seg-x', trackId: 'A1', start: 0, duration: 30, job: 'text-to-sfx', prompt: 'rain on a tin roof', modelPick: 'elevenlabs|eleven_text_to_sound_v2' } as Segment);
        const args = { segmentId: 'seg-x' };
        const card = (await adSoundCell('makeSegment', args))!.answer as SoundCell;
        const est = await estimateADJobAsync(getADTool('makeSegment')!, args);
        await cardMakeIt('seg-x');
        // RETIRED-MODELS-SWAP (2026-11-24): the saved v2 pick runs SFX v3 (0.5–30 s; v2 stopped at 22) and says so first.
        expect(card.cellId).toBe('elevenlabs|eleven_text_to_sound_v3');
        expect(card.notes[0]).toMatch(/^ElevenLabs Sound Effects v2 was deprecated by ElevenLabs .*; now using SFX v3$/);
        expect(card.send.seconds).toBe(30);
        expectOneDoor(card, est.usd, est.cellId);
    });

    it('AD voice clone (Bin path) — one client ledger row, the card\'s cell', async () => {
        const args = { text: 'Say it in my voice.', referenceAudio: 'data:audio/mp3;base64,AAAA' };
        const card = (await adSoundCell('generateVoice', args))!.answer as SoundCell;
        expect(card.provider).toBe('elevenlabs');
        const est = await estimateADJobAsync(getADTool('generateVoice')!, args);
        const r = await getADTool('generateVoice')!.run(args);
        expect(r.ok, r.message).toBe(true);
        expectOneDoor(card, est.usd, est.cellId);
        expect(makerCalls.some((c) => c.url.includes('/v1/voices/add'))).toBe(true);
    });

    it('AD lipsync (= the shot panel\'s lipSync): the voice\'s REAL length, priced and sent; through the Bridge', async () => {
        const args = { audioRef: 'data:audio/mp3;base64,AAAA', imageRef: 'data:image/png;base64,AAAA', engine: 'MiniMax H3 Max Lip Sync', resolution: '1080p' };
        const card = (await adSoundCell('lipsync', args))!.answer as SoundCell;
        expect(card.send).toMatchObject({ seconds: 6.3, resolution: '1080p', onto: 'image' });
        expect(card.usd).toBeCloseTo(6.3 * 0.16, 9);
        const est = await estimateADJobAsync(getADTool('lipsync')!, args);
        expect(est.quote?.seconds).toBe(6.3);
        expect(est.quote?.sizeText).toBe('1080p (shape follows the picture)'); // no browser here to measure the picture
        const r = await getADTool('lipsync')!.run(args);
        expect(r.ok, r.message).toBe(true);
        expectOneDoor(card, est.usd, est.cellId);
        const submit = makerCalls.find((c) => c.url === 'https://queue.fal.run/minimax/h3-max/lip-sync/image-to-video');
        expect(JSON.parse(submit!.body)).toMatchObject({ resolution: '1080P' });
        // H-RUN-93: the maker gets public links (hosted on fal first), never the browser's data:/blob: media.
        const sent = JSON.parse(submit!.body) as Record<string, string>;
        expect(sent.image_url).toMatch(/^https:\/\/cdn\/hosted-/);
        expect(sent.audio_url).toMatch(/^https:\/\/cdn\/hosted-/);
    }, 20000);

    it('a named engine the keys can\'t run is refused before any send, listing what CAN run', async () => {
        for (const [tool, args] of [['generateVoice', { text: 'hi', engine: 'nonsense engine' }], ['generateMusic', { prompt: 'x', engine: 'Hedra Character 3' }],
            ['lipsync', { audioRef: 'data:audio/mp3;base64,AAAA', imageRef: 'data:image/png;base64,AAAA', engine: 'Hedra Character 3' }]] as const) {
            soundSent.length = 0;
            const r = await getADTool(tool)!.run(args as never);
            expect(r.ok, tool).toBe(false);
            expect(r.message, tool).toMatch(/Nothing was spent/);
            expect(soundSent, tool).toHaveLength(0);
        }
    });
});

describe('(e) no sound sender reachable without the decider', () => {
    const read = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8');
    it('the sound routes call only the routers; the routers run only the decided cell (no try-next, no maker call in lip-sync)', () => {
        for (const r of ['route-voice', 'route-music', 'route-sfx', 'route-lipsync']) {
            const src = read('app', 'api', r, 'route.ts');
            expect(src, r).toMatch(/cellId: typeof body\.cellId === 'string'/);
            expect(src, r).toMatch(/provider: result\.providerId \?\? result\.provider/);
        }
        const audio = read('lib', 'ai', 'audio-router.ts');
        for (const fn of ['routeVoice', 'routeSfx', 'routeMusic']) {
            const body = audio.slice(audio.indexOf(`export async function ${fn}(`), audio.indexOf('\n}\n', audio.indexOf(`export async function ${fn}(`)));
            expect(body, fn).toMatch(/runSoundCell\(/);
            expect(body, fn).not.toMatch(/for \(const|\.execute\(/);
        }
        // The old provider tables' executors are reached ONLY from runSoundCell (your-GPU cells).
        const run = audio.slice(audio.indexOf('export async function runSoundCell('));
        expect((audio.match(/\.execute\(/g) ?? []).length).toBe((run.match(/\.execute\(/g) ?? []).length);
        expect(run).toMatch(/soundCell\(job, want, amount, truthFromKeyBag\(keyBag\)\)/);
        expect(run).toMatch(/preferredProvider: send\.manifestId/);
        const lip = read('lib', 'ai', 'lipsync-router.ts');
        expect(lip).not.toMatch(/\bfetch\(/);
        expect(lip).toMatch(/soundCell\('lipsync'/);
    });
    it('every browser sound sender asks the decider before it sends', () => {
        expect(read('components', 'vpb', 'ltx', 'use-segment-runner.ts')).toMatch(/const \{ cell, route, body \} = await soundShotRequest\(seg, text, pin\)/);
        expect(read('lib', 'performance-actions.ts')).toMatch(/soundCell\('lipsync'/);
        expect(read('lib', 'assistant-director', 'ad-media.ts')).toMatch(/soundCell\('voice', opts\.cellId/);
        for (const t of ['generateVoice', 'generateMusic', 'generateSfx', 'lipsync']) {
            const src = read('lib', 'assistant-director', 'ad-tools.ts');
            const at = src.indexOf(`key: '${t}'`);
            expect(src.slice(at, src.indexOf('\n};', at)), t).toMatch(/adSoundCell\('/);
        }
    });
});

describe('(f) every sound / lip-sync cell has ONE price or is pinned unpriced', () => {
    it('every wired sound cell the decider can send is priced (or your GPU)', () => {
        for (const w of SOUND_WIRES) {
            const c = GRID.flatMap((r) => r.cells).find((x) => x.menuId === w.cellId);
            expect(c, w.cellId).toBeTruthy();
            if (w.local) continue;
            // GRID-GAPS: a maker that publishes no price stays pinned unpriced (runs only named + clicked).
            if (w.unpublishedBy || w.priceNote) { expect(KNOWN_UNPRICED.has(w.cellId), w.cellId).toBe(true); continue; }
            expect(cellPrice(c!, SOUND_GRID_JOB[w.job]).price, w.cellId).not.toBeNull();
        }
    });
    it('the grid price is the decider\'s price (one price path)', () => {
        const ctx = { ...browserTruthContext(), keyBag: new Set(['falKey', 'elevenlabsKey', 'openaiKey']) };
        const v = soundCell('voice', 'elevenlabs|eleven_v3', { characters: 1000 }, ctx) as SoundCell;
        const cell = GRID.flatMap((r) => r.cells).find((x) => x.menuId === 'elevenlabs|eleven_v3')!;
        expect(cellPrice(cell, 'text-to-speech').price).toBeCloseTo(v.usd, 9);
        const l = soundCell('lipsync', 'lipsync-router:sync-labs|fal-ai/sync-lipsync/v2', { seconds: 8, onto: 'video' }, ctx) as SoundCell;
        const lc = GRID.flatMap((r) => r.cells).find((x) => x.menuId === 'lipsync-router:sync-labs|fal-ai/sync-lipsync/v2')!;
        expect(cellPrice(lc, 'lipsync').price! * 8).toBeCloseTo(l.usd, 9);
    });
    it('Hedra is never $0: no published price → named only, the card says so, best available never picks it', () => {
        const ctx = { ...browserTruthContext(), keyBag: new Set(['hedraKey']) };
        const h = soundCell('lipsync', 'Hedra Character 3', { seconds: 8, onto: 'image' }, ctx) as SoundCell;
        expect(h.cellId).toBe('lipsync-router:hedra|character-3');
        expect(h.usd).toBeNull();
        expect(h.priceNote).toBe('price not published by Hedra');
        // NO-PRICES lock (2026-11-11): the card line carries no price words; the gate's mustClick still says why it asks.
        expect(h.quote).not.toMatch(/price/);
        expect(h.quote).not.toMatch(/\$0/);
        expect('error' in soundCell('lipsync', undefined, { seconds: 8, onto: 'image' }, ctx)).toBe(true);
        expect(KNOWN_UNPRICED.has('lipsync-router:hedra|character-3')).toBe(true);
    });
});

/* ═══════════════════════════════════════════════════════════════
   GRID-GAPS (owner 2026-11-11: supported = ON; an engine with no path gets one through the grid).
   ═══════════════════════════════════════════════════════════════ */
import { costlyGate, SOUND_CELL_TOOLS } from '@/lib/assistant-director/ad-executor';
import { AUDIO_PRICING } from '@/lib/studio-bridge/audio-pricing';

describe('GRID-GAPS (3) the sound makers that stopped are grid cells again, priced from the maker', () => {
    const ctx = (...keys: string[]) => ({ ...browserTruthContext(), keyBag: new Set(keys) });
    it('Stability and MiniMax run on their own key at the maker\'s published price; OpenAI\'s voice says it has none', () => {
        const music = soundCell('music', undefined, { seconds: 30 }, ctx('stabilityKey')) as SoundCell;
        expect(music.cellId).toBe('stability-audio|stable-audio-2.5');
        expect(music.usd).toBe(0.08);                       // docs.stability.ai/pricing: 8 credits × $0.01
        const sfx = soundCell('sfx', 'Stable Audio 2.5', { seconds: 6 }, ctx('stabilityKey')) as SoundCell;
        expect(sfx.send.capability).toBe('sound-effects');
        const mm = soundCell('voice', undefined, { characters: 1000 }, ctx('minimaxKey')) as SoundCell;
        expect(mm.cellId).toBe('minimax-tts|speech-2.8-hd');
        expect(mm.usd).toBeCloseTo(0.1, 9);                 // $100 / M characters
        expect((soundCell('voice', 'MiniMax Speech 2.8 Turbo', { characters: 1000 }, ctx('minimaxKey')) as SoundCell).usd).toBeCloseTo(0.06, 9);
        // model-names-docs: a saved TTS-1 HD pick runs GPT-4o mini TTS — token-billed, no $; the card says the swap first.
        const oa = soundCell('voice', 'openai-tts|tts-1-hd', { characters: 1000 }, ctx('openaiKey')) as SoundCell;
        expect(oa.cellId).toBe('openai-tts|gpt-4o-mini-tts');
        expect(oa.usd).toBeNull();
        expect(oa.priceNote).toBe('OpenAI bills it by tokens and publishes no per-character price');
        expect(oa.notes[0]).toBe('TTS-1 HD was deprecated by OpenAI on Oct 1, 2026 (shuts down Jan 6, 2027); now using GPT-4o mini TTS');
        expect(oa.quote).toContain('now using GPT-4o mini TTS');
        for (const id of ['stability-audio-25-direct', 'minimax-speech-28-hd', 'minimax-speech-28-turbo', 'openai-tts-1-hd']) {
            expect(AUDIO_PRICING[id].pricingUrl, id).toMatch(/^https:\/\/(docs\.stability\.ai|platform\.minimax\.io|developers\.openai\.com)\//);
            expect(AUDIO_PRICING[id].verifiedDate, id).toBe('2026-11-11');
        }
    });
    it('old saved picks find their cell (never a silent default)', () => {
        expect((soundCell('music', 'stability-music', { seconds: 30 }, ctx('stabilityKey')) as SoundCell).cellId).toBe('stability-audio|stable-audio-2.5');
        expect((soundCell('voice', 'minimax-tts', { characters: 10 }, ctx('minimaxKey')) as SoundCell).cellId).toBe('minimax-tts|speech-2.8-hd');
    });
    it('Suno is listed and says why it can\'t run (no published Suno API) — never silently gone', () => {
        const s = soundCell('music', 'suno-wrapper', { seconds: 30 }, ctx('sunoKey'));
        expect('error' in s && s.error).toMatch(/Suno.*no connection/i);
    });
    it('the Stability door sends multipart to the documented endpoint; MiniMax decodes HEX audio', () => {
        const st = getProviderById('stability-audio')!;
        expect(st.bodyEncoding).toBe('multipart');
        const t = st.requestTransformer({ type: 'audio', capability: 'music-generation', prompt: 'calm piano', duration: 400 } as never);
        expect(t.url).toBe('https://api.stability.ai/v2beta/audio/stable-audio-2/text-to-audio');
        expect(t.body).toMatchObject({ model: 'stable-audio-2.5', duration: 190, output_format: 'mp3' });
        const mm = getProviderById('minimax-tts')!;
        const out = mm.responseTransformer({ base_resp: { status_code: 0 }, data: { audio: '494433' } }, { type: 'audio', capability: 'text-to-speech', prompt: 'hi', text: 'hi', providerOptions: { model: 'speech-2.8-hd' } } as never);
        expect(out.outputUrl).toBe(`data:audio/mpeg;base64,${Buffer.from('ID3').toString('base64')}`);
    });
});

describe('GRID-GAPS (4) lip-sync on a picture: auto may pick any PRICED engine the keys reach, proven first', () => {
    it('a fal key only: best available is MiniMax H3 Max lip-sync (priced, not yet proven) — named on the card', () => {
        const c = soundCell('lipsync', undefined, { seconds: 8, onto: 'image', resolution: '720p' }, { ...browserTruthContext(), keyBag: new Set(['falKey']) }) as SoundCell;
        expect(c.cellId).toBe('lipsync-router:minimax-h3-max-lipsync|minimax/h3-max/lip-sync/image-to-video');
        expect(c.usd).toBeCloseTo(0.64, 9);
        expect(c.quote).toMatch(/MiniMax H3 Max/);
    });
    it('the shot panel lip-sync button has an engine menu and names the cell before the run', () => {
        const read = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8');
        expect(read('components', 'vpb', 'MuybridgeCard.tsx')).toMatch(/soundOptions\('lipsync'/);
        const panel = read('components', 'vpb', 'MuybridgePanel.tsx');
        const at = panel.indexOf('const handleGenerateTalkingHead');
        const body = panel.slice(at, panel.indexOf('}, [', at));
        expect(body).toMatch(/decideLipSync\(/);
        expect(body.indexOf('askConfirm(')).toBeGreaterThan(-1);
        expect(body.indexOf('askConfirm(')).toBeLessThan(body.indexOf('await lipSync('));
        expect(body).toMatch(/engine: cell\.cellId/);
    });
});

describe('GRID-GAPS (5) the sound pay card\'s cell is the cell the yes runs; no published price = always a click', () => {
    it('sound tools are pinned through the approval (executor sets engine = the priced cell)', () => {
        expect([...SOUND_CELL_TOOLS].sort()).toEqual(['generateMusic', 'generateSfx', 'generateVoice', 'lipsync']);
        const exec = readFileSync(join(__dirname, '..', 'lib', 'assistant-director', 'ad-executor.ts'), 'utf8');
        expect(exec).toMatch(/SOUND_CELL_TOOLS\.has\(tool\.key\) && verdict\.cellId\) args = \{ \.\.\.args, engine: verdict\.cellId \}/);
    });
    it('a pinned cell id is decided as exactly that cell (the AD words never re-decide)', () => {
        const ctx = { ...browserTruthContext(), keyBag: new Set(['falKey', 'elevenlabsKey']) };
        const c = soundCell('voice', 'elevenlabs|eleven_v4_turbo', { characters: 50 }, ctx) as SoundCell;
        expect(c.cellId).toBe('elevenlabs|eleven_v4_turbo');
        const runner = readFileSync(join(__dirname, '..', 'components', 'vpb', 'ltx', 'use-segment-runner.ts'), 'utf8');
        expect(runner).toMatch(/soundCell\(job, pin \|\| seg\.modelPick/);
        expect(runner).toMatch(/if \(isSoundJob\(seg\.job\)\) return runSound\(seg\.id, wired, pin\)/);
    });
    it('"price not published" asks even with approval Off or a budget that would cover it', () => {
        const v = { kind: 'fits', withinLine: 'within', estimateUsd: null, mustClick: 'price not published by Hedra' } as never;
        for (const mode of ['off', 'smart', 'manual'] as const) {
            const g = costlyGate(v, mode, true, () => 'Lip-sync this?');
            expect('ask' in g && g.ask, mode).toMatch(/Price not published by Hedra — it runs only if you click yes/);
        }
    });
});

describe('GRID-GAPS (3) end to end: the server runs exactly the new cells through route()', () => {
    afterEach(() => { vi.unstubAllGlobals(); });
    it('Stability music: multipart to the documented URL with the Stability key; MiniMax voice: JSON, hex audio decoded', async () => {
        const { routeMusic, routeVoice } = await import('@/lib/ai/audio-router');
        const calls: Array<{ url: string; init?: RequestInit }> = [];
        vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
            if (!/^https:\/\//.test(String(u))) return Response.json({});   // app-internal reads (ComfyUI workflow list)
            calls.push({ url: String(u), init });
            return String(u).includes('stability')
                ? Response.json({ audio: 'SUQz', finish_reason: 'SUCCESS' })
                : Response.json({ base_resp: { status_code: 0 }, data: { audio: '494433' } });
        }));
        const m = await routeMusic({ capability: 'text-to-music', prompt: 'slow strings', durationSec: 20 }, { STABILITY_API_KEY: 'stab-key-0123456789abcdef' });
        expect(m.cellId).toBe('stability-audio|stable-audio-2.5');
        expect(m.cost).toBe(0.08);
        expect(calls[0].url).toBe('https://api.stability.ai/v2beta/audio/stable-audio-2/text-to-audio');
        expect(calls[0].init?.body).toBeInstanceOf(FormData);
        expect((calls[0].init?.body as FormData).get('model')).toBe('stable-audio-2.5');
        expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer stab-key-0123456789abcdef');
        const v = await routeVoice({ capability: 'text-to-speech', text: 'Hello there.' }, { MINIMAX_API_KEY: 'mm-key-0123456789abcdef' });
        expect(v.cellId).toBe('minimax-tts|speech-2.8-hd');
        expect(calls[1].url).toBe('https://api.minimax.io/v1/t2a_v2');
        expect(JSON.parse(String(calls[1].init?.body))).toMatchObject({ model: 'speech-2.8-hd', text: 'Hello there.', output_format: 'hex' });
        expect(v.audioUrl).toBe(`data:audio/mpeg;base64,${Buffer.from('ID3').toString('base64')}`);
    });
});
