/* ONE RECORD step 2: the words-free step list. Every step type the app writes, made by the REAL Capture + keeper from
   real-looking content, goes through the real sender → the rows carry step name, you/AD, ids, time, AI maker/model,
   and NONE of the words. Every row passes the 024 CHECK rules (mirrored below). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { Capture, type MuybridgeLike, type ProjectLike } from '@/lib/authorship/app/capture';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { sendOutbox, _resetSenderForTests } from '@/lib/authorship/app/sender';
import { stepRowOf, cleanStepRow, type StepRow } from '@/lib/authorship/app/step-row';
import { currentActor, currentCause, runAsAd } from '@/lib/authorship/app/actor';
import type { Entry } from '@/lib/authorship';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
let clock = Date.UTC(2026, 10, 10, 18, 0, 0);
let bells: string[] = [];

/* migration 024's CHECKs, written again in JS. */
function db024(r: StepRow): boolean {
    const refsOk = r.step_refs === null || (Array.isArray(r.step_refs) && r.step_refs.length <= 16 && r.step_refs.every(e =>
        typeof e === 'object' && e !== null && !Array.isArray(e) && Object.keys(e).every(k => k === 'role' || k === 'id')
        && (!('role' in e) || (typeof e.role === 'string' && e.role.length <= 32))
        && (!('id' in e) || (typeof e.id === 'string' && e.id.length <= 128))));
    return refsOk
        && (r.step === null || (r.step.length <= 64 && /^[a-z]+\.[a-z_]+$/.test(r.step)))
        && (r.by_actor === null || r.by_actor === 'you' || r.by_actor === 'ad')
        && (r.provider === null || r.provider.length <= 64)
        && (r.model === null || r.model.length <= 128)
        && (r.device_at === null || !Number.isNaN(Date.parse(r.device_at)));
}

/* Every word used to make the entries below. None may leave. */
const WORDS = ['Maya', 'rain-streaked', 'window', 'Rosie', 'neon', 'DINER', 'hums', 'umbrella', 'Alvarez', 'Waits', 'cry', 'coffee'];
const ALL_TYPES = [
    'chain.start', 'key.added', 'write.story_changed', 'write.script_saved', 'visualize.scene_changed', 'visualize.scene_deleted',
    'visualize.shot_added', 'visualize.shot_changed', 'visualize.shot_deleted', 'visualize.shots_reordered', 'visualize.take_added',
    'direct.prompt_changed', 'direct.take_chosen', 'direct.rejected', 'direct.kept', 'bible.added', 'bible.changed', 'bible.deleted',
    'media.imported', 'ai.asked', 'ai.received', 'finish.exported', 'finish.claimed',
    'muybridge.timeline_added', 'muybridge.timeline_removed', 'muybridge.take_added', 'muybridge.take_chosen', 'muybridge.clip_added',
    'muybridge.clip_split', 'muybridge.clip_removed', 'muybridge.clip_changed', 'muybridge.clip_trimmed', 'muybridge.clip_moved',
    'muybridge.shot_added', 'muybridge.shot_prompt_changed', 'muybridge.shot_changed', 'muybridge.shot_removed',
];

beforeEach(() => {
    _closeAllForTests();
    (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    bells = [];
    _resetSenderForTests();
});

const PID = 'proj-1731000000000';
const LINE = 'Maya waits by the rain-streaked window';

/** Drives the real Capture into the real keeper through every step type; returns the keeper. */
async function recordEverything(): Promise<RecordKeeper> {
    const k = new RecordKeeper({ userId: 'user-a', now: () => new Date(clock += 1000), subtle, bell: (_k, m) => { bells.push(m); } });
    const writes: Promise<unknown>[] = [];
    const c = new Capture({ record: (pid, input) => { const p = k.record(pid, input); writes.push(p); return p; }, actor: currentActor, cause: currentCause });
    const settle = async () => { c.flush(true); await Promise.all(writes); };

    // ── Write / Visualize / Bible ──
    let upd = 1;
    const shot = (id: string, o: Record<string, unknown> = {}) => ({ id, sceneId: 'scene-1731', order: 0, action: LINE, prompt: 'close on Maya, neon rain', status: 'draft', imageHistory: [], ...o });
    const take1 = { url: 'cas:maya-window-1', generatedAt: 1731000000111, provider: 'fal', recipe: { model: 'FLUX.2 [pro]' } };
    const take2 = { url: 'cas:rosie-umbrella-2', generatedAt: 1731000000222, provider: 'fal', recipe: { model: 'FLUX.2 [pro]' } };
    let p: ProjectLike = {
        id: PID, updatedAt: upd, name: 'Maya Waits', logline: 'Rosie hums', scenes: [{ id: 'scene-1731', heading: 'INT. DINER - NIGHT' }, { id: 'scene-1732', heading: 'EXT. DINER' }],
        shotRows: [shot('shot-1731-a', { imageHistory: [take1] }), shot('shot-1731-b', { order: 1 })], bibleEntities: [], binAssets: [],
    };
    const step = async (over: Partial<ProjectLike>) => { p = { ...p, ...over, updatedAt: ++upd }; c.projectChanged(p); await settle(); };
    c.projectChanged(p);
    c.scriptChanged(PID, { conceptId: 0, lastModifiedAt: 1, lines: [{ text: 'INT. DINER - NIGHT' }] });
    await step({ logline: LINE });
    await step({ scenes: [{ id: 'scene-1731', heading: 'INT. DINER - NIGHT', action: LINE }, { id: 'scene-1732', heading: 'EXT. DINER' }] });
    await step({ shotRows: [...p.shotRows!, shot('shot-1731-c', { order: 2, action: 'Rosie spills coffee' })] });
    const rows = () => p.shotRows!.map(s => ({ ...s }));
    let r = rows(); r[0] = { ...r[0], prompt: 'Rosie cry, neon umbrella' }; await step({ shotRows: r });
    r = rows(); r[0] = { ...r[0], action: 'Maya hums by the window' }; await step({ shotRows: r });
    r = rows(); r[0] = { ...r[0], imageHistory: [take1, take2] }; await step({ shotRows: r });
    r = rows(); r[0] = { ...r[0], activeImageVersion: 0 }; await step({ shotRows: r });
    r = rows(); r[0] = { ...r[0], imageHistory: [take1] }; await step({ shotRows: r });
    r = rows(); r[0] = { ...r[0], status: 'approved' }; await step({ shotRows: r });
    r = rows(); r[0] = { ...r[0], order: 1 }; r[1] = { ...r[1], order: 0 }; await step({ shotRows: r });
    await step({ shotRows: rows().filter(s => s.id !== 'shot-1731-c') });
    await step({ scenes: p.scenes!.filter(s => s.id !== 'scene-1732') });
    const rosie = { id: 'char-1731000000333', type: 'character', name: 'Rosie', description: 'Rosie hums by the rain-streaked window' };
    const auto = { id: 'auto-rosie', type: 'character', name: 'Rosie' };
    const named = { id: 'Rosie Alvarez', type: 'character', name: 'Rosie Alvarez' };
    await step({ bibleEntities: [rosie, auto, named] });
    await step({ bibleEntities: [{ ...rosie, description: 'Rosie waits with an umbrella' }, auto, named] });
    await step({ bibleEntities: [rosie, named] });
    await step({ binAssets: [{ id: 'asset-1731000000444', name: 'Rosie at the window.png', mediaKey: 'vault:rosie-window', contentHash: 'sha256:' + 'a'.repeat(64) }] });
    c.scriptChanged(PID, { conceptId: 0, lastModifiedAt: 2, lines: [{ text: 'INT. DINER - NIGHT' }, { text: LINE }] });
    await settle();
    const asked = await c.askedAd(PID, 'Make Rosie cry by the rain-streaked window');
    await runAsAd(async () => { c.aiReceived(PID, { channel: 'image', provider: 'fal', model: 'fal-ai/flux-pro', generationId: 'gen-Rosie-123' }); await settle(); }, asked);

    // ── Muybridge (the AD does part of it) ──
    const PROMPT = 'Maya waits in the rain by the diner window';
    type O = Record<string, unknown>;
    const clip = (id: string, o: O = {}): O => ({ id, assetId: 'asset-1001', type: 'video', startTime: 0, duration: 4, trimStart: 0, trimEnd: 0, speed: 1, trackIndex: 0, ...o });
    const seg = (id: string, o: O = {}) => ({ id, timelineId: 'timeline-1001', trackId: 'track-1001', start: 0, duration: 4, job: 'text-to-video', prompt: PROMPT, status: 'empty', ...o });
    let st = {
        takes: [{ path: 'vault:take-1', createdAt: 1731000000001 }] as O[],
        timelines: [{ id: 'timeline-1001', name: 'Rosie cut', tracks: [{ id: 'track-1001' }, { id: 'track-1002' }], clips: [clip('clip-1001')] }] as O[],
        segments: [seg('seg-1001')] as O[],
    };
    const cut = (): MuybridgeLike => ({ cut: { project: { assets: [{ id: 'asset-1001', name: 'Rosie.mp4', takes: st.takes }], timelines: st.timelines } }, segments: st.segments });
    const clips = () => (st.timelines[0].clips as O[]).map(x => ({ ...x }));
    const setClips = (cs: O[]) => { st = { ...st, timelines: [{ ...st.timelines[0], clips: cs }, ...st.timelines.slice(1)] }; };
    const mbStep = async (fn: () => void) => { fn(); c.muybridgeChanged(PID, cut(), true); await settle(); };
    c.muybridgeChanged(PID, cut(), false);
    await mbStep(() => { st = { ...st, timelines: [...st.timelines, { id: 'timeline-1002', name: 'Maya alt', tracks: [], clips: [] }] }; });
    await mbStep(() => { st = { ...st, timelines: st.timelines.slice(0, 1) }; });
    await runAsAd(() => mbStep(() => { st = { ...st, takes: [...st.takes, { path: 'vault:take-2', createdAt: 1731000000002, settings: { Model: 'LTX-2 Pro', Prompt: PROMPT } }] }; }));
    await mbStep(() => { const cs = clips(); cs[0].takeIndex = 1; setClips(cs); });
    await mbStep(() => { const cs = clips(); cs[0].duration = 2; setClips([...cs, clip('clip-1001-split-1731', { startTime: 2, duration: 2, takeIndex: 1 })]); });
    await mbStep(() => setClips([...clips(), clip('clip-2002', { startTime: 10 })]));
    await mbStep(() => setClips(clips().filter(x => x.id !== 'clip-2002')));
    await mbStep(() => { const cs = clips(); cs[0].speed = 2; setClips(cs); });
    await mbStep(() => { const cs = clips(); cs[0].trimStart = 0.5; setClips(cs); });
    await mbStep(() => { const cs = clips(); cs[0].trackIndex = 1; setClips(cs); });
    await mbStep(() => { st = { ...st, segments: [...st.segments, seg('seg-2002', { prompt: 'Rosie under the neon umbrella' })] }; });
    await mbStep(() => { st = { ...st, segments: st.segments.map(s => (s.id === 'seg-2002' ? { ...s, prompt: 'Rosie cry, coffee' } : s)) }; });
    await mbStep(() => { st = { ...st, segments: st.segments.map(s => (s.id === 'seg-2002' ? { ...s, duration: 6 } : s)) }; });
    await mbStep(() => { st = { ...st, segments: st.segments.filter(s => s.id !== 'seg-2002') }; });

    // ── Finish: export (same input as export-door / record-files) + the creator's claim ──
    await k.record(PID, { type: 'finish.exported', w: 'big', refs: [{ role: 'file', content: { kind: 'hash', value: 'sha256:' + 'b'.repeat(64) } }] });
    await k.record(PID, { type: 'finish.exported', w: 'big', refs: [{ role: 'project', id: PID, content: { kind: 'text', value: JSON.stringify(p) } }] });
    await k.claim(PID, 'Rosie Alvarez', 'Maya Waits');
    return k;
}

async function sent(k: RecordKeeper): Promise<Record<string, unknown>[]> {
    const f = vi.fn(async (_u: string, init: RequestInit) => {
        const items = JSON.parse(init.body as string).items as { chain: string; seq: number; hash: string }[];
        return new Response(JSON.stringify({ ok: true, receipts: items.map(i => ({ ...i, receivedAt: 'x' })), conflicts: [] }), { status: 200 });
    });
    await sendOutbox({ keeper: k, token: async () => 't', fetch: f as never, bell: () => {} });
    return JSON.parse((f.mock.calls[0][1] as RequestInit).body as string).items;
}

describe('the step list (what leaves the device)', () => {
    it('every step type → a words-free row the database accepts', async () => {
        const k = await recordEverything();
        expect(bells).toEqual([]);
        const box = await k.outbox(500);
        const items = await sent(k);
        expect(items).toHaveLength(box.length);
        expect(new Set(items.map(i => i.step))).toEqual(new Set(ALL_TYPES));

        const json = JSON.stringify(items);
        for (const w of WORDS) expect(json.toLowerCase(), w).not.toContain(w.toLowerCase());
        for (const i of items) {
            expect(Object.keys(i).sort()).toEqual(['by_actor', 'chain', 'device_at', 'hash', 'model', 'projectId', 'provider', 'seq', 'step', 'step_refs']);
            expect(db024(i as unknown as StepRow), String(i.step)).toBe(true);
            for (const r of (i.step_refs as object[] | null) ?? []) expect(Object.keys(r).sort()).toEqual(['id', 'role']);
        }
        // no content fingerprint ('c') ever leaves
        const cs = box.flatMap(b => b.entry!.refs.map(r => r.c).filter(Boolean)) as string[];
        expect(cs.length).toBeGreaterThan(20);
        for (const c of cs) expect(json).not.toContain(c);
        // device time = the entry's own time
        for (const b of box) expect(items.find(i => i.chain === b.chain && i.seq === b.seq)!.device_at).toBe(b.entry!.at);
    });

    it("the AD's steps say 'ad'; AI steps carry maker + model", async () => {
        const items = await sent(await recordEverything());
        const of = (s: string) => items.filter(i => i.step === s);
        expect(of('ai.received')[0]).toMatchObject({ by_actor: 'ad', provider: 'fal', model: 'fal-ai/flux-pro', step_refs: null });
        expect(of('muybridge.take_added')[0]).toMatchObject({ by_actor: 'ad', provider: 'LTX-2 Pro', model: 'LTX-2 Pro',
            step_refs: [{ role: 'media', id: 'asset-1001' }, { role: 'take', id: 'asset-1001@1731000000002' }] });
        expect(of('visualize.take_added')[0]).toMatchObject({ by_actor: 'you', provider: 'fal', model: 'FLUX.2 [pro]',
            step_refs: [{ role: 'shot', id: 'shot-1731-a' }, { role: 'take', id: 'shot-1731-a#1731000000222' }] });
        expect(of('muybridge.clip_split')[0]).toMatchObject({ by_actor: 'you', step_refs: [{ role: 'clip', id: 'clip-1001' }, { role: 'clip', id: 'clip-1001-split-1731' }] });
        expect(of('direct.prompt_changed')[0]).toMatchObject({ provider: null, model: null, step_refs: [{ role: 'shot', id: 'shot-1731-a' }] });
    });

    it('a name-like id never leaves (auto-<name> Bible ids, words as ids)', async () => {
        const items = await sent(await recordEverything());
        const bible = items.filter(i => String(i.step).startsWith('bible.')).map(i => i.step_refs);
        expect(bible).toContainEqual([{ role: 'character', id: 'char-1731000000333' }]);
        expect(JSON.stringify(bible)).not.toMatch(/auto-|Rosie/);
        expect(items.filter(i => i.step === 'bible.added').map(i => i.step_refs)).toEqual([[{ role: 'character', id: 'char-1731000000333' }], null, null]);
    });

    it('stepRowOf: only role+id, rules for every field', () => {
        const e: Entry = { v: 'authorship/v1', chain: 'x', seq: 3, prev: null, type: 'muybridge.clip_moved', w: 'edit', by: 'ad', at: '2026-11-10T18:00:00.000Z', account: 'sb:u',
            refs: [{ role: 'clip', id: 'clip-1', c: 'sha256:' + 'c'.repeat(64) }, { role: 'shot', c: 'sha256:' + 'd'.repeat(64) }, { role: 'Shot Name', id: 'shot-1' },
                { role: 'shot', id: 'Maya waits 2' }, { role: 'shot', id: 'rosie' }, ...Array.from({ length: 20 }, (_, n) => ({ role: 'clip', id: `clip-${n}` }))],
            provider: { name: 'fal', model: 'a, prose! model', gen: null, bridge: null }, cause: null, t: null };
        const r = stepRowOf(e);
        expect(r).toMatchObject({ step: 'muybridge.clip_moved', by_actor: 'ad', device_at: e.at, provider: 'fal', model: null });
        expect(r.step_refs).toHaveLength(16);
        expect(r.step_refs![0]).toEqual({ role: 'clip', id: 'clip-1' });
        expect(stepRowOf({ ...e, type: 'visualize.shot2_added', refs: [], provider: null })).toMatchObject({ step: null, step_refs: null, provider: null });
        expect(cleanStepRow({ step: 'x.y', by_actor: 'robot', device_at: 'yesterday', step_refs: [{ role: 7, id: 'clip-1' }] }))
            .toEqual({ step: 'x.y', by_actor: null, device_at: null, step_refs: null, provider: null, model: null });
    });
});
