/* H-RUN-92 (live paid test 2026-11-11): the AD's first voice run (generateVoice → makeShotAtEnd → the shot
   card's Make it) was reported as changing storyboard card shot-0 "unasked". Nothing wrote shot-0: the run ends
   with showShotOnCanvas, the canvas pans onto the new sound card, and the canvas runs React Flow's
   `onlyRenderVisibleElements` — shot-0, off-screen until then, got MEASURED for the first time (width/height
   undefined → 480×…). The canvas list carries that DOM size, and ad-world counted it as a change.
   Guard: a voice run through the real makeShotAtEnd reports no unasked change; a real move of shot-0 still is. */
import { describe, it, expect, beforeEach } from 'vitest';
import type { Segment } from '@/lib/segments';
import {
    registerMuybridgeReader, registerSegmentAdder, registerSegmentMaker, registerTrackAdder, registerCanvasCardDoors,
    type TimelineSnapshot, type CanvasCardDoors, type CanvasNodeView,
} from '@/components/vpb/ltx/muybridge-handle';
import { snapshotWorld, diffWorld, unasked, idsIn, changeWords } from '@/lib/assistant-director/ad-world';
import { makeShotAtEnd } from '@/lib/assistant-director/ad-muybridge-tools';

const timeline: TimelineSnapshot = {
    shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [{ id: 'V1', name: 'V1', kind: 'video', muted: false, locked: false }],
    clips: [], segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0,
};

/** The canvas: storyboard card shot-0, off-screen → never rendered → no measured size yet. */
let nodes: CanvasNodeView[];
let moveShot0 = false;

beforeEach(() => {
    nodes = [{ id: 'shot-0', type: 'cardNode', position: { x: 0, y: 0 }, data: { shotIndex: 0, shotLabel: 'Shot 1' } }];
    moveShot0 = false;
    registerCanvasCardDoors({ list: () => ({ nodes: nodes.map((n) => ({ ...n })), edges: [] }) } as unknown as CanvasCardDoors);
    registerMuybridgeReader(() => timeline);
    registerTrackAdder((kind) => ({ ok: true, trackId: 'A1', trackName: 'A1', kind }));
    registerSegmentAdder((a) => {
        nodes.push({ id: 'segment-v1', type: 'segmentNode', position: { x: 0, y: 560 }, data: { segmentId: 'v1' } });
        return { ok: true, segment: { id: 'v1', trackId: a.trackId ?? '', start: a.start, duration: 4, job: a.job } as Segment };
    });
    // The card's Make it lands the sound; the canvas then pans onto the new card and React Flow measures what is now
    // on screen — shot-0 included (what the live run did).
    registerSegmentMaker(async (id: string) => {
        nodes = nodes.map((n) => ({ ...n, width: 480, height: n.id === 'shot-0' ? 372 : 300,
            ...(moveShot0 && n.id === 'shot-0' ? { position: { x: 900, y: 0 } } : {}) }));
        return { ok: true, segmentId: id, clipId: 'clip-v1', take: 1, engine: 'Eleven v4 voice', seconds: 2.4, newTake: false };
    });
});

async function voiceRun() {
    const before = await snapshotWorld();
    const r = await makeShotAtEnd('text-to-speech', 'Welcome to Klotho.', undefined, undefined, { cellId: 'fal|eleven-v4' });
    expect(r.ok).toBe(true);
    const after = await snapshotWorld();
    return unasked(diffWorld(before, after), idsIn({ text: 'Welcome to Klotho.' }, r.data)).map(changeWords);
}

describe('H-RUN-92: a voice run changes nothing on other canvas cards', () => {
    it('shot-0 getting measured on screen is not a change', async () => {
        expect(await voiceRun()).toEqual([]);
    });
    it('a REAL change to shot-0 (it moved) is still reported', async () => {
        moveShot0 = true;
        expect(await voiceRun()).toEqual(['the canvas card shot-0 was changed (position {"x":0,"y":0} → {"x":900,"y":0})']);   // H-RT-19: every field named
    });
});
