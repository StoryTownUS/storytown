/* LOCK (owner 2026-11-16, S24): a character is a FACE AND A VOICE. The voice lives on the Story Bible character card (by
   id); line reads are made on Coverage, kept as takes on the tech line, the selected one lands in the shot's package.
   No paid call: the Studio Bridge's route() is mocked; the client's voice POST goes to the REAL /api/route-voice handler. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = {
        getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null), setItem: (k: string, v: string) => { mem.set(k, String(v)); },
        removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: (i: number) => Array.from(mem.keys())[i] ?? null,
        get length() { return mem.size; },
    };
});
const saved = vi.hoisted(() => new Map<string, string>());
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async (p: { id: string }) => { saved.set(p.id, JSON.stringify(p)); },
        loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
        saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => undefined }));
// THE paid door, mocked: every route() call is recorded (request + the provider asked for).
const bridge = vi.hoisted(() => ({ calls: [] as Array<{ req: any; opts: any }> }));
vi.mock('@/lib/studio-bridge/routing', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge/routing')>()),
    route: async (req: any, _keyBag: any, opts: any) => {
        bridge.calls.push({ req, opts });
        return { provider: opts?.preferredProvider, outputUrl: `https://fal.media/read-${bridge.calls.length}.mp3`, cost: 0.01 };
    },
}));
const usage = vi.hoisted(() => vi.fn());
vi.mock('@/lib/fetchAI', async (orig) => ({ ...(await orig<typeof import('@/lib/fetchAI')>()), recordUsageFromResponse: (d: any) => usage(d) }));
// The vault: putMediaToBin records what was saved (the real one writes IndexedDB + the Bin).
const vault = vi.hoisted(() => new Map<string, Blob>());
const putSpy = vi.hoisted(() => vi.fn());
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async (blob: Blob, meta: { mediaKey: string }) => { putSpy(meta); vault.set(meta.mediaKey, blob); return 'ba-x'; } }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<typeof import('@/lib/media-store')>()), getMedia: async (k: string) => vault.get(k) ?? null }));

import { NextRequest } from 'next/server';
import { useProjectStore } from '@/stores/project-store';
import { createProject, createScene, createShotRow, type BibleEntity, type Project, type TechLine } from '@/lib/schema';
import { spokenWords, lineReadPlan, readsOfLine, selectedRead, isStale, lineReadProblems } from '@/lib/line-reads';
import { buildShotPackage } from '@/lib/shot-package';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';
import * as R from '@/lib/line-reads-run';

// the client's voice POST → the REAL /api/route-voice handler, a fal key in the bag (BYOK)
R._setVoicePostForTests(async (body) => {
    const { POST } = await import('@/app/api/route-voice/route');
    const res = await POST(new NextRequest('http://localhost/api/route-voice', { method: 'POST', body: JSON.stringify({ ...body, providerKeys: { falKey: 'fal-test-key' } }), headers: { 'content-type': 'application/json' } }));
    return await res.json();
});
R._setTruthForTests(async () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-16' }));
vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' }))));

const ent = (id: string, name: string, extra: Partial<BibleEntity> = {}): BibleEntity =>
    ({ id, type: 'character', name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...extra } as BibleEntity);
const tl = (id: string, kind: TechLine['kind'], text: string, speaker?: string, presence: TechLine['presence'] = {}): TechLine =>
    ({ id, kind, text, ...(speaker ? { speaker } : {}), sourceLineIds: [], presence });

function seed(): Project {
    const p = createProject('Reads');
    p.id = 'proj-reads';
    const sc = createScene('INT. KITCHEN - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [
        tl('tl-1', 'action', 'Amanda pours a whisky.', undefined, { amanda: 'present' }),
        tl('tl-2', 'dialogue', '(whispering) Traffic was horrible.', 'amanda', { amanda: 'present' }),
        tl('tl-3', 'action', '(Noticing the broken glass)', undefined, { amanda: 'present' }),
        tl('tl-4', 'dialogue', 'Traffic was horrible (Noticing the broken glass) What happened?', 'amanda', { amanda: 'present' }),
        tl('tl-5', 'dialogue', 'You have one new message.', 'kay', { amanda: 'present', kay: 'voice' }),
    ];
    p.scenes = [sc];
    p.bibleEntities = [ent('amanda', 'Amanda'), ent('kay', 'Kay'), { ...ent('loc', 'Kitchen'), type: 'location' } as BibleEntity];
    p.shotRows = [
        createShotRow('sc1', 0, 'Amanda pours', { id: 'sr-a', techLineIds: ['tl-1', 'tl-2'], techLineId: 'tl-1', locationId: 'loc' } as never),
        createShotRow('sc1', 1, 'The machine', { id: 'sr-b', techLineIds: ['tl-5'], techLineId: 'tl-5', locationId: 'loc' } as never),
    ];
    useProjectStore.setState({ project: p } as never);
    return p;
}
const proj = () => useProjectStore.getState().project!;
const tool = (k: string) => getADTool(k)!;

beforeEach(() => { saved.clear(); vault.clear(); bridge.calls = []; putSpy.mockClear(); usage.mockClear(); seed(); });

describe('the voice on the Story Bible character card', () => {
    it('is saved by character id and survives a reload', async () => {
        R.pickCharacterVoice('amanda', 'aria');
        expect(proj().bibleEntities.find((e) => e.id === 'amanda')!.voice?.id).toBe('Aria');
        const p = JSON.parse(JSON.stringify(proj())) as Project;
        saved.set(p.id, JSON.stringify(p));
        useProjectStore.setState({ project: null } as never);
        expect(await useProjectStore.getState().loadProjectByIdAsync(p.id)).toBe(true);
        expect(proj().bibleEntities.find((e) => e.id === 'amanda')!.voice?.id).toBe('Aria');
    });
    it('only a house voice; only a character', () => {
        expect(() => R.pickCharacterVoice('amanda', 'Morgan Freeman')).toThrow(/not one of the house voices/);
        expect(() => R.pickCharacterVoice('loc', 'Aria')).toThrow(/not a character/);
    });
    it('preview: one paid call in that voice saying her OWN line, kept as a take on the card (vault key)', async () => {
        R.pickCharacterVoice('amanda', 'Aria');
        const take = await R.previewVoice('amanda');
        expect(bridge.calls).toHaveLength(1);
        expect(bridge.calls[0].req).toMatchObject({ text: 'Traffic was horrible.', voiceId: 'Aria' });
        expect(proj().bibleEntities.find((e) => e.id === 'amanda')!.voice?.previews?.map((t) => t.id)).toEqual([take!.id]);
        expect(take!.mediaKey).toMatch(/^bible-voice:proj-reads:amanda:/);
        expect(vault.has(take!.mediaKey)).toBe(true);
    });
});

describe('line reads on Coverage', () => {
    it('no voice on the speaker\'s card → a plain stop naming her, with her card; no call', async () => {
        await expect(R.makeLineRead('tl-2')).rejects.toThrow('Pick a voice for Amanda.');
        await R.makeLineRead('tl-2').catch((e) => expect((e as R.LineReadStop).fixEntityId).toBe('amanda'));
        expect(bridge.calls).toHaveLength(0);
        expect(putSpy).not.toHaveBeenCalled();
    });
    it('makeLineRead → route() with the card voice + the line\'s exact spoken words; saved via putMediaToBin as a take on the line', async () => {
        R.pickCharacterVoice('amanda', 'Aria');
        const r = await R.makeLineRead('tl-2');
        expect(bridge.calls).toHaveLength(1);
        expect(bridge.calls[0].opts.preferredProvider).toBe('fal-elevenlabs-v3');
        expect(bridge.calls[0].req).toMatchObject({ capability: 'text-to-speech', text: 'Traffic was horrible.', voiceId: 'Aria' });
        expect(putSpy).toHaveBeenCalledWith(expect.objectContaining({ mediaKey: r!.mediaKey, type: 'audio' }));
        expect(r!.mediaKey).toBe(`line-read-voice:proj-reads:tl-2:amanda:${r!.id}`);
        expect(readsOfLine(proj(), 'tl-2').map((x) => x.id)).toEqual([r!.id]);
        expect(selectedRead(proj(), 'tl-2')?.id).toBe(r!.id); // the first read = selected (nothing to replace)
        expect(lineReadProblems(proj())).toEqual([]);
        // the Usage row: the server's _usage with the real price of these 21 characters (Eleven v3 via fal, $0.10 / 1k)
        expect(usage).toHaveBeenCalledTimes(1);
        expect(usage.mock.calls[0][0]._usage).toMatchObject({ channel: 'audio', task: 'line-read' });
        expect(usage.mock.calls[0][0]._usage.estimatedCost).toBeCloseTo(0.0021, 6);
    });
    it('a second read → a NEW take; the selected read is unchanged; picking is the director\'s', async () => {
        R.pickCharacterVoice('amanda', 'Aria');
        const a = await R.makeLineRead('tl-2');
        const b = await R.makeLineRead('tl-2');
        expect(readsOfLine(proj(), 'tl-2').map((x) => x.id)).toEqual([a!.id, b!.id]);
        expect(selectedRead(proj(), 'tl-2')?.id).toBe(a!.id);
        R.pickLineRead(b!.id);
        expect(selectedRead(proj(), 'tl-2')?.id).toBe(b!.id);
        expect(readsOfLine(proj(), 'tl-2')).toHaveLength(2);
    });
    it('a bracketed action is never sent to speech: its own line stops; inside a dialogue line it is cut', async () => {
        R.pickCharacterVoice('amanda', 'Aria');
        await expect(R.makeLineRead('tl-3')).rejects.toThrow(/Only a dialogue line/);
        expect(bridge.calls).toHaveLength(0);
        await R.makeLineRead('tl-4');
        expect(bridge.calls[0].req.text).toBe('Traffic was horrible What happened?');
        expect(bridge.calls.some((c) => /Noticing|whisper/i.test(c.req.text))).toBe(false);
        expect(spokenWords('(whispering) I can\'t.')).toBe('I can\'t.');
    });
    it('the line changed after a read → the read is marked stale, kept, never deleted', async () => {
        R.pickCharacterVoice('amanda', 'Aria');
        const r = await R.makeLineRead('tl-2');
        const sc = proj().scenes[0];
        useProjectStore.getState().updateScene('sc1', { techLines: sc.techLines!.map((t) => (t.id === 'tl-2' ? { ...t, text: 'Traffic was awful.' } : t)) });
        const line = proj().scenes[0].techLines!.find((t) => t.id === 'tl-2');
        expect(readsOfLine(proj(), 'tl-2').map((x) => x.id)).toEqual([r!.id]);
        expect(isStale(readsOfLine(proj(), 'tl-2')[0], line)).toBe(true);
        expect(buildShotPackage(proj().shotRows[0], proj(), []).lineReads[0]).toMatchObject({ techLineId: 'tl-2', read: { readId: r!.id, stale: true } });
    });
    it('read the whole scene: one plan with the total price, then every readable line; unvoiced speakers are named', async () => {
        R.pickCharacterVoice('amanda', 'Aria');
        const plan = await R.sceneReadsPlan('sc1');
        expect(plan.ready.map((x) => x.line.id)).toEqual(['tl-2', 'tl-4']);
        expect(plan.stops).toEqual(['Pick a voice for Kay.']);
        expect(plan.usd).toBeGreaterThan(0);
        const r = await R.makeSceneReads('sc1');
        const out = await r!.done;
        expect(out).toEqual({ made: 2, failed: [] });
        expect(bridge.calls.map((c) => c.req.text)).toEqual(['Traffic was horrible.', 'Traffic was horrible What happened?']);
    });
});

describe('the shot package carries the line reads', () => {
    it('lists the selected read for a dialogue line the shot covers, "missing" otherwise', async () => {
        const before = buildShotPackage(proj().shotRows[0], proj(), []);
        expect(before.lineReads).toEqual([{ techLineId: 'tl-2', speakerId: 'amanda', read: 'missing' }]);
        R.pickCharacterVoice('amanda', 'Aria');
        const r = await R.makeLineRead('tl-2');
        const after = buildShotPackage(proj().shotRows[0], proj(), []);
        expect(after.lineReads).toEqual([{ techLineId: 'tl-2', speakerId: 'amanda', read: { readId: r!.id, mediaKey: r!.mediaKey, seconds: expect.any(Number), stale: false } }]);
    });
    it('a voice-only person (presence "voice") gets a read and is still never cast in frame', async () => {
        R.pickCharacterVoice('kay', 'Matilda');
        const r = await R.makeLineRead('tl-5');
        expect(bridge.calls[0].req).toMatchObject({ text: 'You have one new message.', voiceId: 'Matilda' });
        const pkg = buildShotPackage(proj().shotRows[1], proj(), []);
        expect(pkg.lineReads[0]).toMatchObject({ speakerId: 'kay', read: { readId: r!.id } });
        expect(pkg.present.map((x) => x.id)).not.toContain('kay');
    });
});

describe('one action, two doors: the AD tools run the same functions and are read back', () => {
    it('pickCharacterVoice + makeLineRead + pickLineRead pass their read-backs; no voice = plain stop, no call', async () => {
        const stop = await tool('makeLineRead').run({ line: 'tl-2', speaker: 'Amanda' });
        expect(stop).toMatchObject({ ok: false, message: 'Pick a voice for Amanda.' });
        expect(bridge.calls).toHaveLength(0);
        const pick = await tool('pickCharacterVoice').run({ character: 'Amanda', voice: 'Aria' });
        expect((await confirmChange('pickCharacterVoice', { character: 'Amanda', voice: 'Aria' }, pick)).ok).toBe(true);
        const a = await tool('makeLineRead').run({ line: 'tl-2', speaker: 'Amanda' });
        expect(a.ok, a.message).toBe(true);
        expect((await confirmChange('makeLineRead', { line: 'tl-2', speaker: 'Amanda' }, a)).ok).toBe(true);
        const b = await tool('makeLineRead').run({ line: 'tl-2', speaker: 'Amanda' });
        const rb = await confirmChange('makeLineRead', { line: 'tl-2', speaker: 'Amanda' }, b);
        expect(rb.ok, JSON.stringify(rb)).toBe(true);
        const p = await tool('pickLineRead').run({ take: (b.data as { readId: string }).readId });
        expect((await confirmChange('pickLineRead', {}, p)).ok).toBe(true);
    });
    it('the AD ask card is priced with the grid price of the exact words (and a voiceless line is refused before asking)', async () => {
        const { estimateADJobAsync } = await import('@/lib/assistant-director/ad-budget');
        expect((await estimateADJobAsync(tool('makeLineRead'), { line: 'tl-2', speaker: 'Amanda' })).noRun).toBe('Pick a voice for Amanda.');
        R.pickCharacterVoice('amanda', 'Aria');
        const est = await estimateADJobAsync(tool('makeLineRead'), { line: 'tl-2', speaker: 'Amanda' });
        const q = await R.quoteSpeech('Traffic was horrible.');
        expect(est.usd).toBe(q.usd);
        expect(est.usd).toBeGreaterThan(0);
        // NO-PRICES lock: the AD's ask card = engine · provider · characters, no currency; only lookUpPrice says the price
        const { costlyGate } = await import('@/lib/assistant-director/ad-executor');
        const card = costlyGate({ kind: 'none', quote: est.quote } as never, 'manual', false, () => tool('makeLineRead').ask!({ line: 'tl-2', speaker: 'Amanda' }));
        expect('ask' in card && card.ask).toContain('21 characters');
        expect('ask' in card && card.ask).not.toMatch(/\$|USD|price/i);
        const { payCardQuote } = await import('@/lib/assistant-director/ad-price-tool');
        const priced = await payCardQuote({ tool: 'makeLineRead', args: { line: 'tl-2', speaker: 'Amanda' } });
        expect('line' in priced && priced.line).toMatch(/21 characters · \$/);
    });
    it('the button confirms say engine · provider · characters — never a price', async () => {
        R.pickCharacterVoice('amanda', 'Aria');
        const asks: { title: string; message: string; okLabel: string }[] = [];
        const no = async (q: { title: string; message: string; okLabel: string }) => { asks.push(q); return false; };
        await R.makeLineRead('tl-2', no);
        await R.previewVoice('amanda', undefined, no);
        await R.makeSceneReads('sc1', no);
        expect(asks).toHaveLength(3);
        for (const a of asks) expect(`${a.title} ${a.message} ${a.okLabel}`).not.toMatch(/\$|USD|price/i);
        expect(asks[0].message).toContain('characters');
        expect(asks[2].title).toMatch(/^Read \d+ lines? of .+ in \d+ voices?\?$/);
        expect(asks[2].message).toMatch(/^Eleven v3 .* · \d+ characters\./);
    });
});

describe('pure rules', () => {
    it('lineReadPlan says why in plain words', () => {
        expect(lineReadPlan(proj(), 'nope')).toMatchObject({ ok: false, stop: 'That line is no longer in the technical script.' });
        expect(lineReadPlan(proj(), 'tl-1')).toMatchObject({ ok: false });
    });
});
