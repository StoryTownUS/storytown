/* t_2f9dcdbe — the CHAIN is gone; grabbing a video's frame is the tool.
   These are source/pure proofs (node env): they exercise the REAL `runFrameExport` (the ONE
   door both the shot-card menu and the AD delegate to) with mocked leaves, and assert the
   shipped source no longer carries a chain. A jsdom mount of the whole React Flow canvas is
   out of scope here (it draws nothing headless) — Axon's on-screen check covers pixels. */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    runFrameExport,
    frameCardPosition,
    frameRefusal,
    FrameExportRefused,
    IMPORT_CARD_WIDTH,
    FRAME_CARD_GAP,
    DEFAULT_SHOT_CARD_WIDTH,
    LAST_FRAME_EPSILON,
    MIN_FRAME_SIDE,
    type FrameExportSurface,
    type FrameInspection,
} from '../components/vpb/muybridge-frame-export';
import { scrubWiredInfo } from '../stores/segment-wired-store';

const repo = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(repo, p), 'utf8');

/** A real, usable 1920×1080 grab (what a good export decodes to). */
const GOOD_FRAME: FrameInspection = { width: 1920, height: 1080, uniform: false };

/** A surface with every leaf mocked but the REAL export logic running. */
function makeSurface(overrides: Partial<FrameExportSurface> = {}): {
    surface: FrameExportSurface;
    placed: ReturnType<typeof vi.fn>;
    put: ReturnType<typeof vi.fn>;
    captured: ReturnType<typeof vi.fn>;
} {
    const placed = vi.fn();
    const put = vi.fn(async () => ({}));
    const captured = vi.fn(async () => new Blob(['frame'], { type: 'image/png' }));
    const surface: FrameExportSurface = {
        getShotNode: () => ({ position: { x: 500, y: 300 }, measured: { width: 400 } }),
        resolveShotVideoUrl: async () => 'blob:https://app/real-video',
        getProjectId: () => 'proj-1',
        captureFrame: captured,
        // REAL code path uses this only for 'last'; default 7.5s so the seek is deterministic.
        probeDuration: async () => 7.5,
        // The canvas decodes the blob; here the default is a real 1920×1080 picture.
        inspectFrame: async () => GOOD_FRAME,
        putMediaToBin: put,
        frameExportKey: (pid, sid, which, takeId) => `frame-export:${pid}:${sid}:${which}:${takeId}`,
        placeNode: placed,
        ...overrides,
    };
    return { surface, placed, put, captured };
}

describe('t_2f9dcdbe runFrameExport — the ONE door (draw → Bin → place)', () => {
    it('exports the LAST frame at full res into the Bin under a MediaKey, and places a card to the RIGHT with no imageUrl', async () => {
        const { surface, placed, put, captured } = makeSurface();
        const out = await runFrameExport(surface, 'seg-7', 'last');

        expect(out).not.toBeNull();
        // FULL RESOLUTION first frame = atSec 0; last frame seeks just shy of the duration.
        expect(captured).toHaveBeenCalledTimes(1);
        expect(captured.mock.calls[0][0]).toBe('blob:https://app/real-video');
        expect(captured.mock.calls[0][1]).toBeCloseTo(7.5 - LAST_FRAME_EPSILON, 5);

        // Durable media (house law): putMediaToBin called with the MediaKey — never a blob: URL as the value.
        expect(put).toHaveBeenCalledTimes(1);
        const [blobArg, meta] = put.mock.calls[0] as [Blob, { mediaKey: string; type: string; label: string }];
        expect(blobArg).toBeInstanceOf(Blob);
        expect(meta.mediaKey).toBe(out!.key);
        expect(meta.mediaKey.startsWith('frame-export:proj-1:seg-7:last:')).toBe(true);
        expect(meta.type).toBe('edit');
        expect(meta.label).toContain('last frame');

        // The card: to the RIGHT of the shot (last), clear of it, named by the MediaKey, imageUrl null.
        expect(placed).toHaveBeenCalledTimes(1);
        const node = placed.mock.calls[0][0];
        expect(node.type).toBe('importNode');
        expect(node.id).toBe(out!.nodeId);
        expect(node.data.mediaKey).toBe(out!.key);
        expect(node.data.imageUrl).toBeNull();
        expect(node.data.label).toBe('Last frame');
        expect(node.position.x).toBe(500 + 400 + FRAME_CARD_GAP);
        expect(node.position.y).toBe(300);
    });

    it('exports the FIRST frame at t=0 and places the card to the LEFT of the shot', async () => {
        const { surface, placed, captured } = makeSurface();
        const out = await runFrameExport(surface, 'seg-2', 'first');

        expect(captured.mock.calls[0][1]).toBe(0);   // full-res first frame, no seek
        const node = placed.mock.calls[0][0];
        expect(node.data.label).toBe('First frame');
        expect(node.position.x).toBe(500 - IMPORT_CARD_WIDTH - FRAME_CARD_GAP);
        expect(out!.key.startsWith('frame-export:proj-1:seg-2:first:')).toBe(true);
    });

    it('falls back to the default card width when the shot has not been measured yet', () => {
        expect(frameCardPosition({ x: 0, y: 0 }, DEFAULT_SHOT_CARD_WIDTH, 'last')).toEqual({
            x: DEFAULT_SHOT_CARD_WIDTH + FRAME_CARD_GAP,
            y: 0,
        });
    });

    it('refuses LOUDLY (null) when the shot has no clip video yet — nothing is written or placed', async () => {
        const { surface, placed, put } = makeSurface({ resolveShotVideoUrl: async () => null });
        expect(await runFrameExport(surface, 'seg-9', 'last')).toBeNull();
        expect(put).not.toHaveBeenCalled();
        expect(placed).not.toHaveBeenCalled();
    });

    it('refuses (null) when the shot has no card on this canvas', async () => {
        const { surface, placed } = makeSurface({ getShotNode: () => null });
        expect(await runFrameExport(surface, 'seg-9', 'first')).toBeNull();
        expect(placed).not.toHaveBeenCalled();
    });

    it('refuses (null) for a LAST frame when the duration cannot be probed', async () => {
        const { surface, placed, put } = makeSurface({ probeDuration: async () => null });
        expect(await runFrameExport(surface, 'seg-9', 'last')).toBeNull();
        expect(put).not.toHaveBeenCalled();
        expect(placed).not.toHaveBeenCalled();
    });

    it('gives each grab its own MediaKey (identity by generation, never array position)', async () => {
        const { surface } = makeSurface();
        const a = await runFrameExport(surface, 'seg-1', 'first');
        const b = await runFrameExport(surface, 'seg-1', 'first');
        expect(a!.key).not.toBe(b!.key);
        expect(a!.nodeId).not.toBe(b!.nodeId);
    });
});

/* ── t_18f6aaa4: THE LOUD GUARD — a 1×1 / all-one-colour grab must be REFUSED, never filed ── */
describe('t_18f6aaa4 frameRefusal — the pure verdict', () => {
    it('passes a real picture through (no refusal)', () => {
        expect(frameRefusal('last', 'seg-1', GOOD_FRAME)).toBeNull();
        expect(frameRefusal('first', 'seg-1', { width: MIN_FRAME_SIDE, height: MIN_FRAME_SIDE, uniform: false })).toBeNull();
    });

    it('refuses the shipped 1×1 black grab, naming the shot and the real size', () => {
        const why = frameRefusal('last', 'seg-mvkecthl-sf2q60', { width: 1, height: 1, uniform: true });
        expect(why).toBeTruthy();
        expect(why).toContain('seg-mvkecthl-sf2q60');
        expect(why).toContain('1×1');
        expect(why).toMatch(/last frame/i);
    });

    it('refuses a too-small grab even when it has colours, and a flat-colour grab even at full size', () => {
        expect(frameRefusal('first', 'seg-2', { width: 8, height: 1080, uniform: false })).toContain('8×1080');
        const flat = frameRefusal('last', 'seg-2', { width: 1920, height: 1080, uniform: true });
        expect(flat).toContain('flat colour');
        expect(flat).toContain('1920×1080');
    });

    it('refuses a NaN / zero size (a canvas that was never sized)', () => {
        expect(frameRefusal('last', 'seg-3', { width: NaN, height: NaN, uniform: true })).toBeTruthy();
        expect(frameRefusal('last', 'seg-3', { width: 0, height: 0, uniform: false })).toBeTruthy();
    });
});

describe('t_18f6aaa4 runFrameExport — the guard is wired BEFORE the Bin and the card', () => {
    it('THROWS the refusal and writes NOTHING for a 1×1 black grab (the shipped bug)', async () => {
        const { surface, placed, put } = makeSurface({
            captureFrame: async () => new Blob(['x'], { type: 'image/png' }),
            inspectFrame: async () => ({ width: 1, height: 1, uniform: true }),
        });
        await expect(runFrameExport(surface, 'seg-mvkecthl-sf2q60', 'last')).rejects.toBeInstanceOf(FrameExportRefused);
        await expect(runFrameExport(surface, 'seg-mvkecthl-sf2q60', 'last')).rejects.toThrow(/read the last frame of shot seg-mvkecthl-sf2q60/);
        // House law: NO card, NO Bin entry on a refused grab.
        expect(put).not.toHaveBeenCalled();
        expect(placed).not.toHaveBeenCalled();
    });

    it('saves a REAL picture and reports its true pixel size to the caller', async () => {
        const { surface, put, placed } = makeSurface();
        const out = await runFrameExport(surface, 'seg-7', 'last');
        expect(out).not.toBeNull();
        expect(out!.width).toBe(1920);
        expect(out!.height).toBe(1080);
        expect(put).toHaveBeenCalledTimes(1);
        expect(placed).toHaveBeenCalledTimes(1);
    });

    it('refuses a full-size all-black grab too (uniform, never filed behind a green success)', async () => {
        const { surface, put, placed } = makeSurface({
            inspectFrame: async () => ({ width: 1280, height: 720, uniform: true }),
        });
        await expect(runFrameExport(surface, 'seg-4', 'first')).rejects.toThrow(/one flat colour/);
        expect(put).not.toHaveBeenCalled();
        expect(placed).not.toHaveBeenCalled();
    });
});

describe('t_2f9dcdbe the CHAIN is gone from the source', () => {
    it('has no chainFrom/chain-in logic left outside the load-ignore note', () => {
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).not.toMatch(/chainFrom|chain-in|chained/i);

        const graph = read('src/components/vpb/MuybridgeNodeGraph.tsx');
        // The graph must not reference chain data — but it must keep the load-ignore scrub on the way in.
        expect(graph).not.toMatch(/chainFrom|chainIn/);
    });

    it('drops legacy chain fields on load without crashing (old projects still open)', () => {
        // A burned-in old record — note `chained` / `chainFrom` no longer exist on the shape.
        const legacy = {
            number: 3,
            label: '2A',
            wiredStart: 'seg-a',
            chained: true,
            chainFrom: 'seg-previous',
        } as Record<string, unknown>;
        const scrubbed = scrubWiredInfo(legacy);
        expect(scrubbed).toEqual({ number: 3, label: '2A', wiredStart: 'seg-a' });
        expect('chainFrom' in scrubbed).toBe(false);
        expect('chained' in scrubbed).toBe(false);

        // Junk also loads cleanly — never a crash.
        expect(scrubWiredInfo(null)).toEqual({});
        expect(scrubWiredInfo(undefined)).toEqual({});
        expect(scrubWiredInfo('nope')).toEqual({});
    });
});
