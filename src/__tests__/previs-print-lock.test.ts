/* previs-3-print lock (owner GO + autopilot 2026-11-30) — LOCKS.md row "Print a previs take".
   1 frame count = length × fps (frame i at i / fps); file pixels = the project's shape at 1280 long side, /32 (16:9 =
     1280×704; a shot's own shape wins) — what the renderer is asked for.
   2 nothing overlay is drawn: the print figures hold the people's mannequins only (no ring / chevron / outline / pick
     column / walk-end copy / dashed line / other cameras / camera keys); the renderer file never adds tags or frustums.
   3 takes: numbering never reuses a number (a take gone from the list still counts), newest picked, older pickable.
   4 blockingKey moves when a step / camera key changes, NOT when only viewing (opening the room, reading).
   5 saving = putMediaToBin + MediaKey.shotPrevis ('previs' Bin kind, guide hidden part); no blob: persisted; read back.
   6 one print at a time (the next one "In line"); a failure = red job, no take.
   7 the AD's printShotPrevis + the room's Print = THE same function; listPrevisTakes looks only.
   8 a REAL encode: 8 frames 64×36 through encodeFramesToMp4 with the ffmpeg.wasm core (node) → an MP4 of 8 frames 64×36. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({ saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [] }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { join } from 'path';
import { deflateSync } from 'zlib';
import * as THREE from 'three';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useSetViewer } from '@/stores/set-viewer-store';
import { useJobStatus } from '@/stores/job-status-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage } from '@/lib/coverage';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import {
    changedSinceWords, nextPrevisTakeNumber, pickedPrevisTake, previsPixels, printFrameTimes, withPrevisTake, type PrevisTake,
} from '@/lib/set3d/previs-print';
import { buildPrintFigures, PRINT_DROP_NAMES } from '@/lib/set3d/blocking-figures';
import { rigFromBytes } from '@/lib/set3d/mannequin';
import { MOTION_LIBRARIES } from '@/lib/set3d/movements';
import { encodeFramesToMp4, type Mp4Ffmpeg } from '@/lib/set3d/mp4-encode';
import {
    __resetPrintLineForTests, __setPrintRendererForTests, listPrevisTakes, pickPrevisTake, printInputsOf, printShotPrevis, type PrintRenderer,
} from '@/components/coverage/previs-print-actions';
import { roomFigures, seeShotInRoom } from '@/components/coverage/blocking-3d-actions';
import { addCameraKeyAt, addPersonStep } from '@/components/coverage/step-actions';
import { getMedia } from '@/lib/media-store';
import { isHiddenPrevisPart } from '@/lib/bin-previs';
import { groupBinAssets } from '@/lib/bin-grouping';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { __resetCoverageUndo } from '@/lib/undo/coverage-undo';

const WORLD = 'bible-world:proj-p:loc-hall:splat-500k:w1';
const SET = { status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: { w: 8, d: 20, h: 3.3, camX: 3, camY: 15 } } as LocationSet3D;

function fixture(): Project {
    const p = createProject('Previs');
    p.id = 'proj-p';
    p.outputAspect = '16:9';
    const s = createScene('INT. CONCERT HALL - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [
        { id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location', media: { worldRef: WORLD }, set3d: SET },
        { id: 'char-maya', name: 'Maya', type: 'character', age: '30', gender: 'female' },
        { id: 'char-deke', name: 'Deke', type: 'character', age: '40', gender: 'male' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Push in on Maya', { id: 'shot-a', shotFraming: 'MS', focalLength: '35mm', locationId: 'loc-hall', durationSeconds: 4 } as never),
        createShotRow('scene-1', 1, 'Wide of the hall', { id: 'shot-b', shotFraming: 'WS', focalLength: '24mm', locationId: 'loc-hall', durationSeconds: 2 } as never),
    ];
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 20 }, 'interior'), actors: [], roomId: 'set:loc-hall' },
        setups: [
            { id: 's1', label: '', x: 3, y: 15, aim: { x: 3, y: 5 }, subjectIds: [], lineIds: ['l1'], order: 1 },
            { id: 's2', label: '', x: 6, y: 18, aim: { x: 4, y: 8 }, subjectIds: [], lineIds: ['l2'], order: 2 },
        ],
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's2', shotId: 'shot-b', start: { lineId: 'b', sentenceIndex: 0 }, end: { lineId: 'b', sentenceIndex: 0 }, status: 'approved' },
        ],
        actorPositions: {
            'char-maya': { id: 'char-maya', name: 'Maya', x: 2, y: 9, facingDeg: 90 },
            'char-deke': { id: 'char-deke', name: 'Deke', x: 6, y: 6, facingDeg: 180 },
        },
        cameraMoves: { l1: { start: { x: 3, y: 15, aim: { x: 3, y: 5 } }, end: { x: 3, y: 12, aim: { x: 3, y: 5 } }, path: 'straight', term: 'push-in' } },
        actorMoves: { l1: { 'char-maya': { x: 6, y: 9, facingDeg: 270, path: 'curve' } } },
    } as SceneCoverage;
    p.coverage = { 'scene-1': cov };
    return p;
}
const project = () => useProjectStore.getState().project!;
const row = (id = 'shot-a') => project().shotRows.find((r) => r.id === id)!;

/** A fake renderer: records what it was asked, never overlaps, returns two small "MP4" blobs (or throws). */
function fakeRenderer(opts: { gate?: Promise<void>; fail?: string } = {}) {
    const calls: Parameters<PrintRenderer>[0][] = [];
    let live = 0, maxLive = 0;
    const r: PrintRenderer = async (job) => {
        calls.push(job); live++; maxLive = Math.max(maxLive, live);
        try {
            await opts.gate;
            if (opts.fail) throw new Error(opts.fail);
            for (let i = 1; i <= job.times.length; i++) job.onFrame?.('previs', i);
            return { previs: new Blob([new Uint8Array([1, 2, 3])], { type: 'video/mp4' }), guide: new Blob([new Uint8Array([4, 5])], { type: 'video/mp4' }), guideOf: 'people-only' };
        } finally { live--; }
    };
    return { r, calls, maxLive: () => maxLive };
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() } as never);
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Previs', lines: [
            { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' }, { id: 'a', type: 'action', text: 'Maya crosses the stage.' }, { id: 'b', type: 'action', text: 'The hall waits.' },
        ], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    useSetViewer.getState().close();
    useJobStatus.setState({ jobs: {}, gpuDone: [] });
    __resetCoverageUndo();
    __resetPrintLineForTests();
    __setPrintRendererForTests(null);
});

describe('1 · frames and pixels', () => {
    it('frame count = length × fps, frame i at i / fps', () => {
        expect(printFrameTimes(4, 24)).toHaveLength(96);
        expect(printFrameTimes(2.5, 24)).toHaveLength(60);
        expect(printFrameTimes(4, 24)[95]).toBeCloseTo(95 / 24, 12);
        expect(printFrameTimes(4, 30)).toHaveLength(120);
    });
    it('file pixels = the shape at 1280 long side, /32 — 16:9 = 1280×704 exactly', () => {
        expect(previsPixels('16:9')).toEqual({ width: 1280, height: 704 });
        expect(previsPixels('9:16')).toEqual({ width: 704, height: 1280 });
        expect(previsPixels('1:1')).toEqual({ width: 1280, height: 1280 });
        expect(previsPixels('2.39:1')).toEqual({ width: 1280, height: 512 });
        expect(previsPixels('nonsense')).toEqual({ width: 1280, height: 704 });
    });
    it('the renderer is asked for the project\'s pixels and length × fps frames; a shot\'s own shape wins', async () => {
        const f = fakeRenderer();
        __setPrintRendererForTests(f.r);
        await printShotPrevis('shot-a').done;
        expect(f.calls[0]).toMatchObject({ width: 1280, height: 704, fps: 24 });
        expect(f.calls[0].times).toHaveLength(96);
        useProjectStore.getState().updateShotRow('shot-a', { aspectRatioOverride: '9:16' });
        await printShotPrevis('shot-a').done;
        expect(f.calls[1]).toMatchObject({ width: 704, height: 1280 });
    });
});

describe('2 · nothing overlay is drawn', () => {
    it('the print figures = mannequins only: no ring, chevron, outline, pick, walk-end copy, line or camera', async () => {
        const b = readFileSync('public/motion/quaternius-ual-standard.glb');
        const rig = await rigFromBytes(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, MOTION_LIBRARIES[0]);
        const people = roomFigures('scene-1', 'l1').people;
        expect(people.some((p) => p.end)).toBe(true); // Maya walks: the room draws her end copy — the print must not
        const { group, personObj, mixerOf } = buildPrintFigures(THREE, people, new Map([['ual', rig]]));
        const seen: THREE.Object3D[] = [];
        group.traverse((o) => seen.push(o));
        for (const o of seen) {
            expect(PRINT_DROP_NAMES).not.toContain(o.name);
            expect(['personEnd', 'camera', 'shotCamera']).not.toContain(o.userData.kind);
            expect(['camera-marker', 'shot-camera-keys']).not.toContain(o.name);
            expect((o as THREE.Line).isLine).not.toBe(true);
            expect((o as THREE.Sprite).isSprite).not.toBe(true);
        }
        expect([...personObj.keys()].sort()).toEqual(people.map((p) => p.id).sort());
        expect(mixerOf.size).toBe(people.length);
        expect(seen.filter((o) => (o as THREE.SkinnedMesh).isSkinnedMesh).length).toBeGreaterThan(0);
        expect(() => buildPrintFigures(THREE, people, null)).toThrow(/movements did not load/);
    });
    it('the print renderer adds no names, legend, bar or frustums (it never builds tags or camera keys)', () => {
        const src = readFileSync('src/lib/set3d/print-previs.ts', 'utf8');
        expect(src).toMatch(/buildPrintFigures/);
        expect(src).not.toMatch(/buildBlockingFigures\(|buildShotCameraKeys|CameraHelper|tagScreenSpot|createElement\('div'\)/);
    });
});

describe('3 · takes', () => {
    const t = (n: number) => ({ n }) as PrevisTake;
    it('a number is never reused (the counter outlives a take leaving the list); newest picked; older pickable', () => {
        expect(nextPrevisTakeNumber(undefined)).toBe(1);
        expect(nextPrevisTakeNumber({ previsTakes: [t(1), t(2), t(3)] })).toBe(4);
        expect(nextPrevisTakeNumber({ previsTakes: [t(1), t(2)], previsNextTake: 4 })).toBe(4); // take 3 gone: still 4
        const r = withPrevisTake({ previsTakes: [t(1)], previsPicked: 1 }, t(2));
        expect(r).toMatchObject({ previsPicked: 2, previsNextTake: 3 });
        expect(r.previsTakes.map((x) => x.n)).toEqual([1, 2]);
        expect(pickedPrevisTake({ previsTakes: [t(1), t(2)] })?.n).toBe(2);
        expect(pickedPrevisTake({ previsTakes: [t(1), t(2)], previsPicked: 1 })?.n).toBe(1);
    });
    it('three prints = takes 1, 2, 3 (newest picked); a take gone from the list never gives its number again; pick an older one', async () => {
        __setPrintRendererForTests(fakeRenderer().r);
        const a = printShotPrevis('shot-a'), b = printShotPrevis('1A'), c = printShotPrevis('shot-a');
        expect([a.n, b.n, c.n]).toEqual([1, 2, 3]);
        expect(a.name).toBe('Previs 1A · take 1');
        await Promise.all([a.done, b.done, c.done]);
        expect(row().previsTakes!.map((x) => x.n)).toEqual([1, 2, 3]);
        expect(pickedPrevisTake(row())?.n).toBe(3);
        useProjectStore.getState().updateShotRow('shot-a', { previsTakes: row().previsTakes!.filter((x) => x.n !== 3) });
        __resetPrintLineForTests(); // even a fresh session reads the row's counter
        expect((await printShotPrevis('shot-a').done).n).toBe(4);
        expect(pickPrevisTake('shot-a', 1)).toMatch(/Previs 1A · take 1 is now the picked/);
        expect(pickedPrevisTake(row())?.n).toBe(1);
        expect(row().previsTakes!.map((x) => x.n)).toEqual([1, 2, 4]); // picking deletes nothing
        expect(() => pickPrevisTake('shot-a', 9)).toThrow(/no previs take 9/);
        expect(listPrevisTakes('1A').words).toMatch(/3 previs takes: .*take 1 \(4\.0 s · 1280×704 · 24 fps\) — picked/);
    });
});

describe('4 · blockingKey', () => {
    const key = () => printInputsOf('scene-1', 'l1').blockingKey;
    it('stays when only viewing (open the room at the shot, read it)', () => {
        const k = key();
        seeShotInRoom('1A');
        listPrevisTakes('1A');
        expect(key()).toBe(k);
        expect(changedSinceWords({ n: 3, blockingKey: k }, key())).toBeNull();
    });
    it('moves when a person\'s step changes, and when a camera key is added', () => {
        const k0 = key();
        addPersonStep('scene-1', 'l1', 'char-deke', 2, { movementId: 'ual:Sitting_Idle_Loop' });
        const k1 = key();
        expect(k1).not.toBe(k0);
        expect(changedSinceWords({ n: 3, blockingKey: k0 }, k1)).toBe('Blocking changed since take 3 — Print to update');
        addCameraKeyAt('scene-1', 'l1', 2, { pose: { x: 5, y: 14, aim: { x: 3, y: 5 } }, lensMm: 35, heightM: 1.6 });
        expect(key()).not.toBe(k1);
    });
});

describe('5 · saving', () => {
    it('both files go to the Bin (putMediaToBin, MediaKey.shotPrevis, kind "previs"), the take lands on the shot; no blob: saved', async () => {
        __setPrintRendererForTests(fakeRenderer().r);
        const take = await printShotPrevis('1A').done;
        expect(take.previsKey).toMatch(/^shot-previs-video:proj-p:shot-a:previs:/);
        expect(take.guideKey).toMatch(/^shot-previs-video:proj-p:shot-a:guide:/);
        expect((await getMedia(take.previsKey))?.size).toBe(3);
        expect((await getMedia(take.guideKey))?.size).toBe(2);
        const bin = project().binAssets ?? [];
        const files = bin.filter((a) => a.type === 'previs');
        expect(files.map((a) => a.mediaKey).sort()).toEqual([take.guideKey, take.previsKey].sort());
        expect(files.every((a) => a.shotRowId === 'shot-a')).toBe(true);
        expect(files.find((a) => a.mediaKey === take.previsKey)?.label).toBe('Previs 1A · take 1');
        expect(isHiddenPrevisPart(files.find((a) => a.mediaKey === take.guideKey)!)).toBe(true);
        expect(groupBinAssets(files.filter((a) => !isHiddenPrevisPart(a))).length).toBe(1);
        expect(row().previsTakes![0]).toMatchObject({ n: 1, shotName: '1A', sceneId: 'scene-1', lineId: 'l1', width: 1280, height: 704, fps: 24, frames: 96, lengthS: 4 });
        expect(JSON.stringify(project())).not.toMatch(/blob:/);
        const src = readFileSync('src/components/coverage/previs-print-actions.ts', 'utf8');
        expect(src).toMatch(/putMediaToBin\(out\.previs/);
        expect(src).not.toMatch(/createObjectURL/);
    });
});

describe('6 · one print at a time, loud failures', () => {
    it('the second print waits "In line" and the renderer never runs two at once', async () => {
        let open!: () => void;
        const f = fakeRenderer({ gate: new Promise<void>((r) => { open = r; }) });
        __setPrintRendererForTests(f.r);
        const a = printShotPrevis('1A');
        const b = printShotPrevis('shot-b');
        expect(b.words).toMatch(/in line — one print at a time/);
        expect(useJobStatus.getState().jobs[`previs-print:shot-b:1`].phase).toBe('waiting');
        open();
        await Promise.all([a.done, b.done]);
        expect(f.maxLive()).toBe(1);
        expect(useJobStatus.getState().jobs).toEqual({}); // both done: the chips left
    });
    it('a failed print = red job with the plain words, no take, the next print still runs', async () => {
        __setPrintRendererForTests(fakeRenderer({ fail: 'This browser can\'t draw the 3D set.' }).r);
        const a = printShotPrevis('1A');
        await expect(a.done).rejects.toThrow(/can't draw the 3D set/);
        const j = useJobStatus.getState().jobs['previs-print:shot-a:1'];
        expect(j).toMatchObject({ phase: 'failed', billed: 'no' });
        expect(j.error).toMatch(/can't draw/);
        expect(row().previsTakes ?? []).toEqual([]);
        __setPrintRendererForTests(fakeRenderer().r);
        expect((await printShotPrevis('1A').done).n).toBe(2); // 1 was handed out this session — never reused
    });
    it('a shot without a 3D set refuses before anything is queued', () => {
        const p = project();
        useProjectStore.setState({ project: { ...p, bibleEntities: p.bibleEntities.map((e) => (e.id === 'loc-hall' ? { ...e, set3d: undefined } : e)) } } as never);
        expect(() => printShotPrevis('1A')).toThrow(/3D set/);
        expect(useJobStatus.getState().jobs).toEqual({});
    });
});

describe('7 · one action, two doors', () => {
    it('the AD\'s printShotPrevis calls THE printShotPrevis, waits for the save and its read-back passes; listPrevisTakes looks only', async () => {
        __setPrintRendererForTests(fakeRenderer().r);
        const tool = AD_TOOLS.find((x) => x.key === 'printShotPrevis')!;
        expect(AD_TOOLS[AD_TOOLS.length - 5].key).toBe('printShotPrevis'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot)
        const r = await tool.run({ shot: '1A' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/Previs 1A · take 1 is printed and saved/);
        expect(await CONFIRMS.printShotPrevis({ shot: '1A' }, r, {} as never)).toMatchObject({ ok: true });
        expect(LOOK_ONLY_TOOLS.has('listPrevisTakes')).toBe(true);
        const ad = readFileSync('src/lib/assistant-director/ad-previs-print-tools.ts', 'utf8');
        expect(ad).toMatch(/A\.printShotPrevis\(/);
        const room = readFileSync('src/components/bible/SetViewer.tsx', 'utf8');
        expect(room).toMatch(/printShotPrevis\(shotId\)/);
        // closing / editing never prints: printShotPrevis is called from the Print button only
        expect(room.match(/printShotPrevis\(/g)).toHaveLength(1);
    });
});

describe('8 · a real encode (ffmpeg.wasm core, node)', () => {
    /** The @ffmpeg/core module, driven the way @ffmpeg/ffmpeg's worker drives it (exec → ret → reset). */
    async function nodeFfmpeg(): Promise<Mp4Ffmpeg> {
        const dir = join(process.cwd(), 'node_modules/@ffmpeg/core/dist/umd');
        const g = globalThis as unknown as { self?: unknown };
        g.self = globalThis; (globalThis as unknown as { location?: unknown }).location ??= { href: `file://${dir}/` };
        const create = createRequire(import.meta.url)(join(dir, 'ffmpeg-core.js')) as (o: object) => Promise<{
            FS: { writeFile(p: string, d: Uint8Array): void; readFile(p: string): Uint8Array; unlink(p: string): void };
            exec(...a: string[]): number; ret: number; reset(): void;
        }>;
        const core = await create({ wasmBinary: readFileSync(join(dir, 'ffmpeg-core.wasm')), print: () => {}, printErr: () => {} });
        return {
            writeFile: async (p, d) => core.FS.writeFile(p, d),
            readFile: async (p) => core.FS.readFile(p),
            deleteFile: async (p) => core.FS.unlink(p),
            exec: async (a) => { core.exec(...a); const r = core.ret; core.reset(); return r; },
        };
    }
    /** A plain RGB PNG (node zlib) — frame i is a different grey. */
    function png(w: number, h: number, v: number): Uint8Array {
        const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
        const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
        const chunk = (type: string, data: Buffer) => { const t = Buffer.concat([Buffer.from(type), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(t)); return Buffer.concat([len, t, c]); };
        const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
        const raw = Buffer.alloc((w * 3 + 1) * h, v); for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
        return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
    }
    it('8 frames 64×36 → an MP4 with 8 frames at 64×36', async () => {
        const ffmpeg = await nodeFfmpeg();
        let written = 0;
        const mp4 = await encodeFramesToMp4(Array.from({ length: 8 }, (_, i) => png(64, 36, 20 + i * 25)), { fps: 24, ext: 'png', ffmpeg, onFrame: (n) => { written = n; } });
        expect(written).toBe(8);
        expect(mp4.type).toBe('video/mp4');
        const { Input, ALL_FORMATS, BufferSource } = await import('mediabunny');
        const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(await mp4.arrayBuffer()) });
        const v = (await input.getPrimaryVideoTrack())!;
        expect([v.codedWidth, v.codedHeight]).toEqual([64, 36]);
        expect((await v.computePacketStats()).packetCount).toBe(8);
        expect(v.codec).toBe('avc');
    }, 60_000);
    it('ffmpeg stopping with an error is thrown, never an empty MP4', async () => {
        const bad: Mp4Ffmpeg = { writeFile: async () => {}, readFile: async () => new Uint8Array(), deleteFile: async () => {}, exec: async () => 1 };
        await expect(encodeFramesToMp4([new Uint8Array([1])], { fps: 24, ffmpeg: bad })).rejects.toThrow(/stopped with an error/);
    });
});
