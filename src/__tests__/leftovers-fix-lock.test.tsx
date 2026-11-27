// @vitest-environment jsdom
/* leftovers-fix LOCK (autopilot step 7, fix round 1 — live Leo test 2026-11-26, all $0).
   A — the AD's Generate sheet offers the film shapes (SHOT_ASPECTS incl. 4:5 / 2.39:1); 2.39:1 opens as 2.39:1 and the size
       line says the TRIMMED pixels (shape-fit, the Storyboard's path); an asked shape it can't offer is said, never a quiet 16:9.
   B — three same-named canvas cards ("Shot 1A's Upscale (Topaz …, v1)"): the bracket words tell them apart.
   C — sendShotsToTimeline on a shot already on the board = a true no-op success naming where it sits.
   No paid calls anywhere in this file. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key', openrouterKey: 'o-key' }), getUserApiKey: () => undefined }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { GenerateSheet } from '@/components/assistant-director/GenerateSheet';
import { makeImageCell } from '@/lib/image-tools/picture-cell';
import { SHOT_ASPECTS } from '@/lib/aspect-options';
import { groundTarget, type LookupWorld } from '@/lib/assistant-director/ad-lookup';
import type { CanvasCardRow } from '@/components/vpb/ltx/muybridge-handle';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { createProject, createScene, createShotRow } from '@/lib/schema';
import type { Segment } from '@/lib/segments';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { registerMuybridgeReader, registerSegmentAdder, registerShotTimelineSender, registerStoryboardPictures, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';

const NB2 = 'fal-nano-banana|nano-banana-2';

describe('A — the Generate sheet keeps the asked film shape', () => {
    let el: HTMLDivElement; let root: Root;
    beforeEach(() => {
        globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as unknown as typeof fetch;
        document.body.innerHTML = '';
        el = document.createElement('div'); document.body.appendChild(el);
        root = createRoot(el);
    });
    const mount = async (aspectRatio: string) => {
        const onGenerate = vi.fn();
        await act(async () => { root.render(<GenerateSheet initialPrompt="Leo's bedroom at night, moonlight on the rocket pyjamas." want={NB2} aspectRatio={aspectRatio} onGenerate={onGenerate} onClose={() => {}} />); });
        return onGenerate;
    };
    const chips = () => [...document.querySelectorAll('.ad-gen-sheet .ad-gen-chip')].map((b) => b.textContent);
    const activeChip = () => [...document.querySelectorAll('.ad-gen-sheet .ad-gen-chip.st-menu-item--active')].map((b) => b.textContent);

    it('every film shape is offered (4:5 and 2.39:1 too)', async () => {
        await mount('16:9');
        for (const a of SHOT_ASPECTS) expect(chips(), a.v).toContain(a.v);
    });
    it('2.39:1 asked → 2.39:1 picked, the size line = the trimmed real pixels, Generate sends 2.39:1', async () => {
        const onGenerate = await mount('2.39:1');
        expect(activeChip()).toContain('2.39:1');
        const want = makeImageCell(NB2, '2.39:1', 'hd');
        expect(want.send.trimTo).toBe('2.39:1');
        const px = document.querySelector('[data-testid="ad-gen-pixels"]')?.textContent ?? '';
        expect(px).toBe(want.text);
        expect(px).toMatch(/^\d+×\d+ — .*made at 21:9.*trimmed to 2\.39:1/);
        const [w, h] = px.split(' ')[0].split('×').map(Number);
        expect(Math.abs(w / h - 2.39)).toBeLessThan(0.01);
        await act(async () => { ([...document.querySelectorAll('.ad-gen-sheet button')].find((b) => b.textContent?.trim() === 'Generate') as HTMLElement).click(); });
        expect(onGenerate).toHaveBeenCalledWith(expect.objectContaining({ aspectRatio: '2.39:1', providerId: NB2 }));
    });
    it('a shape the sheet cannot offer is said in one plain line — never a quiet 16:9', async () => {
        await mount('7:3');
        expect(document.querySelector('[data-testid="ad-gen-shape-note"]')?.textContent).toMatch(/7:3/);
    });
});

describe('B — same-named canvas cards are told apart by their bracket words', () => {
    const row = (id: string, name: string): CanvasCardRow => ({ id, kind: 'tool:upscale', name, state: 'made', into: [], out: [], x: 0, y: 0, line: '' } as unknown as CanvasCardRow);
    const w = { project: null, segments: [], canvas: [
        row('up-p2', "Shot 1A's Upscale (Topaz Precision, v2)"),
        row('up-p1', "Shot 1A's Upscale (Topaz Precision, v1)"),
        row('up-c1', "Shot 1A's Upscale (Topaz Creative, v1)"),
    ] } as unknown as LookupWorld;
    const g = (id: string, latest: string) => groundTarget('canvas-card', { id } as never, w, { latest, recent: '', recentAD: '', onScreen: [] })?.grounded;
    it('the live words: "Topaz Creative (v1)" names the Creative card', () => {
        expect(g('up-c1', 'Topaz Creative (v1). Put that card on the timeline with Add to timeline.')).toBe('named');
    });
    it('"the Creative one" → named', () => expect(g('up-c1', 'the Creative one')).toBe('named'));
    it('"Topaz Precision" alone fits two → asked', () => {
        expect(g('up-p1', 'Topaz Precision')).toBe('asked');
        expect(g('up-p2', 'Topaz Precision')).toBe('asked');
    });
    it('"v2" → the Precision v2', () => {
        expect(g('up-p2', 'send the v2 to the timeline')).toBe('named');
        expect(g('up-p1', 'send the v2 to the timeline')).toBe('asked');
    });
    it('"the upscale card" → asked', () => expect(g('up-c1', 'put the upscale card on the timeline')).toBe('asked'));
});

describe('C — a shot already on the board is a true no-op success', () => {
    const segs = () => useSegments.getState().segments;
    let placedN = 0;
    beforeEach(() => {
        const p = createProject('Leo');
        const sc = createScene('INT. LEO\'S BEDROOM - NIGHT', 0); sc.id = 'sc1';
        p.scenes = [sc];
        p.shotRows = [createShotRow('sc1', 0, 'Leo in bed.', { id: 'sr-a', durationSeconds: 5 }), createShotRow('sc1', 1, 'The window.', { id: 'sr-b', durationSeconds: 5 })];
        useProjectStore.setState({ project: p } as never);
        useSegments.getState().setAll([{ id: 'seg-a', timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', source: 'blank', prompt: '', status: 'idle', createdAt: 0, shotRowId: 'sr-a' } as unknown as Segment]);
        placedN = 0;
        const snap = { shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [{ id: 'V1', name: 'V1', kind: 'video', muted: false, locked: false }],
            clips: [], segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0 } as unknown as TimelineSnapshot;
        registerMuybridgeReader(() => ({ ...snap, segments: segs().map((x) => ({ id: x.id, start: x.start, end: x.start + x.duration })) }) as never);
        registerSegmentAdder((a) => {
            placedN++;
            const seg = { id: `seg-n${placedN}`, timelineId: 'tl1', trackId: 'V1', start: a.start, duration: a.duration ?? 5, job: 'text-to-video', source: 'blank', prompt: '', status: 'idle', createdAt: placedN } as unknown as Segment;
            useSegments.getState().add(seg);
            return { ok: true, segment: useSegments.getState().segments.find((s) => s.id === seg.id)! };
        });
        registerStoryboardPictures(() => ({ pictures: [], skipped: [] }) as never);
        registerShotTimelineSender(async () => ({ ok: false, reason: 'not used' }));
    });
    it('every asked shot already there → ok, names where it sits, nothing added', async () => {
        const r = await getADTool('sendShotsToTimeline')!.run({ shotIds: '1A' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/Shot 1A is already on the timeline at 0:00–0:05 — nothing added/);
        expect(segs()).toHaveLength(1);
    });
    it('a mix (one placed, one already there) keeps today\'s note', async () => {
        const r = await getADTool('sendShotsToTimeline')!.run({ shotIds: '1A,1B' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toContain('already on the Muybridge board as Shot 1A — not added twice');
        expect(segs()).toHaveLength(2);
    });
});
