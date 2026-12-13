/* FINISH THE FILM lock (owner GO 2026-11-23): ONE action puts the SAME finishing chain on every V1 shot and runs it as
   ONE batch into a SECOND timeline "<cut> — Finished" (the editor's own duplicateTimeline); the cut is never touched;
   one card at a time; a failure is loud and the rest keeps going; ONE total = the sum of each engine's own estimate;
   the panel's Go and the AD's finishFilm are ONE function. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    planFinishFilm, runFinishFilm, v1ShotsInCutOrder, linkCopiedClips, makeFinishRecords, finishMarks, registerFinishFilmDoor,
    FINISH_CHAIN, type FinishFilmDeps, type FinishShot, type FinishStepPick, type FinishPlan, type FinishFilmDoor, type FinishLists,
} from '@/components/vpb/ltx/finish-film';
import { planToolCardForCard } from '@/components/vpb/ltx/tool-card-door';
import { FINISH_HANDLES } from '@/components/vpb/muybridge-connect';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import * as ea from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import { selectActiveTimeline } from '../vendor/ltx-editor/frontend/views/editor/editor-selectors';
import { finishFilm } from '@/lib/assistant-director/ad-finish-film-tool';
import { MUYBRIDGE_READ_BACKS } from '@/lib/assistant-director/ad-read-backs-muybridge';
import { MEDIA_CHECKED, SELF_CHECKED } from '@/lib/assistant-director/ad-change-check';

const E = (m: string) => ({ manifestId: m, modelId: `${m}-model` });
const shots: FinishShot[] = [
    { clipId: 'c1', segmentId: 's1', name: 'Shot 1', seconds: 4, width: 1280, height: 720, fileSeconds: 5 },
    { clipId: 'c2', segmentId: 's2', name: 'Shot 2', seconds: 3, width: 1280, height: 720, fileSeconds: 3 },
    { clipId: 'c3', segmentId: null, name: 'Imported', seconds: 2 },
];
/** The fake card's made file = the size it was asked for (a real engine that makes exactly it). */
const madeSize = (settings: unknown) => { const z = (settings ?? {}) as { width?: number; height?: number }; return z.width && z.height ? { w: z.width, h: z.height } : undefined; };
const steps = (on: Partial<Record<string, boolean>>): FinishStepPick[] =>
    [...FINISH_CHAIN].reverse().map((kind) => ({ kind, on: !!on[kind], engine: E(kind) }));

describe('the batch plan', () => {
    it('V1 video clips in cut order, linked to their shot BY clip id (never position)', () => {
        const tl = {
            tracks: [{ id: 'a', name: 'A1', kind: 'audio' }, { id: 'v', name: 'V1', kind: 'video' }],
            clips: [
                { id: 'late', type: 'video', trackIndex: 1, startTime: 9, duration: 2 },
                { id: 'early', type: 'video', trackIndex: 1, startTime: 0, duration: 4.04 },
                { id: 'snd', type: 'audio', trackIndex: 0, startTime: 0, duration: 9 },
            ],
        };
        const out = v1ShotsInCutOrder(tl, [{ id: 'seg-late', clipId: 'late' }, { id: 'seg-early', clipId: 'early' }], () => ({ width: 1280, height: 720, seconds: 5 }), (id) => `name ${id}`);
        expect(out.map((s) => [s.clipId, s.segmentId, s.name, s.seconds])).toEqual([['early', 'seg-early', 'name seg-early', 4], ['late', 'seg-late', 'name seg-late', 2]]);
    });

    it('chain order is fixed, skip rules hold, and the total = the sum of each engine\'s own estimate for the real size/length', () => {
        const calls: Array<{ job: string; settings: Record<string, unknown>; facts: Record<string, unknown> }> = [];
        const plan = planFinishFilm({
            timeline: { id: 'tl', name: 'Cut' }, shots, steps: steps({ upscale: true, decompress: true }), nodes: [], edges: [], aspect: '16:9',
            untick: ['c2'],
            price: (_e, job, settings, facts) => { calls.push({ job, settings, facts }); return job === 'decompress' ? 0.5 : 1.25; },
        });
        expect(plan.shots[0].steps.map((s) => s.kind)).toEqual(['decompress', 'upscale']); // owner order, whatever order picked
        expect(plan.shots[1].skip).toBe('skipped by you');
        expect(plan.shots[2].skip).toMatch(/no shot card/);
        expect(plan.totalUsd).toBe(1.75);
        expect(plan.runs).toBe(2);
        // Upscale is priced on the clip's real file length + size, at 3840 × 2160 (finishingSizes)
        // SOURCE-SIZE TRUTH: an engine with no maker rule on file (this fake one) = its size is confirmed after the first run
        expect(calls[1]).toEqual({ job: 'upscale-video', settings: { width: 3840, height: 2160, sizeAfterRun: true }, facts: { sourceWidth: 1280, sourceHeight: 720, durationSec: 5 } });
    });

    it('a step a card already finished on that shot is reused (no new charge); untick "skip" → a new paid run', () => {
        const nodes = [
            { id: 'segment-s1', type: 'segmentNode', data: {} },
            // F-1: made with exactly this engine + size + source clip (ranWith, written by the card's run)
            { id: 'up-old', type: 'upscaleNode', data: { resultMediaKey: 'mk-old', ranWith: { engine: 'upscale|upscale-model', settings: { width: 3840, height: 2160, sizeAfterRun: true }, sourceKey: 'clip-s1' } } },
        ];
        const edges = [{ source: 'segment-s1', target: 'up-old', targetHandle: FINISH_HANDLES.clipIn }];
        const base = { timeline: { id: 'tl', name: 'Cut' }, shots: shots.slice(0, 1), steps: steps({ upscale: true }), nodes, edges, price: () => 2, aspect: '16:9', clipKeyOfNode: (id: string) => (id === 'segment-s1' ? 'clip-s1' : undefined) };
        const skip = planFinishFilm(base);
        expect(skip.shots[0].steps[0].reuse).toEqual({ cardId: 'up-old', why: 'already finished' });
        expect(skip.totalUsd).toBe(0);
        const redo = planFinishFilm({ ...base, skipFinished: false });
        expect(redo.shots[0].steps[0].reuse).toBeUndefined();
        expect(redo.totalUsd).toBe(2);
    });

    it('an unpriced step is counted, never guessed', () => {
        const plan = planFinishFilm({ timeline: { id: 'tl', name: 'Cut' }, shots: shots.slice(0, 2), steps: steps({ upscale: true }), nodes: [], edges: [], price: () => null });
        expect(plan.unpriced).toBe(2);
        expect(plan.totalUsd).toBe(0);
    });
});

describe('a finishing card feeds the next card of the chain (the ONE adder, the drag\'s connect rule)', () => {
    it('Upscale wired from a Decompression card\'s clip out', () => {
        const r = planToolCardForCard('upscale', 'dec-1', [{ id: 'dec-1', type: 'decompressNode', position: { x: 0, y: 0 }, data: {} }]);
        expect(r.ok).toBe(true);
        if (r.ok) expect([r.edge.source, r.edge.sourceHandle, r.edge.targetHandle]).toEqual(['dec-1', FINISH_HANDLES.clipOut, FINISH_HANDLES.clipIn]);
    });
});

/* ─── a fake studio: the REAL editor actions on a real editor state; fake canvas cards ─── */
function studio(opts: { fail?: (clipId: string, kind: string) => string | null; pendingOnce?: boolean } = {}) {
    let st: EditorState = createInitialEditorState({
        assets: [], bins: {}, activeTimelineId: 'tl',
        timelines: [{ id: 'tl', name: 'Cut', createdAt: 0, subtitles: [], tracks: [{ id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' }],
            clips: ['c1', 'c2', 'c3'].map((id, i) => ({ id, assetId: `asset-${id}`, type: 'video', startTime: i * 4, duration: 4, trimStart: 0.5, trimEnd: 1, speed: 1, trackIndex: 0, asset: null })) }],
    } as unknown as EditorState['editorModel'], { ...DEFAULT_LAYOUT });
    const nodes: Array<{ id: string; type?: string; data: Record<string, unknown> }> = ['s1', 's2', 's3'].map((s) => ({ id: `segment-${s}`, type: 'segmentNode', data: {} }));
    const edges: Array<{ source: string; target: string; targetHandle: string }> = [];
    const log: string[] = [];
    let active = 0, maxActive = 0, n = 0;
    const store: Record<string, string> = {};
    const records = makeFinishRecords('p1', { get: (k) => store[k] ?? null, set: (k, v) => { store[k] = v; } });
    const add = (kind: string, from: string) => { const id = `${kind}-${++n}`; nodes.push({ id, type: `${kind}Node`, data: { versions: [] } }); edges.push({ source: from, target: id, targetHandle: FINISH_HANDLES.clipIn }); log.push(`add ${kind} ← ${from}`); return { ok: true as const, cardId: id }; };
    const clipOfCard = (cardId: string): string => { const e = edges.find((x) => x.target === cardId)!; return e.source.startsWith('segment-') ? `c${e.source.slice(-1)}` : clipOfCard(e.source); };
    const pendingSeen = new Set<string>();
    const deps: FinishFilmDeps = {
        editor: {
            activeTimeline: () => selectActiveTimeline(st) ?? null,
            timelineById: (id) => st.editorModel.timelines.find((t) => t.id === id) ?? null,
            duplicate: (id, name) => { st = ea.duplicateTimeline(st, id); const c = st.editorModel.activeTimelineId!; st = ea.renameTimeline(st, c, name); log.push('duplicate'); return c; },
            switchTo: (id) => { st = ea.switchActiveTimeline(st, id); },
        },
        cards: {
            getNodes: () => nodes, getEdges: () => edges,
            addToClip: (kind, clipId) => add(kind, `segment-s${clipId.slice(-1)}`),
            addToCard: (kind, cardId) => add(kind, cardId),
            pick: async (_k, cardId, engine, settings) => { Object.assign(nodes.find((x) => x.id === cardId)!.data, { engine, settings }); return { ok: true }; },
            run: async (kind, cardId) => {
                active++; maxActive = Math.max(maxActive, active); log.push(`run ${cardId}`);
                await new Promise((r) => setTimeout(r, 1));
                active--;
                const node = nodes.find((x) => x.id === cardId)!;
                const why = opts.fail?.(clipOfCard(cardId), kind) ?? null;
                if (why) { node.data.error = why; return { ok: false, error: why }; }
                if (opts.pendingOnce && !pendingSeen.has(cardId)) { pendingSeen.add(cardId); node.data.pending = { id: 'job' }; return { ok: 'pending' }; }
                node.data.resultMediaKey = `mk-${cardId}`; (node.data.versions as unknown[]).push({ mediaKey: `mk-${cardId}` });
                node.data.resultSize = madeSize(node.data.settings); // the real run reads the made file's pixels (F-2)
                return { ok: true, mediaKey: `mk-${cardId}` };
            },
            resume: async (_k, cardId) => {
                log.push(`resume ${cardId}`);
                const node = nodes.find((x) => x.id === cardId)!;
                node.data.pending = undefined; node.data.resultMediaKey = `mk-${cardId}`; (node.data.versions as unknown[]).push({ mediaKey: `mk-${cardId}` });
                node.data.resultSize = madeSize(node.data.settings);
                return { ok: true, mediaKey: `mk-${cardId}` };
            },
            isRunning: () => false,
            sendTo: async (_k, cardId, finishedClipId) => {
                // the card's own Send to timeline → the Finished copy of the clip takes the result as its OWN media
                if (selectActiveTimeline(st)?.id === 'tl') return { ok: false, error: 'sent while the cut was open' };
                st = ea.updateClip(st, finishedClipId, { assetId: `asset-${cardId}` });
                log.push(`send ${cardId} → ${finishedClipId}`);
                return { ok: true };
            },
        },
        records, progress: (line) => { if (line) log.push(`progress ${line}`); }, wait: async () => {}, pollMs: 0,
    };
    return { deps, log, get state() { return st; }, nodes, store, records, maxActive: () => maxActive };
}

function planOn(s: ReturnType<typeof studio>, on: Partial<Record<string, boolean>>): FinishPlan {
    return planFinishFilm({
        timeline: { id: 'tl', name: 'Cut' }, nodes: s.nodes, edges: [], price: () => 1, steps: steps(on),
        shots: ['c1', 'c2', 'c3'].map((c, i) => ({ clipId: c, segmentId: `s${i + 1}`, name: `Shot ${i + 1}`, seconds: 4 })),
    });
}

describe('the batch runner', () => {
    it('one card at a time, chain wired card→card, every result a version on its card, landed on the Finished copy only', async () => {
        const s = studio();
        const out = await runFinishFilm({ plan: planOn(s, { decompress: true, upscale: true }) }, s.deps);
        expect(out.ok).toBe(true);
        expect(s.maxActive()).toBe(1);
        expect(s.log.filter((l) => l.startsWith('add'))).toEqual([
            'add decompress ← segment-s1', 'add upscale ← decompress-1', 'add decompress ← segment-s2', 'add upscale ← decompress-3',
            'add decompress ← segment-s3', 'add upscale ← decompress-5']);
        expect(s.log).toContain('progress Shot 2 of 3 — Upscale');
        for (const n of s.nodes.filter((x) => x.type !== 'segmentNode')) expect((n.data.versions as unknown[]).length).toBe(1);
        expect(out.done.map((d) => d.clipId)).toEqual(['c1', 'c2', 'c3']);
        expect(selectActiveTimeline(s.state)?.name).toBe('Cut — Finished'); // the editor ends on the Finished timeline
    });

    it('the cut is byte-for-byte unchanged; the Finished timeline = same segments (order, in/out), linked by id, only media swapped', async () => {
        const s = studio();
        const before = JSON.stringify(s.state.editorModel.timelines.find((t) => t.id === 'tl'));
        const out = await runFinishFilm({ plan: planOn(s, { upscale: true }) }, s.deps);
        const cut = s.state.editorModel.timelines.find((t) => t.id === 'tl')!;
        expect(JSON.stringify(cut)).toBe(before);
        const fin = s.state.editorModel.timelines.find((t) => t.id === out.finishedTimelineId)!;
        const rec = s.records.get('tl')!;
        expect(fin.clips.map((c) => rec.links[c.id])).toEqual(cut.clips.map((c) => c.id));
        const strip = (c: Record<string, unknown>) => { const { id: _i, assetId: _a, ...rest } = c; return rest; };
        expect(fin.clips.map((c) => strip(c as never))).toEqual(cut.clips.map((c) => strip(c as never)));
        expect(fin.clips.map((c) => c.assetId)).toEqual(['asset-upscale-1', 'asset-upscale-2', 'asset-upscale-3']);
    });

    it('a failed step is loud, the rest keeps going, the clip keeps its media and says why; ONE summary', async () => {
        const s = studio({ fail: (clip, kind) => (clip === 'c2' && kind === 'upscale' ? 'Upscale: fal says the job failed: out of memory' : null) });
        const plan = planOn(s, { decompress: true, upscale: true });
        plan.shots[2].skip = 'skipped by you';
        const out = await runFinishFilm({ plan }, s.deps);
        expect(out.ok).toBe(false);
        expect(out.done.map((d) => d.clipId)).toEqual(['c1']);
        expect(out.failed).toEqual([{ clipId: 'c2', name: 'Shot 2', reason: 'Upscale failed: fal says the job failed: out of memory' }]);
        expect(out.skipped.map((x) => x.clipId)).toEqual(['c3']);
        expect(out.words).toBe('Done 1, failed 1 (Shot 2: Upscale failed: fal says the job failed: out of memory), skipped 1.');
        const rec = s.records.get('tl')!;
        const fin = s.state.editorModel.timelines.find((t) => t.id === rec.finishedTimelineId)!;
        const c2 = fin.clips.find((c) => rec.links[c.id] === 'c2')!;
        expect(c2.assetId).toBe('asset-c2'); // original media kept
        expect(finishMarks({ get: (k) => s.store[k] ?? null }, 'p1')[c2.id]).toBe('not finished — Upscale failed: fal says the job failed: out of memory');
        expect(s.nodes.find((n) => n.id === 'upscale-4')?.data.error).toMatch(/out of memory/); // loud on its card
    });

    it('a kept (paid) job is CHECKED, never sent again — the resume path', async () => {
        const s = studio({ pendingOnce: true });
        const out = await runFinishFilm({ plan: planOn(s, { upscale: true }) }, s.deps);
        expect(out.done.length).toBe(3);
        expect(s.log.filter((l) => l.startsWith('run')).length).toBe(3);
        expect(s.log.filter((l) => l.startsWith('resume')).length).toBe(3);
    });

    it('running again on the same cut asks update vs new — never a silent duplicate', async () => {
        const s = studio();
        await runFinishFilm({ plan: planOn(s, { upscale: true }) }, s.deps);
        s.deps.editor.switchTo('tl');
        const again = await runFinishFilm({ plan: planOn(s, { upscale: true }) }, s.deps);
        expect(again.refused).toMatch(/already exists — say update it or make a new one/);
        const upd = await runFinishFilm({ plan: planOn(s, { upscale: true }), timeline: 'update' }, s.deps);
        expect(upd.ok).toBe(true);
        expect(s.log.filter((l) => l === 'duplicate').length).toBe(1);
        s.deps.editor.switchTo('tl');
        await runFinishFilm({ plan: planOn(s, { upscale: true }), timeline: 'new' }, s.deps);
        expect(s.log.filter((l) => l === 'duplicate').length).toBe(2);
    });

    it('linkCopiedClips refuses a copy that is not the same clips', () => {
        const a = [{ id: 'a', startTime: 0, duration: 1, trimStart: 0, trimEnd: 0, trackIndex: 0, assetId: 'x' }];
        expect(linkCopiedClips(a, [{ ...a[0], id: 'b' }])).toEqual({ ok: true, links: { b: 'a' } });
        expect(linkCopiedClips(a, [{ ...a[0], id: 'b', trimStart: 1 }]).ok).toBe(false);
    });
});

describe('one action, two doors', () => {
    const lists: FinishLists = {
        timeline: { id: 'tl', name: 'Cut' }, aspect: '16:9', existing: null, cutOff: false, isFinished: false, canvasOpen: true,
        shots: shots.slice(0, 1),
        engines: { decompress: [], refine: [], grade: [], upscale: [{ id: 'up|m', name: 'Up', door: 'fal', usable: true, reason: '', manifestId: 'up', modelId: 'm' }] },
    };
    let ran: unknown[] = [];
    beforeEach(() => {
        ran = [];
        const door: FinishFilmDoor = {
            read: async () => lists,
            plan: (l, p) => planFinishFilm({ timeline: l.timeline, shots: l.shots, steps: p.steps, untick: p.untick, nodes: [], edges: [], price: () => 3 }),
            run: async (req) => { ran.push(req); return { ok: true, done: [], failed: [], skipped: [], words: 'Done 1, failed 0, skipped 0.', finishedTimelineId: 'tl-f', finishedTimelineName: 'Cut — Finished' }; },
            open: () => {},
        };
        registerFinishFilmDoor(door);
    });
    afterEach(() => registerFinishFilmDoor(null));

    it('the AD\'s finishFilm runs the panel\'s door with the same plan (costly, asks first)', async () => {
        expect(finishFilm.classification).toBe('costly');
        expect(await finishFilm.precheck!({ steps: 'upscale' })).toBeNull();
        const r = await finishFilm.run({ steps: 'upscale', upscaleSize: '2560x1440' });
        expect(r.ok).toBe(true);
        const req = ran[0] as { plan: FinishPlan };
        expect(req.plan.shots[0].steps.map((s) => [s.kind, s.settings])).toEqual([['upscale', { width: 2560, height: 1440, sizeAfterRun: true }]]);
        expect(req.plan.totalUsd).toBe(3);
    });

    it('the panel\'s Go calls the same door, and the door runs runFinishFilm (no second runner)', () => {
        const panel = readFileSync(join(__dirname, '../components/vpb/ltx/FinishFilmPanel.tsx'), 'utf8');
        expect(panel).toMatch(/run: \(req\) => runFinishFilm\(req, deps\(\)\)/);
        expect(panel).toMatch(/await door\.run\(/);
        expect(panel).toMatch(/actions\.duplicateTimeline\(id\)/); // the editor's own copy, never a fork
    });

    it('finishFilm is in exactly one check list (a read-back by id)', () => {
        expect(MUYBRIDGE_READ_BACKS.finishFilm).toBeTypeOf('function');
        expect(MEDIA_CHECKED.has('finishFilm')).toBe(false);
        expect(SELF_CHECKED.finishFilm).toBeUndefined();
    });
});
