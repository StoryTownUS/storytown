/* One record step 1: Muybridge editing (cuts, trims, moves, takes, tool runs, shot cards) in the authorship record.
   Its own diff (Muybridge saves don't move project.updatedAt), its own load rule, by id, by:'ad' for AD edits. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
const repo = vi.hoisted(() => ({ saveProject: vi.fn(async () => {}) }));
vi.mock('@/lib/repository', async (orig) => ({ ...(await orig<object>()), getRepository: () => repo }));

import { Capture, GROUP_PAUSE_MS, type MuybridgeLike } from '@/lib/authorship/app/capture';
import type { RecordInput } from '@/lib/authorship/app/keeper';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { verifyRecord } from '@/lib/authorship';
import { beginADWork, endADWork, beforeADWorkEnds, isADWorking } from '@/lib/assistant-director/ad-recorder';
import { useProjectStore, syncMuybridgeCut, isOwnMuybridgeWrite } from '@/stores/project-store';
import * as editorActions from '@/vendor/ltx-editor/frontend/views/editor/editor-actions';
import { createInitialEditorState, type EditorState } from '@/vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@/vendor/ltx-editor/frontend/views/editor/video-editor-utils';

const ROOT = join(__dirname, '..', '..');
let t = 1_000_000;
let out: { pid: string; input: RecordInput }[] = [];
const cap = (record?: (pid: string, input: RecordInput) => Promise<{ seq: number } | null>) => new Capture({
    record: record ?? (async (pid, input) => { out.push({ pid, input }); return { seq: out.length }; }),
    now: () => t, actor: () => (isADWorking() ? 'ad' : 'you'),
});
const types = () => out.map(o => o.input.type);

type Clip = Record<string, unknown>;
const clip = (id: string, o: Clip = {}): Clip => ({ id, assetId: 'a1', type: 'video', startTime: 0, duration: 4, trimStart: 0, trimEnd: 0, speed: 1, trackIndex: 0, asset: null, ...o });
const take = (createdAt: number, extra: Clip = {}) => ({ path: `vault:take-${createdAt}`, createdAt, ...extra });
const PROMPT = 'Maya waits in the rain by the diner window';
const seg = (id: string, o: Clip = {}) => ({ id, timelineId: 'tl-1', trackId: 'track-v1', start: 0, duration: 4, job: 'text-to-video', prompt: PROMPT, status: 'empty', createdAt: 1, updatedAt: 1, ...o });
/** A cut like ltx-persist's Saved. A fresh object each call = a new save. */
const mb = (clips: Clip[], o: { assets?: Clip[]; timelines?: Clip[]; segments?: Clip[]; tracks?: Clip[] } = {}): MuybridgeLike => ({
    cut: {
        savedAt: t,
        project: {
            assets: o.assets ?? [{ id: 'a1', takes: [take(1)], activeTakeIndex: 0 }],
            timelines: o.timelines ?? [{ id: 'tl-1', name: 'Timeline', tracks: o.tracks ?? [{ id: 'track-v1' }, { id: 'track-v2' }], clips }],
        },
    },
    segments: o.segments ?? [],
});
const opened = (c: Capture, m: MuybridgeLike) => { c.muybridgeChanged('p1', m, false); };

beforeEach(() => { out = []; t = 1_000_000; });

describe('Muybridge in the authorship record · load rule', () => {
    it('opening Muybridge, a project switch, a cloud restore and the editor-open event record NOTHING', () => {
        const c = cap();
        opened(c, mb([clip('c1')]));                               // first sight
        c.muybridgeChanged('p1', mb([clip('c1', { startTime: 9 })]), false); // a cloud pull replaced the cut
        c.muybridgeOpened('p1', mb([clip('c1', { startTime: 20 }), clip('c2')]), undefined); // editor opened (local newer)
        c.muybridgeChanged('p2', mb([clip('x')]), true);            // switched project
        c.muybridgeChanged('p1', mb([clip('c1', { startTime: 20 }), clip('c2')]), true); // back: first sight again
        c.flush(true);
        expect(out).toEqual([]);
    });

    it("the editor's first save after opening = what it opened → nothing; an own edit after it → one entry", () => {
        const c = cap();
        const project = mb([clip('c1')]);
        opened(c, project);
        c.muybridgeOpened('p1', mb([clip('c1', { startTime: 2 })]), project); // editor opened a newer local cut
        c.muybridgeChanged('p1', project, false);                   // the same project copy again → no-op
        c.muybridgeChanged('p1', mb([clip('c1', { startTime: 2 })]), true); // heartbeat save of the opened cut
        c.flush(true);
        expect(out).toEqual([]);
        c.muybridgeChanged('p1', mb([clip('c1', { startTime: 5 })]), true);
        c.flush(true);
        expect(types()).toEqual(['muybridge.clip_moved']);
    });

    it('the opened copy holds resolved URLs, the saved cut stripped paths — same takes, records NOTHING (live bug)', () => {
        const c = cap();
        opened(c, mb([clip('c1')]));
        c.muybridgeOpened('p1', mb([clip('c1')], { assets: [{ id: 'a1', takes: [take(1, { path: 'https://x/proxy-media?url=abc' })], activeTakeIndex: 0 }] }), undefined);
        c.muybridgeChanged('p1', mb([clip('c1')], { assets: [{ id: 'a1', takes: [take(1, { path: '' })], activeTakeIndex: 0 }] }), true);
        c.flush(true);
        expect(out).toEqual([]);
    });

    it('trap 1: syncMuybridgeCut does not move updatedAt — the own-write marker still names it the creator\'s edit', () => {
        useProjectStore.getState().newProject('Mb');
        useProjectStore.setState(s => ({ project: s.project ? { ...s.project, id: 'p1' } : s.project }));
        const before = useProjectStore.getState().project!.updatedAt;
        syncMuybridgeCut('p1', { cut: { savedAt: 5, project: { timelines: [] } } });
        const p = useProjectStore.getState().project!;
        expect(p.updatedAt).toBe(before); // projectChanged alone would call this housekeeping
        expect(isOwnMuybridgeWrite(p.muybridgeCut)).toBe(true);
        expect(isOwnMuybridgeWrite(JSON.parse(JSON.stringify(p.muybridgeCut)))).toBe(false); // a cloud copy
        expect(isOwnMuybridgeWrite(undefined)).toBe(false);
    });
});

describe('Muybridge in the authorship record · each step = exactly one right entry', () => {
    const run = (from: MuybridgeLike, to: MuybridgeLike) => {
        out = [];
        const c = cap();
        opened(c, from);
        c.muybridgeChanged('p1', to, true);
        c.flush(true);
        return out;
    };

    it('clip added / removed (at once), ref = clip id + fingerprint of asset+take', () => {
        expect(run(mb([clip('c1')]), mb([clip('c1'), clip('c2', { startTime: 10, assetId: 'a1' })])).map(o => o.input)).toEqual([
            expect.objectContaining({ type: 'muybridge.clip_added', w: 'edit', refs: [{ role: 'clip', id: 'c2', content: { kind: 'text', value: 'a1|a1@1' } }] }),
        ]);
        expect(run(mb([clip('c1'), clip('c2', { startTime: 10 })]), mb([clip('c1')])).map(o => [o.input.type, o.input.refs?.[0].id])).toEqual([['muybridge.clip_removed', 'c2']]);
    });

    it('a split is told apart from a plain add', () => {
        const r = run(mb([clip('c1', { duration: 6 })]), mb([clip('c1', { duration: 2, trimEnd: 4 }), clip('c9', { startTime: 2, duration: 4, trimStart: 2 })]));
        expect(r.map(o => o.input.type)).toEqual(['muybridge.clip_split']);
        expect(r[0].input.refs?.map(x => x.id)).toEqual(['c1', 'c9']);
        // Same media dropped elsewhere = an add.
        expect(run(mb([clip('c1', { duration: 6 })]), mb([clip('c1', { duration: 6 }), clip('c9', { startTime: 20 })])).map(o => o.input.type)).toEqual(['muybridge.clip_added']);
    });

    it('moved (start or track — the track BY ID, not trackIndex)', () => {
        expect(run(mb([clip('c1')]), mb([clip('c1', { startTime: 3 })])).map(o => o.input.type)).toEqual(['muybridge.clip_moved']);
        expect(run(mb([clip('c1')]), mb([clip('c1', { trackIndex: 1 })])).map(o => o.input.type)).toEqual(['muybridge.clip_moved']);
        // A track inserted above: trackIndex shifts, the track id stays → not a move.
        expect(run(mb([clip('c1')]), mb([clip('c1', { trackIndex: 1 })], { tracks: [{ id: 'track-new' }, { id: 'track-v1' }] }))).toEqual([]);
    });

    it('clip-move: a CUT + PASTE (the editor\'s own actions) records as a MOVE of the SAME clip id, not remove + add', () => {
        const model = { assets: [{ id: 'a1', type: 'video', path: 'vault:take-1', takes: [take(1)], activeTakeIndex: 0 }], bins: {},
            timelines: [{ id: 'tl-1', name: 'Timeline', createdAt: 0, tracks: [{ id: 'track-v1', kind: 'video' }, { id: 'track-v2', kind: 'video' }], clips: [clip('c1')], subtitles: [] }],
            activeTimelineId: 'tl-1' } as unknown as EditorState['editorModel'];
        let st = createInitialEditorState(model, { ...DEFAULT_LAYOUT });
        st = editorActions.setSelectedClipIds(st, new Set(['c1']));
        st = editorActions.pasteSelection(editorActions.cutSelection(st), 10);
        const after = st.editorModel.timelines[0].clips as unknown as Clip[];
        const r = run(mb([clip('c1')]), mb(after));
        expect(r.map(o => [o.input.type, o.input.refs?.[0].id])).toEqual([['muybridge.clip_moved', 'c1']]);
    });

    it('trimmed (in, out, length) — a left-edge trim is a trim, not a move', () => {
        expect(run(mb([clip('c1')]), mb([clip('c1', { trimEnd: 1, duration: 3 })])).map(o => o.input.type)).toEqual(['muybridge.clip_trimmed']);
        expect(run(mb([clip('c1')]), mb([clip('c1', { startTime: 1, trimStart: 1, duration: 3 })])).map(o => o.input.type)).toEqual(['muybridge.clip_trimmed']);
    });

    it('changed (speed, volume, colour, effects…) — speed is not also a trim; live flags are skipped', () => {
        expect(run(mb([clip('c1')]), mb([clip('c1', { speed: 2, duration: 2 })])).map(o => o.input.type)).toEqual(['muybridge.clip_changed']);
        expect(run(mb([clip('c1')]), mb([clip('c1', { volume: 40, colorCorrection: { exposure: 1 } })])).map(o => o.input.type)).toEqual(['muybridge.clip_changed']);
        expect(run(mb([clip('c1')]), mb([clip('c1', { isRegenerating: true, linkedClipIds: ['c7'] })]))).toEqual([]);
        // Default values written out vs left off = the same clip.
        expect(run(mb([clip('c1')]), mb([clip('c1', { volume: 100, muted: false, opacity: 100 })]))).toEqual([]);
    });

    it('take added (a tool run / re-make, with its engine) and take chosen (big) — takes by their own identity', () => {
        const two = [{ id: 'a1', takes: [take(1), take(2, { settings: { Model: 'Topaz Upscale', Prompt: PROMPT } })], activeTakeIndex: 0 }];
        const r = run(mb([clip('c1', { takeIndex: 0 })]), mb([clip('c1', { takeIndex: 1 })], { assets: two }));
        expect(r.map(o => o.input.type)).toEqual(['muybridge.take_added']); // landing on the new take is part of the run
        expect(r[0].input.provider).toEqual({ name: 'Topaz Upscale', model: 'Topaz Upscale' });
        expect(r[0].input.refs?.[1]).toMatchObject({ role: 'take', id: 'a1@2' });
        const pick = run(mb([clip('c1', { takeIndex: 1 })], { assets: two }), mb([clip('c1', { takeIndex: 0 })], { assets: two }));
        expect(pick.map(o => [o.input.type, o.input.w, o.input.refs?.[1].id])).toEqual([['muybridge.take_chosen', 'big', 'a1@1']]);
        // A take removed from the front shifts takeIndex; the clip still shows the same take → nothing.
        const three = [{ id: 'a1', takes: [take(1), take(2), take(3)] }];
        const twoLeft = [{ id: 'a1', takes: [take(2), take(3)] }];
        expect(run(mb([clip('c1', { takeIndex: 2 })], { assets: three }), mb([clip('c1', { takeIndex: 1 })], { assets: twoLeft }))).toEqual([]);
    });

    it('timeline added / removed (its clips are part of it, not separate entries)', () => {
        const two = mb([], { timelines: [{ id: 'tl-1', tracks: [], clips: [] }, { id: 'tl-2', tracks: [], clips: [clip('k1')] }] });
        expect(run(mb([]), two).map(o => [o.input.type, o.input.refs?.[0].id])).toEqual([['muybridge.timeline_added', 'tl-2']]);
        expect(run(two, mb([])).map(o => [o.input.type, o.input.refs?.[0].id])).toEqual([['muybridge.timeline_removed', 'tl-2']]);
    });

    it('shot cards: added / removed / prompt (choice) / changed (engine pick, job, length); following its clip is not a change', () => {
        expect(run(mb([]), mb([], { segments: [seg('s1')] })).map(o => o.input.type)).toEqual(['muybridge.shot_added']);
        expect(run(mb([], { segments: [seg('s1')] }), mb([])).map(o => o.input.type)).toEqual(['muybridge.shot_removed']);
        const p = run(mb([], { segments: [seg('s1')] }), mb([], { segments: [seg('s1', { prompt: 'wide on the diner' })] }));
        expect(p.map(o => [o.input.type, o.input.w])).toEqual([['muybridge.shot_prompt_changed', 'choice']]);
        expect(run(mb([], { segments: [seg('s1')] }), mb([], { segments: [seg('s1', { modelPick: 'fal|kling' })] })).map(o => o.input.type)).toEqual(['muybridge.shot_changed']);
        expect(run(mb([], { segments: [seg('s1')] }), mb([], { segments: [seg('s1', { duration: 8 })] })).map(o => o.input.type)).toEqual(['muybridge.shot_changed']);
        // On the timeline (has a clip): start/length follow the clip; status/versions/updatedAt change by themselves.
        const on = seg('s1', { clipId: 'c1' });
        expect(run(mb([], { segments: [on] }), mb([], { segments: [{ ...on, start: 9, duration: 2, status: 'done', updatedAt: 99, versions: [{ id: 'v' }] }] }))).toEqual([]);
        // The card getting its first clip is not a decision either.
        expect(run(mb([], { segments: [seg('s1')] }), mb([], { segments: [on] }))).toEqual([]);
    });

    it('small trims within 60 s → ONE grouped entry', () => {
        const c = cap();
        opened(c, mb([clip('c1')]));
        for (let i = 1; i <= 6; i++) { t += 2000; c.muybridgeChanged('p1', mb([clip('c1', { trimEnd: i * 0.1, duration: 4 - i * 0.1 })]), true); }
        c.flush();
        expect(out).toEqual([]);
        t += GROUP_PAUSE_MS;
        c.flush();
        expect(types()).toEqual(['muybridge.clip_trimmed']);
    });
});

describe("Muybridge in the authorship record · by:'ad' for a debounced editor save", () => {
    it("the AD's trim is saved before its work ends → entry by 'ad'; the user's next trim → 'you'", () => {
        const c = cap();
        opened(c, mb([clip('c1')]));
        // The editor holds the AD's change; its own save would land 500 ms later (after endADWork).
        let editor = mb([clip('c1')]);
        const off = beforeADWorkEnds(() => c.muybridgeChanged('p1', editor, true)); // = MuybridgeAutosave flush(true) → syncMuybridgeCut → runDiff
        beginADWork();
        editor = mb([clip('c1', { trimEnd: 1, duration: 3 })]);
        endADWork();
        off();
        c.muybridgeChanged('p1', editor, true); // the editor's late debounced save: same cut → nothing more
        t += 1000;
        c.muybridgeChanged('p1', mb([clip('c1', { trimEnd: 2, duration: 2 })]), true);
        c.flush(true);
        expect(out.map(o => [o.input.type, o.input.by])).toEqual([['muybridge.clip_trimmed', 'ad'], ['muybridge.clip_trimmed', 'you']]);
    });

    it('a failing pre-end save never blocks the AD from finishing', () => {
        const off = beforeADWorkEnds(() => { throw new Error('boom'); });
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        beginADWork();
        endADWork();
        off();
        expect(isADWorking()).toBe(false);
        expect(err).toHaveBeenCalled();
        err.mockRestore();
    });
});

describe('Muybridge in the authorship record · the real record', () => {
    beforeEach(() => {
        _closeAllForTests();
        (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    });

    it('fingerprints only (no prompt words), and the record still verifies with the open checker', async () => {
        const subtle = webcrypto.subtle as unknown as SubtleCrypto;
        const k = new RecordKeeper({ userId: 'user-a', now: () => new Date(Date.UTC(2026, 10, 9, 12)), subtle, bell: () => {} });
        const writes: Promise<unknown>[] = [];
        const c = cap((pid, input) => { const p = k.record(pid, input); writes.push(p); return p; });
        const two = [{ id: 'a1', takes: [take(1), take(2, { settings: { Model: 'Topaz Upscale', Prompt: PROMPT } })] }];
        opened(c, mb([clip('c1')], { segments: [seg('s1')] }));
        c.muybridgeChanged('p1', mb([clip('c1'), clip('c2', { startTime: 4 })], { segments: [seg('s1'), seg('s2', { prompt: 'The diner sign flickers' })] }), true);
        c.muybridgeChanged('p1', mb([clip('c1', { trimEnd: 1, duration: 3, takeIndex: 1 }), clip('c2', { startTime: 4 })], { assets: two, segments: [seg('s1', { prompt: 'Maya turns to the door' }), seg('s2', { prompt: 'The diner sign flickers' })] }), true);
        c.flush(true);
        await Promise.all(writes);
        expect(await k.seal('p1', 'export')).not.toBeNull();
        const files = await k.files('p1');
        const all = JSON.stringify(files);
        for (const w of ['Maya', 'diner', 'rain', 'flickers', 'vault:take']) expect(all).not.toContain(w);
        const kinds = Object.entries(files).filter(([p]) => p.startsWith('chains/')).flatMap(([, f]) => f.trim().split('\n'))
            .map(l => (JSON.parse(l) as { type: string }).type).filter(x => x.startsWith('muybridge.'));
        expect(kinds.sort()).toEqual(['muybridge.clip_added', 'muybridge.clip_trimmed', 'muybridge.shot_added', 'muybridge.shot_prompt_changed', 'muybridge.take_added']);
        expect(verifyRecord(files).ok).toBe(true);

        const dir = mkdtempSync(join(tmpdir(), 'auth-mb-'));
        for (const [p, text] of Object.entries(files)) {
            mkdirSync(dirname(join(dir, 'authorship', p)), { recursive: true });
            writeFileSync(join(dir, 'authorship', p), text);
        }
        expect(execFileSync('node', [join(ROOT, 'tools/authorship-verify/cli.ts'), dir], { encoding: 'utf8' })).toMatch(/RECORD CHECKS OUT/);
    });
});
