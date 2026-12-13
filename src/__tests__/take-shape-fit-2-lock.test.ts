/* ═══════════════════════════════════════════════════════════════
   TAKE SHAPE FIT 2 lock (owner 2026-12-10, live: Day to Night via the AD on Shot 1A → "a NEW TAKE … 1152×704", no fit,
   no maker original). Cause: Shot 1A was SHOWING Take 13 (1152×704) while the reused card held its stale 1280×720 clip
   URL — the card sent the 1280×720 take, the fit read the shown 1152×704 take as "the source" → nothing to fit.
   Locks: (1) the REAL Change it landing (land-change-output, the one buildOnModifierRun calls) with a mocked 1152×704
   result from a 1280×720 source → take 1280×720 + maker original in the Bin; (2) the SAME through the AD's makeToolCard
   (runChangeCard → picture-tool door); (3) the run sends the shown take and the fit reads THAT file's pixels; (4) the
   Go-ahead promises the final pixels from the same fit math; (5) a card's empty-engine seed is not "Not asked for".
   Mocked: no ffmpeg, no network, no paid call.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { landChangeOutput, type LandChangeDeps } from '@/components/vpb/land-change-output';
import { takeFit } from '@/lib/shape-fit';

const SRC = { w: 1280, h: 720 };
const MADE = { w: 1152, h: 704 };
const read = (p: string) => readFileSync(path.resolve(__dirname, '..', p), 'utf8');

/** The landing's deps, mocked: the maker's file says "maker", a fitted file carries its planned pixels as its text. */
function mockDeps(onTake?: (segmentId: string, mediaKey: string) => void) {
    const bin: Array<{ key: string; label: string; text: Promise<string> }> = [];
    const takes: Array<{ segmentId: string; mediaKey: string; name: string; keepShown?: boolean }> = [];
    const deps: LandChangeDeps = {
        fetchBlob: async () => new Blob(['maker'], { type: 'application/octet-stream' }), // a CDN's untyped file
        cacheUrl: (k) => `cache:${k}`,
        putMediaToBin: async (b, m) => { bin.push({ key: m.mediaKey, label: m.label ?? '', text: b.text() }); return m.mediaKey; },
        addSegmentVersion: async (segmentId, o) => { takes.push({ segmentId, mediaKey: o.mediaKey, name: o.name, keepShown: o.keepShown }); onTake?.(segmentId, o.mediaKey); return { ok: true }; },
        binLabel: async () => 'SC1: 1A Relight',
        say: () => {},
        readShape: async (b) => ((await b.text()) === 'maker' ? MADE : null),
        fit: async (_b, m, s) => { const f = takeFit(m, s)!; return { blob: new Blob([`${f.out.w}x${f.out.h}`], { type: 'video/mp4' }) }; },
    };
    return { deps, bin, takes };
}
const args = (mediaKey = 'mod-relight:p:card-1:t1') => ({
    outUrl: 'https://v3b.fal.media/made.mp4', mediaKey, fallbackLabel: 'Relight — card-1',
    tool: { key: 'relight', label: 'Relight', outputMedia: 'video' },
    shot: { segmentId: 'seg-1a', src: SRC, engine: 'fal-ltx-quality-effects|ltx-2-3-quality-day-to-night' },
    bin: { recipe: { tool: 'relight', params: {}, engine: 'fal-ltx-quality-effects', timestamp: 0 }, recipeLine: 'Relight from Shot 1A' },
});

describe('1 · the REAL Change it landing: 1152×704 from a 1280×720 source', () => {
    it('take = 1280×720, the maker original kept in the Bin, the note says the final pixels', async () => {
        const { deps, bin, takes } = mockDeps();
        const r = await landChangeOutput(args(), deps);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(await r.blob.text()).toBe('1280x720');
        expect(r.note).toContain('1280 × 720 (made at 1152 × 704, cropped to your shot)');
        expect(bin.map((b) => b.label)).toEqual(['Relight · maker original 1152 × 704', 'SC1: 1A Relight']);
        expect(await bin[0].text).toBe('maker');            // the maker's untouched file
        expect(await bin[1].text).toBe('1280x720');         // the take's file = the fitted one
        expect(takes).toEqual([{ segmentId: 'seg-1a', mediaKey: 'mod-relight:p:card-1:t1', name: 'Relight', keepShown: true }]);
    });
    it('the fit\'s source = the SENT clip — the same 1152×704 sent means nothing to fit (and nothing claimed)', async () => {
        const { deps, bin } = mockDeps();
        const r = await landChangeOutput({ ...args(), shot: { ...args().shot, src: MADE } }, deps);
        expect(r.ok && r.note).toBeNull();
        expect(bin.map((b) => b.label)).toEqual(['SC1: 1A Relight']);
    });
});

describe('2 · the SAME landing through the AD\'s makeToolCard (runChangeCard → the picture-tool door)', () => {
    beforeEach(async () => {
        const { useSegments } = await import('@/stores/segment-store');
        useSegments.setState({ segments: [{ id: 'seg-1a', clipId: 'clip-1a', start: 0, duration: 5, job: 'image-to-video', versions: [] } as never] });
    });
    it('makeToolCard on a Day to Night card → a 1280×720 take on the shot + the maker original in the Bin + the AD says it', async () => {
        const handle = await import('@/components/vpb/ltx/muybridge-handle');
        const { useSegments } = await import('@/stores/segment-store');
        const card = { id: 'mod-dn', type: 'modifierNode', data: { toolKey: 'relight', toolParams: { preferredProvider: 'fal-ltx-quality-effects|ltx-2-3-quality-day-to-night', prompt: 'night' } as Record<string, unknown> } as Record<string, unknown> };
        const nodes = [card as { id: string; type?: string; data?: Record<string, unknown> }];
        const edges = [{ source: 'segment-seg-1a', target: 'mod-dn', targetHandle: 'image-in' }];
        const landedBlobs: Blob[] = [];
        const { deps, bin } = mockDeps((segmentId, mediaKey) => useSegments.setState({ segments: useSegments.getState().segments.map((s) => s.id === segmentId
            ? { ...s, versions: [...(s.versions ?? []), { id: 'ver-new', takeIndex: 14, mediaKey, name: 'Relight', madeBy: 'x', createdAt: 0 } as never] } : s) }));
        handle.registerPictureToolDoor({
            addToolCard: () => ({ ok: false, error: 'x' }), setParams: () => {}, read: (id: string) => nodes.find((n) => n.id === id) ?? null,
            // the canvas's buildOnModifierRun: run (mocked maker answer) → THE landing → the card's results
            run: async (cardId: string) => {
                const r = await landChangeOutput(args(`mod-relight:p:${cardId}:t1`), deps);
                if (!r.ok) return { ok: false, error: r.error };
                landedBlobs.push(r.blob);
                card.data.results = [`mod-relight:p:${cardId}:t1`];
                nodes.push({ id: `mod-${cardId}-0-x`, type: 'importNode', data: {} });
                return { ok: true, ...(r.note ? { note: r.note } : {}) };
            },
        } as never);
        handle.registerToolCardRunDeps({ getNodes: () => nodes, getEdges: () => edges, updateCardData: () => {}, clipKeyOfNode: () => undefined } as never);
        const { makeToolCard } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await makeToolCard.run({ cardId: 'mod-dn' }, undefined as never);
        handle.registerPictureToolDoor(null as never);
        handle.registerToolCardRunDeps(null);
        expect(r.ok, r.message).toBe(true);
        expect(await landedBlobs[0].text()).toBe('1280x720');
        expect(bin.some((b) => b.label === 'Relight · maker original 1152 × 704')).toBe(true);
        expect(r.message).toContain('NEW TAKE');
        expect(r.message).toContain('1280 × 720 (made at 1152 × 704, cropped to your shot)');
        // what the make itself touched is named → asked (the shot card, its clip, the result card)
        expect(r.data).toMatchObject({ segmentId: 'seg-1a', shotCardId: 'segment-seg-1a', takeClipId: 'clip-1a', resultCardIds: ['mod-mod-dn-0-x'] });
    });
});

describe('3 · one landing, and it fits against the take that was SENT', () => {
    it('buildOnModifierRun lands through land-change-output (no second copy of the fit)', () => {
        const g = read('components/vpb/MuybridgeNodeGraph.tsx');
        expect(g).toContain('landChangeOutput(');
        expect(g).not.toContain('fitLandedTake(');
        expect(g).not.toContain('await addSegmentVersion(shotSeg.id');
        // take-no-switch (supersedes "sends the SHOWN take"): a shot-wired card sends the take it is WIRED to (recorded by
        // id, card-source-take); the fit's source is that take's pixels (else the sent file probed)
        // card-source-take-2: the send step is card-source-take `cardSendTake` — the fit's source is the SENT file probed
        expect(g).toContain('await cardSendTake(');
        expect(g).toContain('src: sentSrc,');
        // a new / switched take re-resolves the cards' clip (the Go-ahead reads that)
        expect(g).toMatch(/currentVersionId \?\? '' : '';/);
    });
    it('the clip menu / AD changeClip lands through the SAME landChangeTake', () => {
        const u = read('components/vpb/ltx/use-clip-ai.ts');
        expect(u).toContain('landChangeTake({');
        expect(u).toContain('addTake(clip, asset, takeUrl,');
        expect(read('components/vpb/land-change-output.ts')).toContain('landChangeTake({');
    });
});

describe('4 · the Go-ahead promises the final pixels (the same fit math)', () => {
    it('Day to Night from 1280×720 (no size from the price door) → "1280 × 720 (made at 1152 × 704, cropped to your shot)"', async () => {
        const { changeMadeSize, changeSizeLabel } = await import('@/components/vpb/run-modifier');
        const cell = { sizeText: null, run: { manifestId: 'fal-ltx-quality-effects', modelId: 'ltx-2-3-quality-day-to-night' }, send: {} };
        expect(changeSizeLabel(changeMadeSize(cell, SRC), SRC)).toBe('1280 × 720 (made at 1152 × 704, cropped to your shot)');
        expect(changeSizeLabel(changeMadeSize({ ...cell, run: { manifestId: 'fal-ltx', modelId: 'ltx-2-5-shot-edit' } }, SRC), SRC)).toBe('1280 × 720 (made at 1152 × 704, cropped to your shot)');
        // never a guess for a source size no run was measured on, nor for another size setting
        expect(changeMadeSize(cell, { w: 1920, h: 816 })).toBeNull(); // change-it-polish-3: 1472×624 IS measured now (12-10 rerun)
        expect(changeMadeSize({ ...cell, send: { resolution: '480p' } }, SRC)).toBeNull();
        // the price door's own W×H wins
        expect(changeMadeSize({ ...cell, sizeText: '1280×736' }, SRC)).toEqual({ w: 1280, h: 736 });
    });
    it('ad-budget + the card\'s Size rows read changeMadeSize', () => {
        // change-it-polish-3: on the SENT size when a short take is scaled up to the engine's floor
        expect(read('lib/assistant-director/ad-budget.ts')).toContain('rm.changeMadeSize(c, up ?? src)');
        expect(read('components/vpb/run-modifier.ts')).toContain('const size = changeMadeSize(c, up ?? src);');
    });
});

describe('5 · the before/after check: card upkeep is not "Not asked for"', () => {
    it('an empty engine filled on mount is upkeep; a real engine change still counts', async () => {
        const { isCardEngineSeed, unasked, changeDetailLine } = await import('@/lib/assistant-director/ad-world');
        const node = (tp: Record<string, unknown>, extra: Record<string, unknown> = {}) => JSON.stringify({ id: 'mod-x', type: 'modifierNode', position: { x: 0, y: 0 }, data: { toolKey: 'vfx', toolParams: tp, ...extra } });
        const seed = { key: 'canvas.nodes[mod-x]', before: node({ prompt: 'a' }), after: node({ prompt: 'a', preferredProvider: 'fal-ltx|ltx-2-5-shot-edit' }) };
        const matte = { key: 'canvas.nodes[matte-1]', before: JSON.stringify({ id: 'matte-1', data: {} }), after: JSON.stringify({ id: 'matte-1', data: { engine: { manifestId: 'fal-x', modelId: 'y' } } }) };
        const real = { key: 'canvas.nodes[mod-x]', before: node({ preferredProvider: 'runway|aleph2' }), after: node({ preferredProvider: 'fal-ltx|ltx-2-5-shot-edit' }) };
        const words = { key: 'canvas.nodes[mod-x]', before: node({}), after: node({ preferredProvider: 'fal-ltx|ltx-2-5-shot-edit', prompt: 'b' }) };
        expect(isCardEngineSeed(seed)).toBe(true);
        expect(isCardEngineSeed(matte)).toBe(true);
        expect(isCardEngineSeed(real)).toBe(false);
        expect(isCardEngineSeed(words)).toBe(false);
        expect(unasked([seed, matte, real], new Set())).toEqual([real]);
        // the dev line names the card and the field
        expect(changeDetailLine(real)).toBe('canvas.nodes[mod-x] data.toolParams.preferredProvider');
        expect(read('lib/assistant-director/ad-executor.ts')).toMatch(/console\.warn\(`\[ad-executor\] \$\{toolKey\} NOT ASKED FOR \(dev\)/);
    });
});
