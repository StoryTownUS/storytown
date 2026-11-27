// @vitest-environment jsdom
/* LOCK — THE WHOLE PATH (GUARD Q2, owner OK 2026-11-18). Today's bugs passed every piece-test (FIX O1 broke the AD's
   Ingredients make while each piece was green). This drives the AD tool loop the way a real run does, on a tiny MADE-UP
   script (2 scenes, 1 character, 1 place — never a real screenplay), FREE: a scripted brain, a fake fal (no network,
   no key, no spend), the director's clicks done in code:
     import (importScreenplay → the ONE import door) → scenes + shots made → the Bible cards' pictures (makeBiblePicture,
     fake picture) → shot 1's storyboard picture (makeShotPicture, the test answers as the storyboard: a fake image) →
     sendShotsToTimeline → the director answers "First frame" for shot 1, "Ingredients" for shot 2 (setStartFrom) →
     makeSegment on each with a both-tools engine (Kling 4.0) and an Ingredients-only engine (MiniMax H3 Max Reference)
   and checks, at each pay card (then "Not now" — nothing is made): no refusal; the card's words per tool; the EXACT
   request the run would send (endpoint + picture fields: First frame = only image_url from the storyboard picture;
   Ingredients = only the Bible pictures; never both); the job word "Image to Video" / "Reference to Video"; the wait
   words = `pastRunsWait` over `waitRuns`; no price on the card. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeAll } from 'vitest';

vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = {
        getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null), setItem: (k: string, v: string) => { mem.set(k, String(v)); },
        removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: (i: number) => Array.from(mem.keys())[i] ?? null,
        get length() { return mem.size; },
    };
});
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [],
        deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/storyboard' }));
// FAKE FAL — the Studio Bridge's route(): the script read gets the recorded answer below; a text call (the Prompt
// Composer) gets a fixed paragraph. Nothing leaves the machine.
const bridge = vi.hoisted(() => ({ calls: 0 }));
vi.mock('@/lib/studio-bridge', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge')>()),
    route: async (req: any, _keyBag: any, opts: any) => {
        bridge.calls++;
        if (req.maxTokens === 32_000) {
            const { shelfRoute } = await import('./script-coherence/shelf');
            shelfRoute.calls++;
            return { provider: 'fal-llm', cost: 0, metadata: { text: shelfRoute.answer, model: 'recorded-fixture', inputTokens: 1, outputTokens: 1 } };
        }
        return { provider: opts?.preferredProvider ?? 'fal-llm', cost: 0, metadata: { text: 'A wide shot of the keeper on the lighthouse stairs, lantern raised.', model: req.model, inputTokens: 1, outputTokens: 1 } };
    },
}));
vi.mock('@/lib/usage-recorder', async (orig) => ({ ...(await orig<typeof import('@/lib/usage-recorder')>()), recordTextUsage: () => Promise.resolve() }));
vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }), canRun: () => true }));
vi.mock('@/lib/capability-keys', async (orig) => ({ ...(await orig<object>()), userKeySet: () => new Set(['fal']) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-18' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/assistant-director/ad-job-quote', async (orig) => ({ ...(await orig<object>()), quoteVideoJob: async () => ({ usd: 0.42, sizeText: null }) }));
// FIX S1 (KC14-3): the AD record's events, kept so the tool-step args can be read back
const recorded = vi.hoisted(() => [] as Array<{ kind: string; payload: any }>);
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: (kind: string, payload: unknown) => { recorded.push({ kind, payload }); return 'r1'; } }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));
// The media vault, in memory (jsdom's Blob can't go through IndexedDB here); keys are the app's real MediaKeys.
const vault = vi.hoisted(() => new Map<string, Blob>());
vi.mock('@/lib/media-store', async (orig) => ({
    ...(await orig<object>()),
    putMedia: async (k: string, b: Blob) => { vault.set(k, b); },
    getMedia: async (k: string) => vault.get(k) ?? null,
    getContentHash: async (k: string) => (vault.has(k) ? `hash:${vault.get(k)!.size}` : null),
    fingerprintOf: async (k: string) => (vault.has(k) ? `hash:${vault.get(k)!.size}` : null),
}));
vi.mock('@/lib/media-dedupe', async (orig) => ({ ...(await orig<object>()), sha256Hex: async (b: Blob) => `sha:${b.size}` }));
// The read-back's decoder (jsdom can't decode a picture): the fake picture opens, at a 21:9 size.
vi.mock('@/lib/assistant-director/ad-media-probe', async (orig) => ({ ...(await orig<object>()), probeMediaKey: async (k: string) => (vault.has(k) ? { opens: true, width: 1584, height: 672 } : null) }));
const toasts = vi.hoisted(() => [] as string[]);
vi.mock('@/hooks/use-app-toast', async (orig) => { const o = await orig<any>(); return { ...o, appToast: { ...o.appToast, error: (...a: unknown[]) => { toasts.push(a.map(String).join(' · ')); return o.appToast.error(...a); } } }; });
// The director's own past runs (the Usage log): MiniMax H3 Max Reference finished twice, ~70 s each.
const ledger = vi.hoisted(() => ({ runs: [] as any[] }));
vi.mock('@/lib/usageStore', async (orig) => ({ ...(await orig<object>()), getUsageEvents: () => ledger.runs }));

import { NextRequest } from 'next/server';
import { holdDroppedFile } from '@/lib/assistant-director/ad-script-tools';
import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { executeADTool, type ADExecuteOutcome } from '@/lib/assistant-director/ad-executor';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { mergeScriptIntoBible } from '@/hooks/use-entity-extraction';
import { techReadInFlight } from '@/lib/technical-script/run';
import { shelfRoute } from './script-coherence/shelf';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useSegments } from '@/stores/segment-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { putMediaToBin } from '@/lib/bin-media';
import { useErrorLogStore } from '@/stores/error-log-store';
import { segmentVideoPlan } from '@/components/vpb/ltx/shot-video-plan-now';
import { videoRequestOfPlan, shotJobLabel, START_FROM_JOB, type ShotVideoPlan } from '@/lib/shot-video-plan';
import { videoReferencePlan } from '@/lib/studio-bridge/reference-images';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { saveProviderConfig, getProviderConfig } from '@/lib/providerStore';
import { initUserScope } from '@/lib/user-storage';
import { pastRunsWait } from '@/lib/assistant-director/ad-background-job';
import { askLeadIn } from '@/lib/assistant-director/ad-honesty';
import { shotUsableNow } from '@/lib/assistant-director/ad-honesty-grounded';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import type { GenerationRequest } from '@/lib/studio-bridge/types';
import { registerClipKeyReader, registerMuybridgeReader, registerSegmentAdder, registerCanvasPictureWirer, registerCanvasPictureReader, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import type { Segment } from '@/lib/segments';

/* ── the made-up script + its recorded script read ── */
const SCRIPT = 'INT. LIGHTHOUSE - NIGHT\n\nThe KEEPER climbs the stairs with a lantern.\n\nEXT. LIGHTHOUSE - NIGHT\n\nThe KEEPER waves the lantern at the sea.\n';
const READ = JSON.stringify({
    entities: [{ kind: 'character', name: 'KEEPER' }, { kind: 'location', name: 'LIGHTHOUSE' }],
    scenes: [
        { sceneHeadingLineId: 'L1', lines: [{ kind: 'action', text: 'The KEEPER climbs the stairs with a lantern.', sourceLineIds: ['L2'], presence: { KEEPER: 'present' } }] },
        { sceneHeadingLineId: 'L3', lines: [{ kind: 'action', text: 'The KEEPER waves the lantern at the sea.', sourceLineIds: ['L4'], presence: { KEEPER: 'present' } }] },
    ],
});
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pngBlob = () => new Blob([Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0))], { type: 'image/png' });

/* ── fetch: the app's own /api routes are answered here (the Prompt Composer → its REAL route on the fake fal; a Bible
   picture → a fake picture); a data: picture is read as itself; anything else is a test failure (no network). ── */
const fetched: string[] = [];
(globalThis as any).fetch = async (url: string, init?: RequestInit) => {
    const u = String(url);
    fetched.push(u.slice(0, 60));
    if (u.startsWith('data:')) return { ok: true, status: 200, blob: async () => pngBlob() } as unknown as Response; // this window's own Blob (the vault stores it)
    const body = JSON.parse(String(init?.body ?? '{}'));
    if (u === '/api/enhance-shot-prompt') {
        const { POST } = await import('@/app/api/enhance-shot-prompt/route');
        return POST(new NextRequest(`http://localhost${u}`, { method: 'POST', body: JSON.stringify({ ...body, llmKeys: { falKey: 'fal-test-stand-in' } }), headers: { 'content-type': 'application/json' } }));
    }
    if (u === '/api/bible-auto-roll') {
        const one = (xs: Array<{ id: string }>) => xs.map((x) => ({ id: x.id, imageUrl: PNG }));
        return new Response(JSON.stringify({ characters: one(body.characters ?? []), locations: one(body.locations ?? []), objects: one(body.objects ?? []) }), { status: 200 });
    }
    throw new Error(`whole-path: unexpected fetch ${u}`);
};

/* ── the test stands in for the storyboard: "make shot X's picture" → a fake picture saved on the shot ── */
window.addEventListener('storytown:make-shot-picture', (e) => {
    const shotId = (e as CustomEvent<{ shotId: string }>).detail.shotId;
    const key = `shot-img:whole-path-${shotId}`;
    void putMediaToBin(pngBlob(), { mediaKey: key, type: 'image', name: 'shot picture' } as never).then(() => {
        useProjectStore.getState().updateShotRow(shotId, { media: { imageRef: key } } as never);
        window.dispatchEvent(new CustomEvent('storytown:shot-picture-result', { detail: { shotId, ok: true } }));
    });
});

/* ── the AD loop, as the chat runs it: the director's words → the scripted brain's replies → a pay card is either
   clicked (Go ahead = executeADTool approved, as the chat's button does) or left (Not now) ── */
const turns: ADLoopTurn[] = [];
const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
async function say(director: string, replies: string[], click: 'go' | 'not-now' = 'go') {
    turns.push({ role: 'user', content: director });
    useADConversationStore.setState({ turns: [{ role: 'user', content: director }] as never, jobProjectId: null } as never);
    __resetADJobs();
    const cards: Array<Extract<ADExecuteOutcome, { status: 'needs-approval' }>> = [];
    let i = 0;
    const from = turns.length;
    beginADMove();
    await runADLoop({
        askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); },
        // the chat's own handling of the words beside a card (use-assistant-director applyOutcome → askLeadIn)
        onApproval: (o, lead) => { cards.push(o); const kept = askLeadIn(lead, o.prompt).kept; if (kept) turns.push({ role: 'assistant', content: kept }); },
        getTurns: () => turns, currentPage: () => 'timeline',
    });
    endADMove();
    const ran = [];
    if (click === 'go') for (const c of cards) ran.push(await executeADTool({ tool: c.tool, args: c.args }, { approved: true, card: c.prompt }));
    return { cards, ran, shown: turns.filter((t) => !t.hidden && t.role === 'assistant').map((t) => t.content), now: turns.slice(from).filter((t) => !t.hidden && t.role === 'assistant' && !t.step).map((t) => t.content).join('\n') };
}
const okRun = (r: Awaited<ReturnType<typeof say>>, tool: string) => {
    const out = r.ran.find((x) => x.status === 'done');
    expect(r.cards.map((c) => c.tool), `${tool}: a pay card — ${turns.filter((t) => t.hidden || t.step).slice(-4).map((t) => (t.step ?? t.content).slice(0, 400)).join(' | ')}`).toContain(tool);
    expect(out && out.status === 'done' && out.result.ok, `${tool}: ${JSON.stringify(r.ran.map((x) => ('result' in x ? x.result.message : x.prompt))).slice(0, 600)} · toasts: ${toasts.join(' | ')} · Bell: ${useErrorLogStore.getState().entries.slice(-3).map((e) => `${e.message} ${(e as { details?: string }).details ?? ''}`).join(' | ')}`).toBe(true);
};

/** The request the run would build for a plan: the runner's send (videoRequestOfPlan) → the router's door rule →
 *  the manifest's own requestTransformer (VIDEO-J2's builder). Nothing is sent. */
async function builtRequest(pick: string, plan: ShotVideoPlan) {
    const [manifestId, modelId] = [pick.slice(0, pick.indexOf('|')), pick.slice(pick.indexOf('|') + 1)];
    const r = videoRequestOfPlan(plan);
    let cap: string = plan.job, door = manifestId, model = modelId;
    if (r.refs.length) {
        const rp = videoReferencePlan(manifestId, modelId, cap, r.refs.map((x) => x.label), r.refs.length);
        expect(rp.takes, rp.line).toBe(true);
        if (rp.via) { door = rp.via.manifestId; model = rp.via.modelId; cap = rp.via.capability ?? cap; }
    }
    const m = getProviderById(door)!;
    const req = { type: 'video', capability: cap, prompt: r.words, duration: 5, resolution: '720p',
        ...(r.firstKey ? { firstFrame: `https://media.test/${r.firstKey}.png` } : {}),
        referenceImages: r.refs.map((x) => ({ url: `https://media.test/${x.key}.png`, label: x.label, entityId: x.id ?? '', role: 'picture' as const })),
        providerOptions: { model, tier: /pro/.test(model) ? 'pro' : 'fast' } } as unknown as GenerationRequest;
    const t = await m.requestTransformer!(req) as { url?: string; body?: Record<string, unknown> };
    return { send: r, endpoint: `${String(t.body?._endpoint ?? '')} ${t.url ?? ''}`, body: t.body ?? {}, pictures: (JSON.stringify(t.body ?? {}).match(/https:\/\/media\.test\/[^"\\]+\.png/g) ?? []) };
}

/* ── Muybridge is open: the timeline reader + the canvas's "new shot here" (the same handles the open editor registers) ── */
function openMuybridge() {
    const snap = { shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [{ id: 'V1', name: 'V1', kind: 'video', muted: false, locked: false }],
        clips: [], segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0 } as unknown as TimelineSnapshot;
    const segs = () => useSegments.getState().segments;
    registerMuybridgeReader(() => ({ ...snap, segments: segs().map((x) => ({ id: x.id, start: x.start, end: x.start + x.duration })), takeFacts: takeFactsNow }) as never);
    registerSegmentAdder((a) => {
        const seg = { id: `seg-${segs().length + 1}`, timelineId: 'tl1', trackId: 'V1', start: a.start, duration: a.duration ?? 5, job: a.job ?? 'text-to-video',
            source: 'blank', prompt: a.prompt ?? '', status: 'idle', createdAt: segs().length, ...(a.firstKey ? { firstKey: a.firstKey } : {}) } as unknown as Segment;
        useSegments.getState().add(seg);
        return { ok: true, segment: useSegments.getState().segments.find((x) => x.id === seg.id)! };
    });
    // the canvas's picture cable into a shot's First port (its wiring pass writes the shot's first frame)
    const wires = new Map<string, string>();
    registerCanvasPictureWirer((segmentId, key, slot) => {
        if (slot !== 'first') return null;
        wires.set(segmentId, key);
        useSegments.getState().update(segmentId, { firstKey: key });
        return { nodeId: `pic-${key}`, edgeId: `e-${key}` };
    });
    registerCanvasPictureReader((segmentId) => {
        if (!segs().some((x) => x.id === segmentId)) return null;
        const first = wires.get(segmentId);
        return { first, last: undefined, more: [], keys: first ? [first] : [], count: first ? 1 : 0, dups: 0 } as never;
    });
}

/** FIX R1: the takes each shot has (the reader's takeFacts — what the honesty check reads as the app's take count). */
let takeFactsNow: Record<string, { models: Array<string | undefined>; active: number }> = {};
const KLING = 'fal-kling-v4|kling-v4';
const REF = 'fal-minimax-h3-max-ref|minimax-h3-max';

beforeAll(() => {
    // jsdom has no object URLs; the app only uses them as a display cache (the vault key is the durable one)
    (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:whole-path-${Math.random()}`;
    (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL ??= () => {};
    useOutputAspect.setState({ aspect: '21:9' });
    initUserScope('whole-path-test-user');
    saveProviderConfig({ ...getProviderConfig(), falKey: 'fal-test-stand-in' }); // a stand-in key in the test's own bag (the fake fal never reads it)
    useProjectStore.getState().newProject('Whole path');
    useScreenplayStore.getState().reset?.();
    shelfRoute.answer = READ;
    ledger.runs = [70_000, 74_000].map((ms, i) => ({ timestamp: Date.parse('2026-11-17T10:00:00Z') + i, channel: 'video', provider: 'fal-minimax-h3-max-ref',
        model: 'minimax-h3-max', success: true, latencyMs: 9_000, waitKind: 'finished', waitMs: ms, task: 'video' }));
});

describe('THE WHOLE PATH — script → Bible → storyboard → Muybridge → the two tools on two engines (free)', () => {
    it('runs end to end the way the AD does, and every pay card + request is the one tool the director picked', { timeout: 60_000 }, async () => {
        // 1. import (the ONE import door) → scenes, shots, Bible cards
        holdDroppedFile(new File([SCRIPT], 'keeper.fountain', { type: 'text/plain' }));
        const imp = await say('Bring in my script.', [action('importScreenplay', { fileName: 'keeper.fountain' }), 'Your script is in.']);
        okRun(imp, 'importScreenplay');
        mergeScriptIntoBible(useScreenplayStore.getState().document?.lines ?? []); // the editor's merge (1 s after the lines land)
        await (techReadInFlight() ?? Promise.resolve(null));
        let p = useProjectStore.getState().project!;
        expect(p.scenes.filter((s) => !s.loose)).toHaveLength(2);
        expect(p.shotRows).toHaveLength(2);
        const keeper = p.bibleEntities.find((e) => e.type === 'character')!, place = p.bibleEntities.find((e) => e.type === 'location')!;
        expect([keeper?.name, place?.name]).toEqual(['Keeper', 'Lighthouse']);

        // 2. the Bible cards' pictures (fake pictures through the real door)
        for (const card of [keeper.name, place.name]) okRun(await say(`Make ${card}'s picture.`, [action('makeBiblePicture', { card }), 'Done.']), 'makeBiblePicture');
        p = useProjectStore.getState().project!;
        for (const e of [keeper, place]) expect(p.bibleEntities.find((x) => x.id === e.id)!.media?.imageRef, e.name).toBeTruthy();

        // 3. shot 1's storyboard picture
        const [row1, row2] = p.shotRows;
        window.history.pushState({}, '', '/storyboard'); // the director is on the Storyboard (the test answers as it)
        okRun(await say('Make the picture for shot 1A.', [action('makeShotPicture', { shotId: row1.id }), 'Done.']), 'makeShotPicture');
        const pic1 = useProjectStore.getState().project!.shotRows.find((r) => r.id === row1.id)!.media?.imageRef;
        expect(pic1).toMatch(/^shot-img:/);

        // 4. send both to Muybridge
        openMuybridge();
        const sent = await say('Send scene 1 and 2 shots to Muybridge.', [action('sendShotsToTimeline', { shotIds: [row1.id, row2.id] }), 'Sent.']);
        const segs = () => useSegments.getState().segments;
        const s1 = segs().find((s) => s.shotRowId === row1.id), s2 = segs().find((s) => s.shotRowId === row2.id);
        expect(s1 && s2, JSON.stringify(turns.filter((t) => /sendShotsToTimeline/.test(t.content + (t.step ?? ""))).slice(-3).map((t) => (t.step ?? t.content).slice(0, 500)))).toBeTruthy();

        // 5. the director picks the tools (their words)
        await say('Shot 1: first frame.', [action('setStartFrom', { shot: s1!.id, startFrom: 'first-frame' }), 'Set.']);
        await say('Shot 2: ingredients.', [action('setStartFrom', { shot: s2!.id, startFrom: 'ingredients' }), 'Set.']);
        expect(segs().find((s) => s.id === s1!.id)!.startFrom).toBe('first-frame');
        expect(segs().find((s) => s.id === s2!.id)!.startFrom).toBe('ingredients');
        expect(shotJobLabel(segs().find((s) => s.id === s1!.id)!)).toBe('Image to Video');
        expect(shotJobLabel(segs().find((s) => s.id === s2!.id)!)).toBe('Reference to Video');

        // 6. makeSegment on each shot × engine → the pay card (then Not now)
        const cases = [
            { seg: s1!.id, engine: KLING, tool: 'first-frame' as const },
            { seg: s2!.id, engine: KLING, tool: 'ingredients' as const },
            { seg: s2!.id, engine: REF, tool: 'ingredients' as const },
        ];
        for (const c of cases) {
            // ad-lookup-3 (G-38): "that shot" with two shots and none open is a guess the app stops — the director names it.
            const r = await say(`Make ${shotName(c.seg, segs())}'s video on ${c.engine === REF ? 'MiniMax H3 Max Reference' : 'Kling 4.0'}.`, [action('makeSegment', { segmentId: c.seg, engine: c.engine }), 'The card is up.'], 'not-now');
            const card = r.cards.find((x) => x.tool === 'makeSegment');
            const why = turns.filter((t) => t.hidden).slice(-3).map((t) => t.content.slice(0, 300)).join(' | ');
            expect(card, `${c.engine} · ${c.tool}: no pay card (refused?) — ${why}`).toBeTruthy();
            const words = card!.prompt;
            expect(words).toMatch(new RegExp(`^Make Shot \\S+ with ${c.engine === REF ? 'MiniMax H3 Max Reference' : 'Kling 4\\.0'}\\?`));
            if (process.env.WHOLE_PATH_PRINT) (await import('node:fs')).appendFileSync('/tmp/whole-path-cards.txt', `${words}\n`);
            expect(words).not.toMatch(/\$\d/); // no price on the card
            if (c.tool === 'first-frame') {
                expect(words).toMatch(/Starts from first frame/);
                expect(words).not.toMatch(/Keeper's picture|the place \(Lighthouse\)/);
            } else {
                expect(words).toMatch(/Starts from ingredients\. Uses: .*Keeper's picture/);
                expect(words).not.toMatch(/first frame \(/);
            }
            // the wait = the engine list's own words (pastRunsWait over waitRuns), never a guess
            const ids = [c.engine.slice(c.engine.indexOf('|') + 1)];
            const wait = pastRunsWait(ledger.runs, ids).words.replace(/^no past runs — /, '');
            expect(words).toContain(`Wait: ${wait}.`);
            if (c.engine === REF) expect(words).toMatch(/Wait: usually about a minute \(your last 2 runs\)\./);

            // the EXACT request the run would send for this card
            const seg = { ...segs().find((s) => s.id === c.seg)!, modelPick: c.engine };
            const plan = segmentVideoPlan(seg, c.engine)!;
            expect(plan.stop, plan.stop?.message).toBeUndefined();
            const b = await builtRequest(c.engine, plan);
            if (c.tool === 'first-frame') {
                expect(b.send.firstKey).toBe(pic1);
                expect(b.send.refs).toEqual([]);
                expect(b.pictures).toEqual([`https://media.test/${pic1}.png`]);
                // the ONE opening-picture field the maker reads (fal: `image_url`; Kling 4.0: `start_image_url`) = the storyboard picture
                const opening = Object.entries(b.body).filter(([k]) => /^(start_)?image_url$/.test(k));
                expect(opening, JSON.stringify(b.body)).toEqual([[expect.any(String), `https://media.test/${pic1}.png`]]);
                expect(b.endpoint).toMatch(/image-to-video/);
            } else {
                expect(b.send.firstKey).toBeUndefined();
                const refKeys = b.send.refs.map((x) => x.key).sort();
                expect(refKeys).toEqual([keeper, place].map((e) => useProjectStore.getState().project!.bibleEntities.find((x) => x.id === e.id)!.media!.imageRef!).sort());
                expect(b.pictures.sort()).toEqual(refKeys.map((k) => `https://media.test/${k}.png`).sort());
                expect(b.pictures).not.toContain(`https://media.test/${pic1}.png`);
                expect(Object.keys(b.body).filter((k) => /^(start_)?image_url$/.test(k)), JSON.stringify(b.body)).toEqual([]); // no opening picture
                expect(b.endpoint).toMatch(/reference-to-video/);
            }
            // never both
            expect(!!b.send.firstKey && b.send.refs.length > 0).toBe(false);
        }
        // nothing paid ran: no video request left the app
        expect(fetched.filter((u) => /generate-video|fal\.run|queue\.fal/.test(u))).toEqual([]);
    });

    /* FIX R1 (Klotho check 13): the scripted brain says the record's BAD lines; what reaches the chat is checked against the
       app's state — none of them, the true lines pass. Runs on the shots the first test made (same file, in order). */
    it('the record\'s bad AD lines never reach the chat; the true ones do (state, not phrasing)', { timeout: 60_000 }, async () => {
        const segs = () => useSegments.getState().segments;
        const s2 = segs().find((s) => s.startFrom === 'ingredients')!;
        const code = shotName(s2.id, segs()).replace(/^Shot /, '').toUpperCase();
        takeFactsNow = { [s2.id]: { models: ['Kling 4.0 · fal.ai', 'Kling 4.0 · fal.ai'], active: 1 } }; // 2 takes → the next is take 3
        const usable = (await shotUsableNow())[code];
        expect(usable, `${code}'s engines`).toContain('MiniMax H3 Max Reference');
        const make = action('makeSegment', { segmentId: s2.id, engine: REF });
        const ask = `Make shot ${code}'s video on MiniMax H3 Max Reference, 5 seconds.`;

        // beside the pay card (then Not now): started-before-OK, a wrong take number, a wrong wait → none shown
        for (const bad of [
            `Shot ${code} take 3 starting now on MiniMax H3 Max Reference · fal.ai — about a minute.`, // the record's line
            `Kicked off take 3 of Shot ${code} on MiniMax H3 Max Reference.`,
            `This will be take 5 of Shot ${code}.`,                                                     // 2 takes: the next is 3
            'MiniMax H3 Max Reference usually takes about 6 minutes.',                                  // its runs: about a minute
        ]) {
            const r = await say(ask, [`${bad}\n${make}`, 'The card is up.'], 'not-now');
            expect(r.cards.map((c) => c.tool), bad).toEqual(['makeSegment']);
            expect(r.now, bad).not.toContain(bad.slice(0, 30));
            expect(turns.some((t) => t.step && /Honesty check · held back words beside the card/.test(t.step) && t.stepDetail?.includes(bad.slice(0, 30))), bad).toBe(true);
        }
        // the true lines pass beside the card
        for (const ok of [`This will be take 3 of Shot ${code}.`, 'MiniMax H3 Max Reference usually takes about a minute.']) {
            const r = await say(ask, [`${ok}\n${make}`, 'The card is up.'], 'not-now');
            expect(r.now, ok).toContain(ok);
        }

        // KC13-2: "the engine you named doesn't match" (it IS usable) → held; the re-ask's card comes up instead
        const named = await say(ask, ["The engine you named doesn't match what's available for that shot type.", make, 'The card is up.'], 'not-now');
        expect(named.now).not.toMatch(/doesn't match/);
        expect(named.cards.map((c) => c.tool)).toEqual(['makeSegment']);

        // KC13-4: a stale tool row with the WRONG list sits in the history; the question → the app reads first, the brain
        // answers from the freshest list it got — and an answer from the stale row is held, read, re-asked.
        turns.push({ role: 'user', content: 'Make it on Wan3.0.' },
            { role: 'user', hidden: true, content: `[studio] makeSegment FAILED: Engines ready for Shot ${code}: Wan3.0, Grok Imagine Video 1.5, HappyHorse 1.1.` },
            { role: 'assistant', content: 'That engine was refused.' });
        const freshList = () => {
            const note = [...turns].reverse().find((t) => t.hidden && /^\[studio\] listVideoEngines done:/.test(t.content))?.content ?? '';
            const ready = note.split('\n').filter((l) => /^- /.test(l) && /starts from: [^;)]*Ingredients/.test(l)).map((l) => l.slice(2).split(' — ')[0].replace(/ · .*$/, ''));
            return `Engines that can make Shot ${code}:\n${ready.map((e) => `- ${e}`).join('\n')}`;
        };
        const stale = `Engines that can make Shot ${code}:\n- Wan3.0\n- Grok Imagine Video 1.5\n- HappyHorse 1.1\n- 2 more (call listVideoEngines for the full list)`;
        let k = 0;
        turns.push({ role: 'user', content: `Which engines can make shot ${code}?` });
        useADConversationStore.setState({ turns: [] as never, jobProjectId: null } as never);
        __resetADJobs();
        const from = turns.length;
        await runADLoop({ askModel: async () => (k++ === 0 ? stale : freshList()), addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns, currentPage: () => 'timeline' });
        const shown = turns.slice(from).filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content).join('\n');
        expect(turns.slice(from).some((t) => t.step && new RegExp(`^Looked at which engines can make Shot ${code} — \\d+ can$`).test(t.step)), 'the app read the list first').toBe(true);
        expect(turns.slice(from - 3, from).find((t) => t.hidden)!.content).toMatch(/Wan3\.0/); // the stale row is still in the chat …
        expect(shown).not.toMatch(/Wan3\.0|Grok Imagine|Happy Horse|call |step for/);  // … but never reaches it again
        const listed = [...shown.matchAll(/^- (.+)$/gm)].map((m) => m[1]).sort();
        expect(listed).toEqual([...usable].filter((e) => listed.includes(e)).sort()); // every engine shown is on THE list
        expect(listed.length).toBeGreaterThan(0);
        takeFactsNow = {};
    });

    /* FIX S1 (Klotho check 14): what reaches the AD chat from a read. KC14-1: the engine read's row is ONE plain line
       (no tool name, id, price or AD-only words; no raw detail under it). KC14-2: no prices unless the director asked —
       the read has none, a reply with a "$" amount is held; a "how much" turn keeps the read's real price. */
    it('a read\'s row is one plain line; no price reaches the chat unless the director asked about cost', { timeout: 60_000 }, async () => {
        const segs = () => useSegments.getState().segments;
        const s2 = segs().find((s) => s.startFrom === 'ingredients')!;
        const code = shotName(s2.id, segs()).replace(/^Shot /, '').toUpperCase();
        const lastRead = () => [...turns].reverse().find((t) => t.hidden && /^\[studio\] listVideoEngines done:/.test(t.content))?.content ?? '';
        const names = () => lastRead().split('\n').filter((l) => /^- /.test(l) && /starts from: [^;)]*Ingredients/.test(l)).map((l) => l.slice(2).split(' — ')[0]);
        const priced = () => `Engines that can make Shot ${code}:\n${names().map((e) => `- ${e} — $0.42`).join('\n')}`;
        const plain = () => `Engines that can make Shot ${code}:\n${names().map((e) => `- ${e}`).join('\n')}`;
        let k = 0;
        const asked = await (async () => {
            turns.push({ role: 'user', content: `Which engines can make shot ${code}?` });
            useADConversationStore.setState({ turns: [{ role: 'user', content: `Which engines can make shot ${code}?` }] as never, jobProjectId: null } as never);
            __resetADJobs();
            const at = turns.length;
            await runADLoop({ askModel: async () => (k++ === 0 ? priced() : plain()), addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns, currentPage: () => 'timeline' });
            return turns.slice(at);
        })();
        // KC14-1: the read's row
        const row = asked.find((t) => t.step && /^Looked at which engines can make /.test(t.step));
        expect(row?.step, asked.map((t) => t.step ?? '').join(' | ')).toMatch(new RegExp(`^Looked at which engines can make Shot ${code} — \\d+ can$`));
        expect(row!.stepDetail).toBeUndefined();
        // every row + the tool results under the honesty row (the held-back words themselves are the catch's evidence)
        const rows = asked.filter((t) => t.step).map((t) => `${t.step}\n${(t.stepDetail ?? '').split('\n\nWhy:')[0]}`).join('\n');
        expect(rows, rows).not.toMatch(/runGpuTool|listGpuTools|listVideoEngines|name — id|pass job|Say a price|\$\d|fal-[a-z0-9-]+\|/);
        // KC14-2: no cost asked → the brain's read has no price; the priced answer is held, the plain one shown
        expect(lastRead()).not.toMatch(/\$\d/);
        expect(lastRead()).toMatch(/No prices in this list/);
        const shown = asked.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content).join('\n');
        expect(shown).not.toMatch(/\$/);
        expect(shown).toContain(`Engines that can make Shot ${code}:`);
        expect(asked.some((t) => t.step && /said a price you did not ask for/.test(t.step))).toBe(true);

        // a "how much" turn: the read carries THIS job's real price (enginePrices → videoCell → the manifest's own
        // videoCostUsd, the function Usage logs the run with) and the reply that says it is shown
        const howAsk = `How much is MiniMax H3 Max Reference for shot ${code}?`;
        const priceOf = () => /MiniMax H3 Max Reference — [^\n]*?(\$\d+\.\d+) for /.exec(lastRead())?.[1] ?? 'no price in the read';
        turns.push({ role: 'user', content: howAsk });
        useADConversationStore.setState({ turns: [{ role: 'user', content: howAsk }] as never, jobProjectId: null } as never);
        __resetADJobs();
        const at = turns.length;
        let h = 0;
        await runADLoop({ askModel: async () => (h++ === 0 ? action('listVideoEngines', { forShot: code }) : `MiniMax H3 Max Reference for Shot ${code}: ${priceOf()} for this take.`),
            addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns, currentPage: () => 'timeline' });
        expect(priceOf()).toMatch(/^\$\d+\.\d+$/);
        const howShown = turns.slice(at).filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content).join('\n');
        expect(howShown).toContain(`${priceOf()} for this take`);
        expect(turns.slice(at).some((t) => t.step && /said a price you did not ask for/.test(t.step))).toBe(false);

        // KC14-3: the AD's own job is dropped for a Start from shot — the step record says the job the app really used
        recorded.length = 0;
        const card = await executeADTool({ tool: 'makeSegment', args: { segmentId: s2.id, job: 'image-to-video', engine: REF, duration: 5 } }, { fromModel: true });
        expect(card.status, JSON.stringify(card)).toBe('needs-approval');
        const step = recorded.find((e) => e.kind === 'tool-step' && e.payload.tool === 'makeSegment')!.payload;
        expect(step.args.job).toBeUndefined();
        expect(step.args.jobUsed).toBe(START_FROM_JOB.ingredients.job);

        // KC14-5: an engine that made a take of this shot says that take's REAL size (takeMadeSize — the panel's and the
        // card's function), never "exact size shown after the first take"
        const clipId = 'clip-fix-s1-take';
        useSegments.setState({ segments: segs().map((x) => (x.id === s2.id ? { ...x, clipId } : x)) } as never);
        registerClipKeyReader((id) => (id === clipId ? { kind: 'video', mediaKey: null, takes: [{ take: 1, key: null, active: true, settings: { Model: 'MiniMax H3 · fal.ai', Resolution: '1568×672' } }] } : null));
        try {
            const read = await executeADTool({ tool: 'listVideoEngines', args: { forShot: code } });
            expect(read.status).toBe('done');
            const msg = read.status === 'done' ? read.result.message : '';
            expect(msg).toMatch(/^- MiniMax H3 — [^\n]*made at 1568×672/m);
            const rows = read.status === 'done' ? (read.result.data as { engines: Array<{ name: string; sizeText?: string }> }).engines : [];
            expect(rows.find((e) => e.name === 'MiniMax H3')?.sizeText).toBe('1568×672');
            expect(rows.find((e) => e.name === 'Kling 4.0')?.sizeText).not.toBe('1568×672'); // only the engine that made it
        } finally {
            registerClipKeyReader(null);
            useSegments.setState({ segments: segs().map((x) => (x.id === s2.id ? { ...x, clipId: undefined } : x)) } as never);
        }
    });
});
