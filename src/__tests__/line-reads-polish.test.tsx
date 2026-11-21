// @vitest-environment jsdom
/* LOCK (S24 polish, live 2026-11-16 "QTD Test 4" — the AD made Amanda's read of "Josh left me."):
   1. the line's control said "Reading…" after the AD's read had landed, until a reload (readsInFlight was a plain Set:
      the store re-rendered BEFORE its entry left, nothing re-rendered after) → it is reactive now.
   2. the ask card said "Read line tl-69325561d4c5 …" and the chat "id tl-69325561d4c5" → every voice tool's ask card
      and result text name the line by its speaker + words + numbers, never an id; the chat swaps a leftover line id.
   No paid call: the Studio Bridge's route() is mocked; the voice POST goes to the REAL /api/route-voice handler. */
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
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
        saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => undefined }));
// THE paid door, mocked + held: a read stays "in flight" until the test lets it go (or fails it).
const bridge = vi.hoisted(() => ({ gate: null as null | Promise<void>, fail: false, calls: 0 }));
vi.mock('@/lib/studio-bridge/routing', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge/routing')>()),
    route: async (_req: any, _keyBag: any, opts: any) => {
        bridge.calls++;
        if (bridge.gate) await bridge.gate;
        if (bridge.fail) throw new Error('the engine said no');
        return { provider: opts?.preferredProvider, outputUrl: `https://fal.media/read-${bridge.calls}.mp3`, cost: 0.01 };
    },
}));
vi.mock('@/lib/fetchAI', async (orig) => ({ ...(await orig<typeof import('@/lib/fetchAI')>()), recordUsageFromResponse: () => {} }));
const vault = vi.hoisted(() => new Map<string, Blob>());
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async (blob: Blob, meta: { mediaKey: string }) => { vault.set(meta.mediaKey, blob); return 'ba-x'; } }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<typeof import('@/lib/media-store')>()), getMedia: async (k: string) => vault.get(k) ?? null }));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NextRequest } from 'next/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, type BibleEntity, type Project, type TechLine } from '@/lib/schema';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { askFor } from '@/lib/assistant-director/ad-executor';
import { plainLineNames, plainNamesNow, primeBinNames } from '@/lib/assistant-director/ad-plain-names';
import { LineReadControl } from '@/components/coverage/LineReadControl';
import * as R from '@/lib/line-reads-run';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
R._setVoicePostForTests(async (body) => {
    const { POST } = await import('@/app/api/route-voice/route');
    const res = await POST(new NextRequest('http://localhost/api/route-voice', { method: 'POST', body: JSON.stringify({ ...body, providerKeys: { falKey: 'fal-test-key' } }), headers: { 'content-type': 'application/json' } }));
    return await res.json();
});
R._setTruthForTests(async () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-16' }));
vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' }))));

const IDS = /\b(tl|sr|auto)-[\w-]+/;
const LINE = 'tl-69325561d4c5';
const AMANDA = 'auto-amanda-7f3a';
const SCENE = 'sc-qtd4-0001';
const tl = (id: string, kind: TechLine['kind'], text: string, speaker?: string): TechLine => ({ id, kind, text, ...(speaker ? { speaker } : {}), sourceLineIds: [], presence: {} });

function seed() {
    const p: Project = createProject('QTD Test 4');
    const sc = createScene('INT. APARTMENT - NIGHT', 0); sc.id = SCENE;
    sc.techLines = [...Array.from({ length: 8 }, (_, i) => tl(`tl-0000000000a${i}`, 'action', `Beat ${i + 1}.`)), tl(LINE, 'dialogue', '(quietly) Josh left me.', AMANDA)];
    p.scenes = [sc];
    p.bibleEntities = [{ id: AMANDA, type: 'character', name: 'Amanda', description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, voice: { id: 'Rachel' } } as BibleEntity];
    useProjectStore.setState({ project: p } as never);
    useScreenplayStore.setState({ document: { lines: [{ id: 'h1', type: 'scene-heading', text: 'INT. APARTMENT - NIGHT' }] } } as never);
}
const tool = (k: string) => getADTool(k)!;
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const label = (el: HTMLElement) => el.querySelector('[data-line-read]')!.textContent;

beforeEach(() => { vault.clear(); bridge.gate = null; bridge.fail = false; bridge.calls = 0; seed(); });

describe('bug 1 — the line\'s control follows a read the AD started (no reload)', () => {
    async function mount() {
        const el = document.createElement('div');
        document.body.appendChild(el);
        const line = useProjectStore.getState().project!.scenes[0].techLines!.find((t) => t.id === LINE)!;
        await act(async () => { createRoot(el).render(<LineReadControl line={line} />); });
        return el;
    }
    it('"Reading…" while the AD\'s read runs, "Read" the moment it lands', async () => {
        const el = await mount();
        expect(label(el)).toBe('Read');
        let release!: () => void;
        bridge.gate = new Promise((r) => { release = r; });
        const running = tool('makeLineRead').run({ line: LINE, speaker: 'Amanda' });
        await flush();
        expect(label(el)).toBe('Reading…');
        release();
        const res = await running;
        expect(res.ok, res.message).toBe(true);
        await flush();
        expect(label(el)).toBe('Read');
        expect(el.querySelectorAll('[data-read]')).toHaveLength(1);
    });
    it('a failed read also goes back to "Read"', async () => {
        const el = await mount();
        let release!: () => void;
        bridge.gate = new Promise((r) => { release = r; });
        bridge.fail = true;
        const running = tool('makeLineRead').run({ line: LINE, speaker: 'Amanda' });
        await flush();
        expect(label(el)).toBe('Reading…');
        release();
        expect((await running).ok).toBe(false);
        await flush();
        expect(label(el)).toBe('Read');
    });
});

describe('bug 2 — the director reads names, never ids', () => {
    it('the makeLineRead ask card names the line by speaker, words, scene + line number, voice — no id, no price', async () => {
        for (const args of [{ line: LINE, speaker: 'Amanda' }, { line: '9', scene: '1', words: 'Josh left me' }]) {
            const est = await estimateADJobAsync(tool('makeLineRead'), args);
            expect(est.noRun).toBeUndefined();
            const ask = askFor(tool('makeLineRead'), args);
            expect(ask).toBe('Read Amanda\'s line "Josh left me." (scene 1, line 9) in Rachel\'s voice — a new take?');
        }
        // with no estimate first (a fresh args object), the store still names it
        expect(askFor(tool('makeLineRead'), { line: LINE, speaker: 'Amanda', x: 1 })).toMatch(/^Read Amanda's line "Josh left me\." \(.+, line 9\) in Rachel's voice — a new take\?$/);
    });
    it('the button confirm says the same words and the engine line, no price', async () => {
        const asks: { title: string; message: string }[] = [];
        await R.makeLineRead(LINE, async (q) => { asks.push(q); return false; });
        expect(asks[0].title).toBe('Read Amanda\'s line "Josh left me." (scene 1, line 9) in Rachel\'s voice — a new take?');
        expect(asks[0].message).toMatch(/characters/);
        expect(`${asks[0].title} ${asks[0].message}`).not.toMatch(/\$|USD|price/i);
    });
    it('every voice tool\'s ask card and result text carry no id', async () => {
        const asks: string[] = [];
        for (const [k, args] of [['previewVoice', { character: AMANDA }], ['makeLineRead', { line: LINE, speaker: 'Amanda' }], ['makeSceneReads', { scene: SCENE }]] as const) {
            await estimateADJobAsync(tool(k), args);
            asks.push(askFor(tool(k), args));
        }
        expect(asks[0]).toContain('Amanda');
        expect(asks[2]).toContain('scene 1');
        const results = [
            await tool('pickCharacterVoice').run({ character: AMANDA, voice: 'Rachel' }),
            await tool('previewVoice').run({ character: AMANDA }),
            await tool('makeLineRead').run({ line: LINE, speaker: 'Amanda' }),
        ];
        const read = results[2].data as { readId: string };
        results.push(await tool('pickLineRead').run({ take: read.readId }));
        const scene = await tool('makeSceneReads').run({ scene: SCENE });
        for (let i = 0; i < 50 && R.readsInFlight.has(LINE); i++) await flush(); // the scene's reads run in the background
        expect(R.readsInFlight.has(LINE)).toBe(false);
        results.push(scene);
        for (const r of results) expect(r.ok, r.message).toBe(true);
        expect(results[2].message).toContain('Amanda\'s line "Josh left me." (scene 1, line 9)');
        for (const t of [...asks, ...results.map((r) => r.message)]) expect(t).not.toMatch(IDS);
    });
    it('a line id the AD writes in the chat is shown as the line\'s words', async () => {
        expect(plainLineNames(`Done — id ${LINE}.`, () => 'Amanda\'s line "Josh left me." (scene 1, line 9)')).toBe('Done — Amanda\'s line "Josh left me." (scene 1, line 9).');
        expect(plainLineNames(`Read Amanda's line "Josh left me." (id ${LINE}).`, () => 'Amanda\'s line "Josh left me." (scene 1, line 9)')).toBe('Read Amanda\'s line "Josh left me.".');
        expect(plainLineNames('gone: line tl-99999999aaaa', () => null)).toBe('gone: a line');
        expect(plainLineNames('the timeline tl-1', () => 'x')).toBe('the timeline tl-1'); // a timeline id is not a line
        await primeBinNames();
        expect(plainNamesNow(`I made the read of line ${LINE}.`)).not.toMatch(IDS); // at once: the heading
        await vi.waitFor(() => expect(plainNamesNow(`I made the read of line ${LINE}.`)).toBe('I made the read of Amanda\'s line "Josh left me." (scene 1, line 9).'));
    });
});

/* LOCK (line-read guard, owner 2026-11-16, live QTD Test 4): the director asked for Teresa's "What happened? Are you okay?";
   the model passed the id of Amanda's "Josh left me." (used earlier) and the card offered THAT. The tool checks the
   director's words / speaker against the line: a mismatch is refused before the ask card (no call); no id → the line
   whose words + speaker match. The honesty check holds a reply quoting other words than the tool read (`wrong-line`). */
describe('the line the director named, or a plain refusal', () => {
    const TERESA = 'auto-teresa-1b2c';
    const T_LINE = 'tl-teresa000001';
    const TERESA_SAID = { words: 'What happened? Are you okay?', speaker: 'Teresa' };
    beforeEach(() => {
        const p = useProjectStore.getState().project!;
        p.scenes[0].techLines = [...p.scenes[0].techLines!, tl(T_LINE, 'dialogue', 'What happened? Are you okay?', TERESA)];
        p.bibleEntities = [...p.bibleEntities, { id: TERESA, type: 'character', name: 'Teresa', description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, voice: { id: 'Aria' } } as BibleEntity];
        useProjectStore.setState({ project: { ...p } } as never);
    });
    it('Teresa\'s words + Amanda\'s line id → a plain refusal, no ask card, no call', async () => {
        const args = { line: LINE, scene: '1', ...TERESA_SAID };
        const est = await estimateADJobAsync(tool('makeLineRead'), args);
        expect(est.noRun).toBe('That line is Amanda\'s "Josh left me." — you asked for Teresa\'s "What happened? Are you okay?". Which one?');
        const res = await tool('makeLineRead').run(args);
        expect(res).toMatchObject({ ok: false, message: est.noRun });
        expect(bridge.calls).toBe(0);
        // the words alone or the speaker alone also refuse
        expect((await tool('makeLineRead').run({ line: LINE, speaker: 'Teresa' })).message).toMatch(/^That line is Amanda's "Josh left me\." — you asked for Teresa's line\. Which one\?$/);
        expect((await tool('makeLineRead').run({ line: LINE, words: 'are you okay' })).ok).toBe(false);
        // no words and no speaker → asked for them, nothing made
        expect((await tool('makeLineRead').run({ line: LINE })).message).toMatch(/pass `words`/);
        expect(bridge.calls).toBe(0);
    });
    it('Teresa\'s words + no id → Teresa\'s line (by its id)', async () => {
        for (const args of [{ scene: '1', ...TERESA_SAID }, { ...TERESA_SAID }, { line: 'tl-gone', words: 'what happened, are you OKAY' }]) {
            const est = await estimateADJobAsync(tool('makeLineRead'), args);
            expect(est.noRun).toBeUndefined();
            expect(askFor(tool('makeLineRead'), args)).toBe('Read Teresa\'s line "What happened? Are you okay?" (scene 1, line 10) in Aria\'s voice — a new take?');
        }
        const res = await tool('makeLineRead').run({ scene: '1', ...TERESA_SAID });
        expect(res.ok, res.message).toBe(true);
        expect((res.data as { techLineId: string }).techLineId).toBe(T_LINE);
    });
    it('matching words + id → the normal ask; a 3-word piece is enough', async () => {
        for (const args of [{ line: T_LINE, ...TERESA_SAID }, { line: '10', scene: '1', words: '“are you okay”', speaker: 'TERESA' }]) {
            expect((await estimateADJobAsync(tool('makeLineRead'), args)).noRun).toBeUndefined();
            expect(askFor(tool('makeLineRead'), args)).toMatch(/^Read Teresa's line "What happened\? Are you okay\?"/);
        }
        expect((await estimateADJobAsync(tool('makeLineRead'), { line: T_LINE, words: 'okay' })).noRun).toMatch(/^That line is Teresa's/); // 1 word ≠ a clear piece
    });
    it('pickLineRead refuses a take of another line than the one named', async () => {
        const made = await tool('makeLineRead').run({ line: LINE, speaker: 'Amanda' });
        const take = (made.data as { readId: string }).readId;
        expect(await tool('pickLineRead').run({ take, ...TERESA_SAID })).toMatchObject({ ok: false, message: expect.stringMatching(/^That line is Amanda's/) });
        expect((await tool('pickLineRead').run({ take, words: 'Josh left me.' })).ok).toBe(true);
    });
    it('the honesty check holds a reply quoting a line the tool did not read (wrong-line)', async () => {
        const { checkReply } = await import('@/lib/assistant-director/ad-honesty');
        const receipts = [{ tool: 'makeLineRead', ok: true, message: 'Read made: Amanda\'s line "Josh left me." (scene 1, line 9) in Rachel (Eleven v3) — take 1 of the line.' }];
        expect(checkReply('Done — I read Teresa\'s line "What happened? Are you okay?" in Aria\'s voice.', receipts)).toMatchObject({ ok: false, kind: 'wrong-line' });
        expect(checkReply('Done — I read Amanda\'s line "Josh left me." in Rachel\'s voice.', receipts)).toMatchObject({ ok: true });
    });
});
