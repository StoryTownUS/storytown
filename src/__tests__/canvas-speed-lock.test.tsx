// @vitest-environment jsdom
/* LOCK — Muybridge canvas SPEED (owner GO 2026-11-13). See LOCKS.md.
     1. Zoomed out (below LOD_ZOOM) every card is the ONE light shell: no <video>, and it keeps the handles its
        cables use (same ids), so cables still draw and connect. Above the threshold the full card is back.
     2. ONE VIDEO PLAYER AT A TIME: a card's video mounts only when that card is hovered or selected
        (SegmentCard `CardVideo`, ToolCardShell `Preview` read `useCardActive`); every other card shows its still.
     4. (owner 2026-11-13, "you're calling the audios shots and they're golden") The light look follows the FULL
        card's kind: a sound shot (isSoundJob — SegmentCard's rule) is Sound / #64d082 with no picture; a video shot stays Shot / gold.
     3. The AD doors read the graph STATE, never the DOM of rendered cards (off-screen cards aren't rendered:
        `onlyRenderVisibleElements`), and Arrange/Fit never trust a light box as a card's real size. */
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlow, ReactFlowProvider, Handle, Position, type Node, type Edge, type NodeProps } from '@xyflow/react';
import { useSegments } from '@/stores/segment-store';
import { LightCard, speedNodeTypes, useCardActive, useCanvasHover, CanvasHandlesContext, handlesByNode, LOD_ZOOM } from '@/components/vpb/canvas-speed';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

/** A stand-in "full card": its ports + a video that obeys the one-player rule. */
function FullCard(_p: NodeProps) {
    const active = useCardActive();
    return (
        <div className="full-card">
            <Handle type="target" position={Position.Top} id="pictures" />
            <Handle type="source" position={Position.Bottom} id="out" />
            {active ? <video data-testid="v" /> : <img alt="" />}
            <button type="button">Make it</button>
        </div>
    );
}
const types = speedNodeTypes({ shot: FullCard } as Record<string, React.ComponentType<NodeProps>>);
const nodes = (sel?: string): Node[] => [
    { id: 'a', type: 'shot', position: { x: 0, y: 0 }, data: { number: 1, posterUrl: 'data:image/png;base64,x' }, selected: sel === 'a' },
    { id: 'b', type: 'shot', position: { x: 0, y: 600 }, data: {}, selected: sel === 'b' },
];
const edges: Edge[] = [{ id: 'e1', source: 'b', target: 'a', sourceHandle: 'out', targetHandle: 'pictures' }];

let host: HTMLDivElement | null = null; let root: Root | null = null;
function mount(zoom: number, sel?: string) {
    host = document.createElement('div'); host.style.width = '1000px'; host.style.height = '800px';
    document.body.appendChild(host); root = createRoot(host);
    act(() => {
        root!.render(
            <ReactFlowProvider>
                <CanvasHandlesContext.Provider value={handlesByNode(edges)}>
                    <ReactFlow nodes={nodes(sel)} edges={edges} nodeTypes={types} defaultViewport={{ x: 0, y: 0, zoom }} minZoom={0.02} />
                </CanvasHandlesContext.Provider>
            </ReactFlowProvider>,
        );
    });
}
beforeAll(() => {
    const g = globalThis as unknown as { ResizeObserver?: unknown };
    g.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => { root?.unmount(); }); root = null; host?.remove(); host = null; useCanvasHover.setState({ id: null }); });

describe('1. light shell below the zoom threshold', () => {
    it('zoomed out: light boxes, NO <video>, no controls, and the cable handles keep their ids', () => {
        mount(LOD_ZOOM / 2, 'a');                       // even the SELECTED card stays light
        expect(document.querySelectorAll('[data-lite]').length).toBe(2);
        expect(document.querySelectorAll('video').length).toBe(0);
        expect(document.querySelector('.full-card')).toBeNull();
        const ids = (n: string) => [...document.querySelectorAll(`.react-flow__node[data-id="${n}"] .react-flow__handle`)].map(h => h.getAttribute('data-handleid'));
        expect(ids('a')).toEqual(['pictures']);
        expect(ids('b')).toEqual(['out']);
        expect(document.querySelector('[data-lite] img')?.getAttribute('src')).toBe('data:image/png;base64,x');
    });
    it('zoomed in: the full card with its controls is back', () => {
        mount(1);
        expect(document.querySelectorAll('[data-lite]').length).toBe(0);
        expect(document.querySelectorAll('.full-card button').length).toBe(2);
    });
});

describe('2. one video player at a time', () => {
    it('zoomed in, nothing hovered or selected → 0 <video>', () => {
        mount(1);
        expect(document.querySelectorAll('video').length).toBe(0);
    });
    it('the selected card mounts its video, only that one', () => {
        mount(1, 'b');
        expect(document.querySelectorAll('video').length).toBe(1);
        expect(document.querySelector('.react-flow__node[data-id="b"] video')).not.toBeNull();
    });
    it('the hovered card mounts its video; leaving unmounts it', () => {
        mount(1);
        act(() => { useCanvasHover.setState({ id: 'a' }); });
        expect(document.querySelector('.react-flow__node[data-id="a"] video')).not.toBeNull();
        expect(document.querySelectorAll('video').length).toBe(1);
        act(() => { useCanvasHover.setState({ id: null }); });
        expect(document.querySelectorAll('video').length).toBe(0);
    });
    it('the real card videos obey it (SegmentCard CardVideo, ToolCardShell Preview)', () => {
        // ONE CARD (2026-11-13): the shot's player moved into the ONE frame (card/CardMedia.tsx `ShotVideo`).
        const media = read('components/vpb/card/CardMedia.tsx');
        const cardVideo = media.slice(media.indexOf('function ShotVideo'));
        expect(cardVideo).toMatch(/const active = useCardActive\(\)/);
        expect(cardVideo.indexOf('if (!active && !playing')).toBeLessThan(cardVideo.indexOf('<video ref'));
        // A plain card video mounts only when live (default: this card is hovered/selected).
        expect(media).toMatch(/const isLive = live \?\? active/);
        expect(media).toMatch(/kind === 'video' && src && isLive\) \{\s*body = <video/);
        expect(read('components/vpb/SegmentCard.tsx')).toMatch(/<CardMedia className="segment-front__media"[\s\S]*?\bplayer\b/);
        const shell = read('components/vpb/ToolCardShell.tsx');
        const preview = shell.slice(shell.indexOf('function Preview'), shell.indexOf('export function ToolCardShell'));
        expect(preview).toMatch(/useCardActive\(\)/);
        expect(preview).toMatch(/live=\{live\}/);
    });
    it('the canvas wires hover + wraps every card type (groups stay frames)', () => {
        const g = read('components/vpb/MuybridgeNodeGraph.tsx');
        expect(g).toMatch(/const speedTypes = speedNodeTypes\(nodeTypes as .+, \['groupNode'\]\);/);
        expect(g).toMatch(/nodeTypes=\{speedTypes\}/);
        expect(g).toMatch(/onNodeMouseEnter=\{onNodeHoverIn\}/);
        expect(g).toMatch(/onNodeMouseLeave=\{onNodeHoverOut\}/);
        expect(g).toMatch(/<CanvasHandlesContext\.Provider value=\{handlesOfNodes\}>/);
    });
});

describe('3. AD doors and Arrange/Fit read state, not the DOM of rendered cards', () => {
    const g = read('components/vpb/MuybridgeNodeGraph.tsx');
    const body = (marker: string) => { const i = g.indexOf(marker); expect(i).toBeGreaterThan(-1); return g.slice(i, i + 3000); };
    it.each(['registerCanvasPositionsReader(', 'registerCanvasEdgeReader(', 'registerCanvasConnector(', 'registerCanvasFrameExporter(', 'registerSoundCardReader('])(
        '%s reads nodes/edges state (no querySelector)', (m) => {
            const b = body(m);
            const end = b.indexOf('\n        });') > 0 ? b.indexOf('\n        });') : b.length;
            expect(b.slice(0, end)).not.toMatch(/querySelector/);
        });
    it('the frame export loads its own video from the media key (never a card <video>)', () => {
        expect(body('registerCanvasFrameExporter(')).toMatch(/resolveShotVideoUrl[\s\S]*savedClipMedia/);
    });
    it('zoomed out, a card size is its LAST FULL size (by id), never the light box', () => {
        const rs = body('const realSize = (n: Node)');
        // open-speed (2026-11-13): hidden behind Preview the cards are light boxes too — same rule
        expect(rs).toMatch(/< LOD_ZOOM \|\| canvasHiddenRef\.current\)[\s\S]*lastFullSize\.get\(n\.id\)/);
    });
    it('the AD tool code never reads the canvas DOM', () => {
        for (const f of ['components/vpb/ltx/muybridge-handle.ts', 'lib/assistant-director/ad-muybridge-tools.ts']) {
            expect(read(f)).not.toMatch(/querySelector|getElementsBy/);
        }
    });
});

describe('4. a light card wears its FULL card\'s kind (sound shots are Sound, not gold Shots)', () => {
    afterEach(() => { useSegments.setState({ segments: [] } as never); });
    function light(segmentId: string) {
        host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
        act(() => {
            root!.render(
                <ReactFlowProvider>
                    <LightCard id={`segment-${segmentId}`} type="segmentNode" data={{ segmentId, posterUrl: 'data:image/png;base64,x' }} />
                </ReactFlowProvider>,
            );
        });
        return host.querySelector('[data-lite]') as HTMLElement;
    }
    it('a sound shot: "Sound", the sound colour, no <img>/<video>, a sound mark instead', () => {
        useSegments.setState({ segments: [{ id: 'sa', job: 'text-to-music' }] } as never);
        const el = light('sa');
        expect(el.textContent).toBe('Sound');
        expect(el.style.getPropertyValue('--lite-kind')).toBe('#64d082');
        expect(el.querySelector('img, video')).toBeNull();
        expect(el.querySelector('svg.canvas-lite__sound')).not.toBeNull();
    });
    it('a video shot stays "Shot" in gold with its poster', () => {
        useSegments.setState({ segments: [{ id: 'v1', job: 'image-to-video' }] } as never);
        const el = light('v1');
        // GUARD Q2 (KC12-6): the name stays "Shot"; the job word rides on its own line under it
        expect(el.querySelector('[data-lite-job]')?.textContent).toBe('Image to Video');
        expect(el.textContent).toBe('ShotImage to Video');
        expect(el.style.getPropertyValue('--lite-kind')).toBe('#d2a23c');
        expect(el.querySelector('img')).not.toBeNull();
        expect(el.querySelector('.canvas-lite__sound')).toBeNull();
    });
    it('uses the shared sound-job rule, never a label guess', () => {
        const src = read('components/vpb/canvas-speed.tsx');
        expect(src).toMatch(/isSoundJob\(x\.job\)/);
    });
});
