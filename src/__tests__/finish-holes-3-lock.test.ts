// @vitest-environment jsdom
/* G-1..G-7 lock (Axon live 2026-11-24, ~/StoryTown/handoffs/klotho-run1-holes.md "- G-1" … "- G-7"). No paid call:
   every check here is a read, a pure line, or a plan — nothing reaches route().
   G-1 a canvas tool card is named in plain words (shot + card + engine + version), never its id or its canvas spot
   G-2 setToolCard's check compares the card's engine by ID (the one the words were matched to), never the typed words
   G-3 the Finish the film pay card: what runs (step + engine + pixels), then the shots; no double period
   G-4 the card counts come from ONE read, by card id
   G-5 lives in finish-holes-2-lock (switchTimeline's reply names, never ids)
   G-6 a new shot takes the film's own 2.39:1 (the shot card's shape words, no fixed enum)
   G-7 a Text to Video shot with no picture is made from its words on a First-frame-only engine */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ nodes: [] as Array<{ id: string; type?: string; data: Record<string, unknown> }> }));
vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    getCanvasCardDoors: () => ({ read: (id: string) => h.nodes.find((n) => n.id === id) ?? null }),
    getToolCardRunDeps: () => ({ getNodes: () => h.nodes }),
}));

import { plainCardNames, rememberCardNames, plainNamesNow, __setShotReader } from '@/lib/assistant-director/ad-plain-names';
import { toolCardPlainName, cardCounts } from '@/lib/assistant-director/ad-tool-card-read';
import { canvasCardRows } from '@/lib/assistant-director/ad-canvas-read';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { withEngine } from '@/lib/assistant-director/ad-executor';
import { finishCardLines } from '@/lib/assistant-director/ad-finish-film-tool';
import { shotShapeArg, makeSegment, addShot } from '@/lib/assistant-director/ad-muybridge-tools';
import { useSegments } from '@/stores/segment-store';
import type { BudgetVerdict } from '@/lib/assistant-director/ad-budget';
import type { FinishPlan, FinishLists } from '@/components/vpb/ltx/finish-film';

const TOPAZ = { manifestId: 'fal-topaz-video', modelId: 'topaz-precision' };

beforeEach(() => { h.nodes = []; __setShotReader(null); });

describe('G-1 — a tool card is named in plain words', () => {
    it('THE name = shot + card + engine + version', () => {
        const node = { id: 'upscale-1795479582601', type: 'upscaleNode', data: { engine: { manifestId: 'fal-seedvr', modelId: 'seedvr2' }, resultMediaKey: 'k2', versions: [{ mediaKey: 'k1' }, { mediaKey: 'k2' }] } };
        expect(toolCardPlainName(node, 'Shot 1A')).toMatch(/^Shot 1A's Upscale \(SeedVR2[^,]*, v2\)$/);
        expect(toolCardPlainName({ id: 'refine-1', type: 'refineNode', data: {} }, null)).toBe('Refine Details (no engine picked)');
    });
    it('every shown line swaps a card id for its name ("that card" before any read) — ids stay in tool args', () => {
        rememberCardNames([['upscale-1795479582601', "Shot 1A's Upscale (Topaz Precision, v2)"]]);
        expect(plainCardNames('Which one — upscale-1795479582601 or upscale-1795479582999?'))
            .toBe("Which one — Shot 1A's Upscale (Topaz Precision, v2) or that card?");
        expect(plainCardNames("Shot 1A's Upscale (Topaz Precision, v2) (id upscale-1795479582601) is set."))
            .toBe("Shot 1A's Upscale (Topaz Precision, v2) is set.");
        expect(plainNamesNow('I set card upscale-1795479582601.')).toBe("I set Shot 1A's Upscale (Topaz Precision, v2).");
    });
    it('readCanvas names a tool card plainly and never prints its canvas spot', () => {
        useSegments.setState({ segments: [{ id: 's1', timelineId: 't', start: 0, end: 4 }] as never });
        const nodes = [
            { id: 'segment-s1', type: 'segmentNode', data: {}, position: { x: 0, y: 0 } },
            { id: 'upscale-1795479582601', type: 'upscaleNode', data: { engine: TOPAZ }, position: { x: 600, y: 364 } },
        ];
        const rows = canvasCardRows(nodes as never, [{ source: 'segment-s1', target: 'upscale-1795479582601', targetHandle: 'clip-in' }] as never, {
            segments: [{ id: 's1' }], shotName: () => 'Shot 1A', bibleName: () => undefined, stillSize: () => null, mediaCardType: () => null,
            sourceShotOf: () => 's1',
        });
        const up = rows.find((r) => r.id === 'upscale-1795479582601')!;
        expect(up.name).toMatch(/^Shot 1A's Upscale \(/);
        expect(up.line).not.toMatch(/\bat 600,364\b|600,364/);
        expect([up.x, up.y]).toEqual([600, 364]); // the spot stays in data (addCanvasCard x/y)
    });
});

describe('G-2 — the engine check compares by id', () => {
    it('setToolCard asked by the words "topaz-precision" holds when the card shows the id those words were matched to', async () => {
        h.nodes = [{ id: 'upscale-1', type: 'upscaleNode', data: { engine: TOPAZ } }];
        const r = { ok: true, message: 'Set', data: { cardId: 'upscale-1', changed: true, engine: TOPAZ } };
        const v = await CONFIRMS.setToolCard({ cardId: 'upscale-1', engine: 'topaz-precision' }, r, { changes: [{ key: 'canvas.nodes[upscale-1].data' }] } as never);
        expect(v.ok, v.ok ? '' : (v as { why?: string }).why).toBe(true);
        // a card on ANOTHER engine still fails, by id
        h.nodes = [{ id: 'upscale-1', type: 'upscaleNode', data: { engine: { manifestId: 'fal-seedvr', modelId: 'seedvr2' } } }];
        expect((await CONFIRMS.setToolCard({ cardId: 'upscale-1', engine: 'topaz-precision' }, r, { changes: [] } as never)).ok).toBe(false);
    }, 15_000);
});

describe('G-3 — the Finish the film pay card', () => {
    const plan = {
        sourceTimelineId: 't', sourceTimelineName: 'Timeline', totalUsd: 1.2, unpriced: 0, runs: 2,
        shots: [1, 2].map((i) => ({ clipId: `c${i}`, segmentId: `s${i}`, name: `Shot ${i}`, seconds: 4,
            steps: [{ kind: 'upscale', name: 'Upscale', engine: TOPAZ, settings: { width: 3840, height: 1608 }, usd: 0.6, note: 'Topaz Precision makes 3840 × 1606, a little smaller.' }] })),
    } as unknown as FinishPlan;
    const lists = { engines: { upscale: [{ ...TOPAZ, name: 'Topaz Precision' }] } } as unknown as FinishLists;
    it('says what runs (step + engine + real pixels), then the shots — "Engine" is never on the shot count', () => {
        const c = finishCardLines(lists, plan);
        expect(c.lines).toBe('Runs: Upscale on Topaz Precision at 3840 × 1608. Size: Topaz Precision makes 3840 × 1606, a little smaller.\nShots: 2 of 2 on V1 — 2 paid runs, one at a time.');
        const card = withEngine('Finish the film? Go ahead?', { engine: c.runs, lines: c.lines } as BudgetVerdict);
        expect(card).not.toMatch(/Engine:/);
        expect(card).not.toMatch(/\.\./);
    });
    it('the ONE join: engine words that end a sentence get no second period', () => {
        expect(withEngine('Go ahead?', { engine: 'Topaz Precision — it makes a little smaller.' } as BudgetVerdict)).toBe('Go ahead? Engine: Topaz Precision — it makes a little smaller.');
        expect(withEngine('Go ahead?', { engine: 'Kling 4.0 · fal' } as BudgetVerdict)).toBe('Go ahead? Engine: Kling 4.0 · fal.');
    });
});

describe('G-4 — counts from one read, by id', () => {
    it('counts each shot\'s cards by card id', () => {
        const c = (id: string, name: string, from: string) => ({ id, name, from });
        expect(cardCounts([c('u1', 'Upscale', 'from Shot 1A'), c('u2', 'Upscale', 'from Shot 1A'), c('u3', 'Upscale', 'from Shot 1A'), c('g1', 'Grade', 'from Shot 1A'), c('m1', 'Merge', 'nothing wired in')]))
            .toBe('Count: Shot 1A — 3 Upscale, 1 Grade; no shot — 1 Merge.');
    });
});

describe('G-6 — a new shot takes the film\'s own shape', () => {
    it('2.39:1 passes, words normalise, a non-shape is refused; no fixed enum on either door', () => {
        const a: Record<string, unknown> = { aspect: '2.39:1' };
        expect(shotShapeArg(a)).toBeNull();
        expect(a.aspect).toBe('2.39:1');
        const v: Record<string, unknown> = { aspect: 'vertical' };
        expect(shotShapeArg(v)).toBeNull();
        expect(v.aspect).toBe('9:16');
        const f: Record<string, unknown> = { aspect: 'film' };
        expect(shotShapeArg(f)).toBeNull();
        expect('aspect' in f).toBe(false);
        expect(shotShapeArg({ aspect: 'cinemascope-ish' })).toMatch(/not a frame shape/);
        for (const t of [makeSegment, addShot]) {
            const p = t.params.find((x) => x.id === 'aspect')!;
            expect(p.type).toBe('string');
            expect(p.options).toBeUndefined();
        }
    });
});

describe('G-7 — Text to Video is made from its words, never forced onto a first frame', () => {
    it('a linked Text to Video shot with no picture on LTX 2.5 Fast (First frame its only tool) → no package stop', async () => {
        const { createProject, createScene, createShotRow } = await import('@/lib/schema');
        const { useProjectStore } = await import('@/stores/project-store');
        const { segmentVideoPlan } = await import('@/components/vpb/ltx/shot-video-plan-now');
        const p = createProject('G7');
        const sc = createScene('INT. KITCHEN - NIGHT', 0); sc.id = 'sc1';
        p.scenes = [sc];
        p.shotRows = [createShotRow('sc1', 0, 'She waits', { id: 'sr-1c' } as never)];
        useProjectStore.setState({ project: p as never });
        const seg = { id: 'seg-1c', timelineId: 't', trackId: 'v1', start: 0, duration: 5, job: 'text-to-video', source: { kind: 'words' },
            prompt: 'She waits by the window.', status: 'empty', createdAt: 0, updatedAt: 0, shotRowId: 'sr-1c' } as never;
        const LTX = 'ltx-direct|ltx-2-5-fast';
        expect(segmentVideoPlan(seg, LTX)).toBeNull(); // the shot's own mode (words) runs — no "can't start from its first frame"
        // the director's own First frame pick still needs the picture (VIDEO-J2 unchanged)
        expect(segmentVideoPlan({ ...(seg as object), startFrom: 'first-frame' } as never, LTX)?.stop?.message).toMatch(/has no picture yet/);
    });
});
