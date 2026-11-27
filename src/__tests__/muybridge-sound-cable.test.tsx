// @vitest-environment jsdom
/* t_50fc8b6f — GREEN SOUND CARD → SHOT.

   Two halves of the same rule:
   1. the RENDER half — the shot card must MOUNT the green `audio-in` target. The ONE
      cable-meaning rule (`muybridge-connect.resolveConnectionMeaning`) writes every sound
      wire to `audio-in`; a card that didn't render it made React Flow drop the cable with
      error 008 ("couldn't create edge for target handle id 'audio-in'") — the exact bug
      class as t_ae17bfe7's picture port. This is a REAL jsdom render of the actual
      `SegmentCard` inside a ReactFlowProvider (React Flow's <Handle> needs the store).
   2. the MEANING half — a green cable means the timeline link (`soundClipId`), so the
      cable's payload must resolve to a durable clip id through the ONE door, and a piece
      with no source clip must be REFUSED (loudly), never a silent no-op. */

import React from 'react';
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlowProvider } from '@xyflow/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import SegmentCard from '../components/vpb/SegmentCard';
import { useSegments } from '../stores/segment-store';
import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';
import {
    soundClipIdOfPayload, soundLinkTargetOfNodeData, soundLinkEdgeData,
} from '../components/vpb/muybridge-sound-link';
import type { Segment } from '../lib/segments';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SOURCE = readFileSync(resolve(__dirname, '../components/vpb/SegmentCard.tsx'), 'utf8');
const GRAPH = readFileSync(resolve(__dirname, '../components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');
const SOUND_LINK = readFileSync(resolve(__dirname, '../components/vpb/muybridge-sound-link.ts'), 'utf8');

/** The body of `onConnect`'s green-cable block — from the t_a9c3ffe4 marker to the `takeSnapshot`. */
function greenCableBlock(): string {
    const start = GRAPH.indexOf('t_a9c3ffe4: a GREEN cable means the TIMELINE LINK');
    expect(start).toBeGreaterThan(-1);
    const end = GRAPH.indexOf('takeSnapshot();', start);
    expect(end).toBeGreaterThan(start);
    return GRAPH.slice(start, end);
}

const CSS = readFileSync(resolve(__dirname, '../components/vpb/segment-card.css'), 'utf8');

let host: HTMLElement;
let root: Root | null = null;

function shot(over: Partial<Segment> = {}): Segment {
    return {
        id: 'seg-sound-cable',
        timelineId: 'tl-1',
        trackId: 'trk-1',
        start: 0,
        duration: 5,
        job: 'text-to-video',
        prompt: 'a lighthouse at dusk',
        status: 'empty',
        updatedAt: 1,
        ...over,
    } as Segment;
}

/** The card reads the editor store for its takes (useShotTakes) — so the real provider is required. */
function editorStore() {
    return createEditorStore(
        createInitialEditorState(
            { assets: [], bins: {}, timelines: [], activeTimelineId: null } as never,
            { ...DEFAULT_LAYOUT },
        ),
    );
}

function mountCard(seg: Segment) {
    useSegments.setState({ segments: [seg], projectId: 'p1', openId: null, selectedIds: [] } as never);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
        root!.render(
            <EditorStoreProvider store={editorStore()}>
                <ReactFlowProvider>
                    <SegmentCard id={`segment-${seg.id}`} data={{ segmentId: seg.id } as never}
                        type="segmentNode" selected={false} zIndex={0} isConnectable
                        dragging={false} draggable positionAbsoluteX={0} positionAbsoluteY={0} />
                </ReactFlowProvider>
            </EditorStoreProvider>,
        );
    });
    return host;
}

/** The card's rendered port ids, as React Flow marks them. */
function renderedHandleIds(el: HTMLElement): string[] {
    return Array.from(el.querySelectorAll('.react-flow__handle'))
        .map(h => h.getAttribute('data-handleid') ?? h.getAttribute('data-handle-id') ?? '')
        .filter(Boolean);
}

afterEach(() => {
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
});
beforeEach(() => { useSegments.setState({ segments: [] } as never); });

describe('the SHOT card mounts the green audio-in target (t_50fc8b6f)', () => {
    it('a PICTURE shot renders audio-in (a green cable into it must land somewhere)', () => {
        const el = mountCard(shot());
        expect(renderedHandleIds(el)).toContain('audio-in');
        expect(renderedHandleIds(el)).toContain('pictures');
    });

    it('a SOUND shot (music under a picture / a2v) renders audio-in too', () => {
        const el = mountCard(shot({ job: 'audio-to-video' }));
        expect(renderedHandleIds(el)).toContain('audio-in');
    });

    it('it is a LEFT-side target and wears the green role class (same pearl as the sound card)', () => {
        const el = mountCard(shot());
        const h = el.querySelector('.react-flow__handle[data-handleid="audio-in"], .react-flow__handle[data-handle-id="audio-in"]') as HTMLElement;
        expect(h).not.toBeNull();
        expect(h.classList.contains('seg-port')).toBe(true);
        expect(h.classList.contains('seg-port--audio')).toBe(true);
        // React Flow marks a Left handle `react-flow__handle-left`, and a target with the bare
        // `target` class (there is no `react-flow__handle-target`).
        expect(h.className).toContain('react-flow__handle-left');
        expect(h.classList.contains('target')).toBe(true);
        expect(h.classList.contains('source')).toBe(false);
    });
});

describe('source contract: the green port exists unconditionally, on BOTH shot kinds', () => {
    it('the `audio-in` Handle is NOT inside a `{sound && …}` / `{!sound && …}` block', () => {
        // Locate the audio-in JSX and assert nothing between it and the card root gates it.
        const i = SOURCE.indexOf("id=\"audio-in\"");
        expect(i).toBeGreaterThan(-1);
        // The gate that WOULD break the sound shot: an audio-in that only a picture shot renders.
        expect(SOURCE).not.toMatch(/\{!sound\s*&&\s*<>[\s\S]{0,400}id="audio-in"/);
    });

    it('the CSS gives the audio dot the sound card’s own green (#64d082)', () => {
        expect(CSS).toContain('.segment-card .seg-port--audio::after { background: #64d082; }');
    });
});

describe('a green cable means the TIMELINE LINK (the SAME soundClipId door)', () => {
    it('a card from the timeline resolves to its source CLIP id (durable identity)', () => {
        expect(soundClipIdOfPayload({ sourceClipId: 'clip-42', mediaKey: 'timeline-audio:x' })).toBe('clip-42');
    });

    it('a Bin/import card with NO source clip is REFUSED — null, never a fake link', () => {
        expect(soundClipIdOfPayload({ mediaKey: 'bin-audio:x' })).toBeNull();
        expect(soundClipIdOfPayload(null)).toBeNull();
        expect(soundClipIdOfPayload(undefined)).toBeNull();
    });

    it('a blob:/data: id is not an identity — refused', () => {
        expect(soundClipIdOfPayload({ sourceClipId: 'blob:http://localhost:3000/abc' })).toBeNull();
        expect(soundClipIdOfPayload({ sourceClipId: 'data:audio/wav;base64,AAAA' })).toBeNull();
    });

    it('the cable knows which SHOT it lands on (segmentId off the shot card’s data)', () => {
        expect(soundLinkTargetOfNodeData({ segmentId: 'seg-7' })).toBe('seg-7');
        expect(soundLinkTargetOfNodeData({})).toBeNull();
        expect(soundLinkTargetOfNodeData(null)).toBeNull();
    });

    it('the edge carries its meaning + clip id, so the cable can be read back and undone', () => {
        const d = soundLinkEdgeData({ clipId: 'clip-42', mediaKey: 'timeline-audio:x', label: 'Score' });
        expect(d.meaning).toBe('sound');
        expect(d.soundClipId).toBe('clip-42');
        expect(d.soundMediaKey).toBe('timeline-audio:x');
        expect(d.soundLabel).toBe('Score');
    });
});

/* t_a9c3ffe4 — ONE ACTION, TWO DOORS: the user's drag and the AD's connect tool must give the
   SAME answer for a green cable. The AD's door (`registerCanvasConnector` in
   MuybridgeNodeGraph.tsx) returns `{ok:false, message}` on a refusal and draws NOTHING; the
   user's drag used to write the edge anyway with `refusedSoundLinkEdgeData(reason)` — a green
   cable with no link behind it: a lying light.

   The `onConnect` body is an inline closure inside a ~6000-line component with React Flow's
   store, so these are SOURCE-CONTRACT assertions over that exact block (the same technique the
   card tests above use for the `audio-in` gate): the refusal path returns BEFORE the edge write
   and still toasts the reason; the accepted path is byte-for-byte unchanged; and no
   refusal-on-edge carrier exists anywhere to reintroduce the bug. */
describe('a REFUSED green cable is NOT drawn — same as the AD (t_a9c3ffe4)', () => {
    it('the refusal RETURNS before takeSnapshot() — no edge, no undo step, nothing drawn', () => {
        const block = greenCableBlock();
        // The refusal arm: `if (!r.link) { …toast…; return; }`.
        const refusal = block.match(/if\s*\(!r\.link\)[\s\S]*?\n\s{8}\}/);
        expect(refusal).not.toBeNull();
        const arm = refusal![0];
        expect(arm).toMatch(/props\.onToast\?\.\(.*'warning'\)/);   // the reason fires, LOUD
        expect(arm).toMatch(/\breturn;/);                            // …and NOTHING is written
        // The whole block ends BEFORE the edge write in onConnect (its text stops at the snapshot).
        expect(block).not.toContain('setEdges');
        expect(block).not.toContain('addEdge');
    });

    it('the refusal still names the REAL reason (falls back only when there is none)', () => {
        const arm = greenCableBlock().match(/if\s*\(!r\.link\)[\s\S]*?\n\s{8}\}/)![0];
        // `applySoundCableLink` always returns a short plain sentence — never a bare "failed".
        expect(arm).toContain("props.onToast?.(r.refuse ?? 'That green cable couldn’t be linked to the shot.', 'warning')");
    });

    it('an ACCEPTED connect is unchanged: the link data rides the edge + the success toast fires', () => {
        const block = greenCableBlock();
        expect(block).toContain('soundLinkData = soundLinkEdgeData(r.link);');
        expect(block).toContain('props.onToast?.(`“${r.link.label}” now plays under this shot.`, \'success\');');
        // …and the edge write below still carries it (`...(soundLinkData ? { data: … } : {})`).
        expect(GRAPH).toContain('...(soundLinkData ? { data: soundLinkData } : {})');
    });

    it('no refusal-on-edge carrier exists — the reason lives ONLY in the toast', () => {
        expect(SOUND_LINK).not.toContain('refusedSoundLinkEdgeData');
        expect(SOUND_LINK).not.toContain('soundLinkRefused');
        expect(GRAPH).not.toContain('refusedSoundLinkEdgeData');
        expect(GRAPH).not.toContain('soundLinkRefused');
    });
});
