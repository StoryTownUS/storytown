/* ═══════════════════════════════════════════════════════════════
   CARD SOURCE TAKE 2 lock (live 2026-12-10 ~19:45, after take-no-switch): "wire the Day to Night card to Take 1 and run it"
   → Take 16 at 1152 × 704, no fit. Cause: the card's `sourceTake` was recorded on Take 15 (the shown take when it was first
   wired) and NOTHING could re-wire it — the AD only switched the timeline (setClipVersion), which the card never reads.
   Locks: card wired to Take 1 (1472×624) while the shot's newest take is 1152×704 → the mocked maker receives Take 1's URL;
   a mocked 1152×704 result → the take fitted to 1472×624, maker original in the Bin. Driven through the AD's setToolCard
   `take` + makeToolCard AND the card's own Source pick (the SAME wireCardTake → the SAME send step, cardSendTake).
   Plus: the director's own timeline switch (setClipVersion) is never "⚠ Not asked for". Mocked: no ffmpeg/network/paid call.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { landChangeOutput, type LandChangeDeps } from '@/components/vpb/land-change-output';
import { cardSendTake, wireCardTake, sourceTakeWords, cardSourceTake } from '@/components/vpb/card-source-take';
import { takeFit } from '@/lib/shape-fit';
import { takeFitLogLine } from '@/lib/take-fit';

const T1 = { w: 1472, h: 624 };
const MADE = { w: 1152, h: 704 };
/** the rule's fit of a 1152×704 result to the 1472×624 shape: crop, never upscale past the made pixels */
const FIT = takeFit(MADE, T1)!.out;
const FITTED = `${FIT.w}x${FIT.h}`;
const read = (p: string) => readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const ENGINE = 'fal-ltx-quality-effects|ltx-2-3-quality-day-to-night';

/** Shot 1A's clip: Take 1 = the 1472×624 original (shown on the timeline), Takes 2–15 = Change it results, newest 1152×704. */
const REC = {
    kind: 'video', mediaKey: 'k-t1', savedMediaKey: 'k-t1', width: 1472, height: 624,
    takes: [
        { take: 1, key: 'k-t1', active: true, width: 1472, height: 624 },
        ...Array.from({ length: 14 }, (_, i) => ({ take: i + 2, key: `k-t${i + 2}`, active: false, width: 1152, height: 704 })),
    ],
};
const PX: Record<string, { width: number; height: number }> = Object.fromEntries(REC.takes.map(t => [`url:${t.key}`, { width: t.width, height: t.height }]));

function world() {
    const card = { id: 'mod-dn', type: 'modifierNode', data: { toolKey: 'relight', toolParams: { preferredProvider: ENGINE, prompt: 'night' } as Record<string, unknown>,
        sourceTake: { segmentId: 'seg-1a', key: 'k-t15' } } as Record<string, unknown> }; // the STALE record (live)
    const nodes = [card as { id: string; type?: string; data?: Record<string, unknown> }];
    const edges = [{ source: 'segment-seg-1a', target: 'mod-dn', targetHandle: 'image-in' }];
    const sentToMaker: string[] = [];
    const bin: Array<{ key: string; label: string; text: Promise<string> }> = [];
    const deps: LandChangeDeps = {
        fetchBlob: async () => new Blob(['maker'], { type: 'video/mp4' }),
        cacheUrl: (k) => `cache:${k}`,
        putMediaToBin: async (b, m) => { bin.push({ key: m.mediaKey, label: m.label ?? '', text: b.text() }); return m.mediaKey; },
        addSegmentVersion: async (segmentId, o) => {
            const { useSegments } = await import('@/stores/segment-store');
            useSegments.setState({ segments: useSegments.getState().segments.map(s => s.id === segmentId
                ? { ...s, versions: [...(s.versions ?? []), { id: `ver-${o.mediaKey}`, takeIndex: 15, mediaKey: o.mediaKey, name: o.name, madeBy: 'x', createdAt: 0 } as never] } : s) });
            return { ok: true };
        },
        binLabel: async () => 'SC1: 1A Day to Night',
        say: () => {},
        readShape: async (b) => ((await b.text()) === 'maker' ? MADE : null),
        fit: async (_b, m, s) => { const f = takeFit(m, s)!; return { blob: new Blob([`${f.out.w}x${f.out.h}`], { type: 'video/mp4' }) }; },
    };
    /** buildOnModifierRun's shot part, with the maker mocked: THE send step (cardSendTake) → the maker gets the URL → THE landing. */
    const makeIt = async (cardId: string) => {
        const sent = await cardSendTake(REC, 'seg-1a', nodes.find(n => n.id === cardId)?.data?.sourceTake,
            { resolve: async (k) => `url:${k}`, probe: async (u) => PX[u] ?? {} });
        if (!sent || 'error' in sent) return { ok: false, error: sent ? sent.error : 'no clip' };
        sentToMaker.push(sent.url);
        const mk = `mod-relight:p:${cardId}:t${sentToMaker.length}`;
        const r = await landChangeOutput({ outUrl: 'https://v3b.fal.media/made.mp4', mediaKey: mk, fallbackLabel: 'Relight',
            tool: { key: 'relight', label: 'Relight', outputMedia: 'video' }, shot: { segmentId: 'seg-1a', src: sent.src, engine: ENGINE },
            bin: { recipe: { tool: 'relight', params: {}, engine: 'x', timestamp: 0 }, recipeLine: 'Relight from Shot 1A' } }, deps);
        if (!r.ok) return { ok: false, error: r.error };
        card.data.results = [...((card.data.results as string[] | undefined) ?? []), mk];
        return { ok: true, ...(r.note ? { note: r.note } : {}), blob: r.blob };
    };
    return { card, nodes, edges, sentToMaker, bin, makeIt };
}

beforeEach(async () => {
    const { useSegments } = await import('@/stores/segment-store');
    useSegments.setState({ segments: [{ id: 'seg-1a', clipId: 'clip-1a', start: 0, duration: 5, job: 'image-to-video', versions: [] } as never] });
    const handle = await import('@/components/vpb/ltx/muybridge-handle');
    handle.registerClipKeyReader(() => REC);
});
afterEach(async () => {
    const handle = await import('@/components/vpb/ltx/muybridge-handle');
    handle.registerClipKeyReader(null);
    handle.registerPictureToolDoor(null as never);
    handle.registerToolCardRunDeps(null);
});

describe('the stale record is what went wrong live', () => {
    it('a card recorded on Take 15 sends Take 15 (1152×704) — the timeline showing Take 1 changes nothing', async () => {
        const w = world();
        await w.makeIt('mod-dn');
        expect(w.sentToMaker).toEqual(['url:k-t15']);
        expect(w.bin.map(b => b.label)).not.toContain('Relight · maker original 1152 × 704'); // "same shape" → no fit
    });
});

describe('the AD door: setToolCard take → makeToolCard', () => {
    it('wires Take 1, the Go-ahead names it, the maker gets Take 1, the take is fitted to the 1472×624 shape + maker original kept', async () => {
        const handle = await import('@/components/vpb/ltx/muybridge-handle');
        const w = world();
        const landed: Blob[] = [];
        const deps = { getNodes: () => w.nodes, getEdges: () => w.edges, clipKeyOfNode: () => undefined,
            updateCardData: (id: string, patch: Record<string, unknown>) => { const n = w.nodes.find(x => x.id === id)!; n.data = { ...n.data, ...patch }; } };
        handle.registerToolCardRunDeps(deps as never);
        handle.registerPictureToolDoor({ addToolCard: () => ({ ok: false, error: 'x' }), setParams: () => {}, read: (id: string) => w.nodes.find(n => n.id === id) ?? null,
            run: async (cardId: string) => { const r = await w.makeIt(cardId); if ('blob' in r && r.blob) landed.push(r.blob); return r; } } as never);
        const { setToolCard, makeToolCard } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const set = await setToolCard.run({ cardId: 'mod-dn', take: 1 }, undefined as never);
        expect(set.ok, set.message).toBe(true);
        expect(w.card.data.sourceTake).toEqual({ segmentId: 'seg-1a', key: 'k-t1' });
        expect(set.message).toMatch(/Source: Shot \w+ · Take 1 · 1472 × 624/);
        // the Go-ahead line names the take that will be sent
        const { changeCardAskWords } = await import('@/lib/assistant-director/ad-change-card');
        expect(await changeCardAskWords(w.card)).toMatch(/Source: Shot \w+ · Take 1 · 1472 × 624/);
        const r = await makeToolCard.run({ cardId: 'mod-dn' }, undefined as never);
        // the 1472×624 SHAPE (crop only — never an upscale past the made pixels)
        expect(FIT.w).toBeLessThanOrEqual(MADE.w);
        expect(Math.abs(FIT.w / FIT.h - T1.w / T1.h)).toBeLessThan(0.01);
        expect(r.ok, r.message).toBe(true);
        expect(w.sentToMaker).toEqual(['url:k-t1']);
        expect(await landed[0].text()).toBe(FITTED);
        expect(w.bin.some(b => b.label === 'Relight · maker original 1152 × 704')).toBe(true);
        expect(r.message).toContain(`${FIT.w} × ${FIT.h}`);
    });
    it('a take that is not on the shot is refused, nothing set', async () => {
        const handle = await import('@/components/vpb/ltx/muybridge-handle');
        const w = world();
        handle.registerToolCardRunDeps({ getNodes: () => w.nodes, getEdges: () => w.edges, clipKeyOfNode: () => undefined, updateCardData: () => { throw new Error('must not write'); } } as never);
        const { setToolCard } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setToolCard.run({ cardId: 'mod-dn', take: 40 }, undefined as never);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Take 40 is not on this shot/);
    });
});

describe('the button door: the card\'s Source pick → Make it', () => {
    it('picking Take 1 writes the SAME sourceTake; Make it sends Take 1 and fits to the 1472×624 shape', async () => {
        const w = world();
        const pick = wireCardTake(REC, 'seg-1a', 1);
        expect('error' in pick).toBe(false);
        if ('error' in pick) return;
        w.card.data.sourceTake = pick.sourceTake; // what the card's updateNodeData writes
        const r = await w.makeIt('mod-dn');
        expect(w.sentToMaker).toEqual(['url:k-t1']);
        expect(r.ok && 'blob' in r && await r.blob!.text()).toBe(FITTED);
        expect(w.bin[0].label).toBe('Relight · maker original 1152 × 704');
        expect(sourceTakeWords(cardSourceTake(REC, 'seg-1a', w.card.data.sourceTake))).toBe('Source: Take 1 · 1472 × 624');
    });
    it('the card face draws the pick through wireCardTake and the line through sourceTakeWords; the graph sends through cardSendTake', () => {
        const m = read('components/vpb/MuybridgeModifierNode.tsx');
        expect(m).toContain('const w = wireCardTake(shotRec, segId, n);');
        expect(m).toContain('updateNodeData(nodeId, { sourceTake: w.sourceTake })');
        expect(m).toContain('data-testid="change-src-take"');
        expect(m).toContain('sourceTakeWords(');
        expect(read('components/vpb/MuybridgeNodeGraph.tsx')).toContain('await cardSendTake(');
        expect(read('lib/assistant-director/ad-change-card.ts')).toContain('const w = wireCardTake(');
    });
});

describe('the fit compares against the file actually SENT (probed), and says one dev line', () => {
    it('the probe wins over a wrong record', async () => {
        const wrongRec = { ...REC, takes: REC.takes.map(t => t.take === 1 ? { ...t, width: 1152, height: 704 } : t) };
        const s = await cardSendTake(wrongRec, 'seg-1a', { segmentId: 'seg-1a', key: 'k-t1' }, { resolve: async k => `url:${k}`, probe: async u => PX[u] });
        expect(s && !('error' in s) && s.src).toEqual(T1);
    });
    it('take-fit dev line: fitted / skipped (why)', async () => {
        const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
        const w = world();
        w.card.data.sourceTake = { segmentId: 'seg-1a', key: 'k-t1' };
        await w.makeIt('mod-dn');
        expect(spy).toHaveBeenCalledWith(`take-fit: sent 1472×624, made 1152×704 → fitted ${FIT.w}×${FIT.h}`);
        spy.mockRestore();
        expect(takeFitLogLine(MADE, MADE, { blob: new Blob(), note: null, failed: false })).toBe('take-fit: sent 1152×704, made 1152×704 → skipped (same shape as the sent clip)');
        expect(takeFitLogLine(null, MADE, { blob: new Blob(), note: 'x', failed: true })).toMatch(/skipped \(the sent clip's size could not be read\)/);
    });
});

describe('the director\'s own timeline switch is never "⚠ Not asked for"', () => {
    it('setClipVersion names the shot\'s timeline clip and card → the clip change is asked', async () => {
        const handle = await import('@/components/vpb/ltx/muybridge-handle');
        const { useSegments } = await import('@/stores/segment-store');
        useSegments.setState({ segments: [{ id: 'seg-1a', clipId: 'clip-1a', start: 0, duration: 5, job: 'image-to-video', currentVersionId: 'v15',
            versions: [{ id: 'v1', takeIndex: 0, mediaKey: 'k-t1', name: 'Original', madeBy: 'x', createdAt: 0 }, { id: 'v15', takeIndex: 14, mediaKey: 'k-t15', name: 'Day to Night', madeBy: 'x', createdAt: 1 }] } as never] });
        handle.registerSegmentVersionSwitcher(() => ({ ok: true }) as never);
        const { setClipVersion } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = await setClipVersion.run({ segmentId: 'seg-1a', versionId: 'v1' }, undefined as never);
        handle.registerSegmentVersionSwitcher(null);
        expect(r.ok, r.message).toBe(true);
        const { idsIn, unasked } = await import('@/lib/assistant-director/ad-world');
        const named = idsIn({ segmentId: 'seg-1a', versionId: 'v1' }, r.data);
        const changes = [
            { key: 'timeline.clips[clip-1a]', before: '{"takeIndex":14}', after: '{"takeIndex":0}' },
            { key: 'canvas.nodes[segment-seg-1a]', before: '{"a":1}', after: '{"a":2}' },
            { key: 'segments[seg-1a]', before: '{"c":"v15"}', after: '{"c":"v1"}' },
        ];
        expect(unasked(changes, named)).toEqual([]);
        // never a `clipId` claim (the landing check would read it as "a new file is on the clip")
        expect(r.data).not.toHaveProperty('clipId');
    });
});
