// @vitest-environment jsdom
/* LOCK — LIGHT CARD SIZE IS NEVER BORROWED + MEDIA SHAPE IS DATA (owner 2026-11-13/14). See LOCKS.md.
     A. A head + frame card (shot, picture) that was NEVER seen full: its light box is computed from its KNOWN shape
        (the media's W×H on the record, else its asked shape) — never the kind's biggest, never a last-full size —
        and equals its full box (head 30 + min(width / ar, 640)) for 9:16, 16:9 and 4:3.
     B. The numbers are the CSS's: header height, frame cap, card widths, the light rule's calc (drift fails here).
     C. Zooming across the threshold moves nothing: Arrange's size (`knownShapedSize`) is the same data box.
     D. A picture's W×H is on its record right after it is saved (`putMedia`), before any card draws it.
     E. (round 2, 2026-11-14) EVERY kind in the real nodeTypes registry declares ONE light box with its component
        (card/light-box.ts); a never-measured card's light box = its full box (±1 px) — a sound shot, a 3:2 / 9:16
        shot, a picture, each tool kind, the sound card, note, Bible, modifiers, storyboard frame — and Arrange reads
        the same box. A kind with no declaration fails. The full box numbers are the CSS's (B pins each row). */
import 'fake-indexeddb/auto';
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlow, ReactFlowProvider, type Node, type NodeProps } from '@xyflow/react';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { createProject } from '@/lib/schema';
import { speedNodeTypes, knownShapedSize, lastFullSize, HEAD_H, FRAME_MAX_H, LOD_ZOOM } from '@/components/vpb/canvas-speed';
import { nodeTypes } from '@/components/vpb/canvas-node-types';
import { lightBoxOf, SOUND_ROW_H, CARD_W } from '@/components/vpb/card/light-box';
import { TOOL_ROW_H } from '@/components/vpb/ToolCardShell';
import { SOUND_CARD_ROWS, SOUND_CARD_W } from '@/components/vpb/MuybridgeSoundNode';
import { STICKY_H } from '@/components/vpb/MuybridgeStickyNote';
import { BIBLE_ROWS } from '@/components/vpb/BibleCardNode';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const P = '5fd8b167-e578-4a72-aaaa-00000000ab14';

const SHAPES: Array<[string, number, number]> = [['9:16', 1080, 1920], ['16:9', 1920, 1080], ['4:3', 1440, 1080]];

// The REAL registry (as MuybridgeNodeGraph wraps it): a light card never mounts the full component.
const types = speedNodeTypes(nodeTypes as unknown as Record<string, React.ComponentType<NodeProps>>, ['groupNode']);
const CARD_PX = 480, CARD_H_PX = 270;   // --card-w / --card-h of a 16:9 canvas (muybridge-nodes.css)
/** A full box as the CSS draws it: the shared width, fixed rows + the frame (min(width / ar, 640)). */
const fullBox = (rows: number, ar?: number, w = CARD_PX) => ({ w, h: rows + (ar ? Math.min(w / ar, FRAME_MAX_H) : 0) });
let host: HTMLDivElement | null = null; let root: Root | null = null;
function mount(nodes: Node[], zoom: number) {
    host = document.createElement('div'); host.style.width = '1000px'; host.style.height = '800px';
    document.body.appendChild(host); root = createRoot(host);
    act(() => { root!.render(<ReactFlowProvider><ReactFlow nodes={nodes} edges={[]} nodeTypes={types} defaultViewport={{ x: 0, y: 0, zoom }} minZoom={0.02} /></ReactFlowProvider>); });
}
/** What the light card's CSS (canvas-speed.css `[data-lite-box]`) computes: width = --lite-w, height = --lite-rows +
 *  min(--lite-w × --lite-hw, 640px) — the canvas vars resolved at a 16:9 canvas. */
const cssPx = (css: string) => css === 'var(--card-w, 480px)' ? CARD_PX : /^var\(--card-h, \d+px\)$/.test(css) ? CARD_H_PX : css.endsWith('px') ? Number(css.slice(0, -2)) : NaN;
function lightOf(el: HTMLElement) {
    const w = cssPx(el.style.getPropertyValue('--lite-w'));
    const rows = cssPx(el.style.getPropertyValue('--lite-rows'));
    return { w, h: rows + Math.min(w * Number(el.style.getPropertyValue('--lite-hw')), FRAME_MAX_H) };
}
const lightCss = (w: number, hw: number) => ({ w, h: HEAD_H + Math.min(w * hw, FRAME_MAX_H) });

beforeAll(() => {
    const g = globalThis as unknown as { ResizeObserver?: unknown };
    g.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => {
    useProjectStore.setState({ project: { ...createProject('t'), id: P, binAssets: [], mediaShapes: {} } });
    useOutputAspect.setState({ aspect: '16:9' });
    lastFullSize.clear();
});
afterEach(() => { act(() => { root?.unmount(); }); root = null; host?.remove(); host = null; });

describe('A. a never-measured card: light box from its known shape = its full box', () => {
    it.each(SHAPES)('%s shot (W×H on the record)', (_n, W, H) => {
        const key = `shot-video:${P}:s1:t1`;
        useProjectStore.getState().setMediaShapes([[key, [W, H]]]);
        useSegments.setState({ segments: [{ id: 's1', job: 'image-to-video', prompt: '' } as never] });
        // A LIE planted where the old code borrowed from: the light box must not read it.
        lastFullSize.set('segment-s1', { w: 999, h: 111 });
        const data = { segmentId: 's1', videoUrl: 'blob:x', shapeKey: key };
        mount([{ id: 'segment-s1', type: 'segmentNode', position: { x: 0, y: 0 }, data }], LOD_ZOOM / 2);
        const el = document.querySelector<HTMLElement>('[data-lite]')!;
        expect(el.getAttribute('data-lite-shaped')).toBe(`${W} / ${H}`);
        expect(el.style.width).toBe('');                                   // no borrowed px size
        expect(el.style.getPropertyValue('--lite-w')).toBe(CARD_W.css);
        const hw = Number(el.style.getPropertyValue('--lite-hw'));
        const full = fullBox(HEAD_H, W / H);
        const light = lightCss(480, hw);
        expect(Math.abs(light.w - full.w)).toBeLessThanOrEqual(1);
        expect(Math.abs(light.h - full.h)).toBeLessThanOrEqual(1);
        expect(full.h).toBeCloseTo(HEAD_H + Math.min(480 * H / W, FRAME_MAX_H), 5);
        // C. Arrange's size at ANY zoom = the same data box (never the planted 999×111).
        expect(knownShapedSize('segmentNode', data, 480)).toEqual(full);
    });
    it.each(SHAPES)('%s picture card (W×H on the record)', (_n, W, H) => {
        const key = `bin-asset:${P}:a1`;
        useProjectStore.getState().setMediaShapes([[key, [W, H]]]);
        const data = { mediaKey: key, mediaType: 'image' };
        mount([{ id: 'imp', type: 'importNode', position: { x: 0, y: 0 }, data }], LOD_ZOOM / 2);
        const el = document.querySelector<HTMLElement>('[data-lite]')!;
        expect(el.getAttribute('data-lite-shaped')).toBe(`${W} / ${H}`);
        const light = lightCss(480, Number(el.style.getPropertyValue('--lite-hw')));
        const full = fullBox(HEAD_H, W / H);
        expect(Math.abs(light.h - full.h)).toBeLessThanOrEqual(1);
        expect(knownShapedSize('importNode', data, CARD_PX)).toEqual(full);
    });
    it('nothing made yet → the shape the shot ASKS for (its Aspect), not a kind fallback', () => {
        useSegments.setState({ segments: [{ id: 's2', job: 'image-to-video', prompt: '', aspect: '9:16' } as never] });
        mount([{ id: 'segment-s2', type: 'segmentNode', position: { x: 0, y: 0 }, data: { segmentId: 's2' } }], LOD_ZOOM / 2);
        expect(document.querySelector('[data-lite]')!.getAttribute('data-lite-shaped')).toBe('9 / 16');
        expect(knownShapedSize('segmentNode', { segmentId: 's2' }, 480)).toEqual({ w: 480, h: HEAD_H + 640 });
    });
});

describe('B. the numbers are the CSS', () => {
    it('header height, frame cap, card widths, front = head + frame, the light calc', () => {
        const st = read('components/vpb/card/st-card.css');
        expect(st).toMatch(new RegExp(`\\.st-card__head \\{[^}]*\\bheight: ${HEAD_H}px;`));
        expect(st).toMatch(new RegExp(`var\\(--frame-max-h, ${FRAME_MAX_H}px\\)`));
        expect(read('components/vpb/segment-card.css')).toMatch(/\.segment-card \{[^}]*width: var\(--card-w, 480px\)/);
        expect(CARD_W.css).toBe('var(--card-w, 480px)');
        expect(read('components/vpb/segment-card.css')).toMatch(/\.segment-front \{ padding: 0; gap: 0; \}/);
        // The picture card's width is the shared one (card-family "One width for every card", !important) — NOT its own 460px.
        expect(read('components/vpb/muybridge-card-family.css')).toMatch(/\.muybridge-import-card,[^{]*\{\s*width: var\(--card-w, 480px\) !important;/);
        expect(read('components/vpb/canvas-speed.css')).toMatch(
            new RegExp(`\\.canvas-lite\\[data-lite-box\\] \\{[^}]*width: var\\(--lite-w\\);[^}]*height: calc\\(var\\(--lite-rows\\) \\+ min\\(var\\(--lite-w\\) \\* var\\(--lite-hw\\), ${FRAME_MAX_H}px\\)\\);`));
    });
    it('Arrange reads the data box first (realSize → knownShapedSize, before any measure)', () => {
        const g = read('components/vpb/MuybridgeNodeGraph.tsx');
        const rs = g.slice(g.indexOf('const realSize = (n: Node)'), g.indexOf('const drawnCard = '));
        expect(rs.indexOf('knownShapedSize(')).toBeGreaterThan(-1);
        expect(rs.indexOf('knownShapedSize(')).toBeLessThan(rs.indexOf('lastFullSize.get'));
        expect(rs.indexOf('knownShapedSize(')).toBeLessThan(rs.indexOf('.measured'));
    });
    it('the full cards read the record first (key into useMediaAspect)', () => {
        // The shot's frame and its light box read ONE rule (segmentFrame: take → wired stand-in picture → asked), by key.
        expect(read('components/vpb/SegmentCard.tsx')).toMatch(/const frame = !soundJob \? segmentFrame\(d, [^;]*;\s*const shape = useMediaAspect\(frame\?\.url, [^;]*frame\?\.key\)/);
        expect(read('components/vpb/SegmentCard.tsx')).toMatch(/frame: segmentFrame\(data, segAspect, filmAspect\)/);
        expect(read('components/vpb/MuybridgeCard.tsx')).toMatch(/shapeKey=\{shotRow\?\.media\?\.imageRef/);
        expect(read('components/vpb/MuybridgeImportNode.tsx')).toMatch(/useMediaAspect\(imageUrl, filmAspect, d\.mediaKey\)/);
        expect(read('components/vpb/card/CardMedia.tsx')).toMatch(/useMediaAspect\(shapeKey \?\? src \?\? poster, asked, shapeKey\)/);
    });
});


describe('B2. every kind\'s fixed rows are the CSS (round 2, 2026-11-14)', () => {
    const nodes = () => read('components/vpb/muybridge-nodes.css');
    const rule = (css: string, sel: string) => { const i = css.indexOf(`${sel} {`); expect(i, `no CSS rule "${sel} {"`).toBeGreaterThan(-1); return css.slice(i, css.indexOf('}', i)); };
    it('sound row (shot + sound file): 48px', () => {
        expect(rule(read('components/vpb/card/st-card.css'), '.react-flow__node .st-card .st-card__media--sound')).toMatch(new RegExp(`height: ${SOUND_ROW_H}px;`));
    });
    it('tool card: engine 21 · small line 16 · folded sections 78 · status line 21 · foot 30 (header = the ONE 30px head)', () => {
        expect(rule(nodes(), '.tool-card__engine')).toMatch(new RegExp(`height: ${TOOL_ROW_H.engine}px;`));
        expect(rule(nodes(), '.tool-card__engine-sub')).toMatch(new RegExp(`height: ${TOOL_ROW_H.sub}px;`));
        expect(nodes()).toContain('.tool-card__set { min-height: calc(3 * 18px + 2 * 5px + 14px); box-sizing: border-box; }');
        expect(3 * 18 + 2 * 5 + 14).toBe(TOOL_ROW_H.set);
        expect(rule(nodes(), '.tool-card__pending, .tool-card__error, .tool-card__warning')).toMatch(new RegExp(`height: ${TOOL_ROW_H.line}px;`));
        expect(rule(nodes(), '.tool-card__foot')).toMatch(new RegExp(`height: ${TOOL_ROW_H.foot}px;`));
    });
    it('sound card: 260 wide · border 1 + header 39 + wave 45 + foot 31 + border 1', () => {
        const c = nodes();
        expect(rule(c, '.muybridge-sound-node')).toMatch(new RegExp(`width: ${SOUND_CARD_W}px;[^}]*border: 1px solid`));
        expect(rule(c, '.muybridge-sound-node__header')).toMatch(/height: 39px;/);
        expect(rule(c, '.muybridge-sound-node__wave')).toMatch(/height: 45px;/);
        expect(rule(c, '.muybridge-sound-node__foot')).toMatch(/height: 31px;/);
        expect(SOUND_CARD_ROWS).toBe(1 + 39 + 45 + 31 + 1);
    });
    it('note: 110px; Story Bible: head 28 + body 410 (naming: 80) + foot 30; modifiers + empty card: --card-h', () => {
        expect(rule(read('components/vpb/muybridge-card-family.css'), '.muybridge-sticky-note')).toMatch(new RegExp(`height: ${STICKY_H}px;`));
        const c = nodes();
        expect(rule(c, '.tool-card__head')).toMatch(new RegExp(`height: ${BIBLE_ROWS.head}px;`));
        expect(c).toContain(`.bible-card .bible-card__body { height: ${BIBLE_ROWS.body}px;`);
        expect(c).toContain(`.bible-card[data-bible-step] .bible-card__body { height: ${BIBLE_ROWS.stepBody}px; }`);
        expect(BIBLE_ROWS.foot).toBe(TOOL_ROW_H.foot);
        expect(rule(c.slice(c.indexOf('Uniform Modifier Footprint')), '.muybridge-modifier-shell')).toMatch(/height: var\(--card-h, 270px\);/);
        expect(rule(c, '.muybridge-card-empty')).toMatch(/height: var\(--card-h, 158px\);/);
    });
});

/** One representative never-measured card per case: [what, node type, data, expected FULL box from the CSS numbers]. */
const SEG = (id: string, job: string, aspect?: string) => ({ id, job, prompt: '', ...(aspect ? { aspect } : {}) });
const toolRows = (subs = 0) => HEAD_H + TOOL_ROW_H.engine + subs * TOOL_ROW_H.sub + TOOL_ROW_H.set + TOOL_ROW_H.foot;
const CASES: Array<{ what: string; type: string; data: Record<string, unknown>; full: { w: number; h: number } | null; shapes?: Array<[string, [number, number]]> }> = [
    { what: 'sound shot (with sound)', type: 'segmentNode', data: { segmentId: 'e-snd', videoUrl: 'blob:a' }, full: fullBox(HEAD_H + SOUND_ROW_H) },
    { what: 'sound shot (nothing yet)', type: 'segmentNode', data: { segmentId: 'e-snd' }, full: fullBox(HEAD_H + SOUND_ROW_H) },
    { what: '3:2 shot: an unmade shot showing its wired 1536×1024 picture', type: 'segmentNode', data: { segmentId: 'e-pic', wiredStartUrl: 'blob:p', shapeKey: `shot-img:${P}:w:1` },
        full: fullBox(HEAD_H, 1536 / 1024), shapes: [[`shot-img:${P}:w:1`, [1536, 1024]]] },
    { what: '9:16 shot (its take on the record)', type: 'segmentNode', data: { segmentId: 'e-pic', videoUrl: 'blob:v', shapeKey: `shot-video:${P}:v:1` },
        full: fullBox(HEAD_H, 9 / 16), shapes: [[`shot-video:${P}:v:1`, [1080, 1920]]] },
    { what: '9:16 shot asked, nothing made', type: 'segmentNode', data: { segmentId: 'e-916' }, full: fullBox(HEAD_H, 9 / 16) },
    { what: 'picture 4:3', type: 'importNode', data: { mediaKey: `bin-asset:${P}:p43`, mediaType: 'image' }, full: fullBox(HEAD_H, 4 / 3), shapes: [[`bin-asset:${P}:p43`, [1440, 1080]]] },
    { what: 'sound file', type: 'importNode', data: { mediaKey: `edit-take-audio:${P}:t`, mediaType: 'audio' }, full: fullBox(HEAD_H + SOUND_ROW_H) },
    ...(['refineNode', 'upscaleNode', 'decompressNode', 'matteNode', 'mergeNode'] as const).map(type => (
        { what: `${type} with a 16:9 result`, type, data: { resultMediaKey: `tool-video:${P}:${type}` }, full: fullBox(toolRows(), 16 / 9), shapes: [[`tool-video:${P}:${type}`, [1920, 1080]]] as Array<[string, [number, number]]> })),
    { what: 'refineNode, nothing made (16:9)', type: 'refineNode', data: {}, full: fullBox(toolRows(), 16 / 9) },
    { what: 'gradeNode (+ its tip line), 9:16 result', type: 'gradeNode', data: { resultMediaKey: `tool-video:${P}:g` }, full: fullBox(toolRows(1), 9 / 16), shapes: [[`tool-video:${P}:g`, [1080, 1920]]] },
    { what: 'upscaleNode with an error line', type: 'upscaleNode', data: { error: 'Upscale: it broke' }, full: fullBox(toolRows() + TOOL_ROW_H.line, 16 / 9) },
    { what: 'tool card with an OPENED section → not a fixed box (measured)', type: 'upscaleNode', data: { openSections: ['settings'] }, full: null },
    { what: 'sound card', type: 'soundNode', data: { label: 'Tone' }, full: fullBox(SOUND_CARD_ROWS, undefined, SOUND_CARD_W) },
    { what: 'note', type: 'stickyNote', data: { text: 'hi' }, full: fullBox(STICKY_H) },
    { what: 'Story Bible card, naming', type: 'bibleNode', data: { kind: 'character' }, full: fullBox(BIBLE_ROWS.head + BIBLE_ROWS.stepBody + BIBLE_ROWS.foot) },
    { what: 'Story Bible card, an entry', type: 'bibleNode', data: { kind: 'character', entityId: 'e-sal' }, full: fullBox(BIBLE_ROWS.head + BIBLE_ROWS.body + BIBLE_ROWS.foot) },
    ...(['promptNode', 'emotionNode', 'fxNode', 'transitionNode', 'reframeNode'] as const).map(type => ({ what: type, type, data: {}, full: fullBox(CARD_H_PX) })),
    { what: 'storyboard frame 9:16 (asked)', type: 'cardNode', data: { shotIndex: 0, cssAspect: '9 / 16', approvedImageUrl: 'blob:s' }, full: fullBox(HEAD_H, 9 / 16) },
    { what: 'storyboard frame (old alias) 16:9', type: 'shotCard', data: { shotIndex: 1, cssAspect: '16 / 9' }, full: fullBox(HEAD_H, 16 / 9) },
    { what: 'empty import card', type: 'cardNode', data: { isEmpty: true }, full: fullBox(CARD_H_PX) },
    { what: 'Coverage card (rows follow its wizard + carry camera cables) → measured', type: 'coverageNode', data: {}, full: null },
    { what: 'Previs card (rows follow its takes) → measured (previs-4-card)', type: 'previsNode', data: { shotRowId: null }, full: null },
];

describe('E. EVERY kind in the real registry: a never-measured light box = its full box (±1 px)', () => {
    it('every registered kind declares ONE light box with its component (none → this fails)', () => {
        const missing = Object.entries(nodeTypes).filter(([, C]) => !lightBoxOf(C)).map(([k]) => k);
        expect(missing, `kinds with no declared light box (card/light-box.ts withLightBox): ${missing.join(', ')}`).toEqual([]);
        // Every kind is exercised below, or is a declared never-light kind whose claim holds.
        const covered = new Set(CASES.map(c => c.type));
        const never = Object.entries(nodeTypes).filter(([, C]) => 'never' in (lightBoxOf(C) as object)).map(([k]) => k).sort();
        expect(never).toEqual(['groupNode', 'output', 'sceneAudioNode']);
        expect(Object.keys(nodeTypes).filter(k => !covered.has(k) && !never.includes(k))).toEqual([]);
        const g = read('components/vpb/MuybridgeNodeGraph.tsx');
        expect(g).toContain("speedNodeTypes(nodeTypes as Record<string, React.ComponentType<NodeProps>>, ['groupNode'])");
        expect(g).toContain(".filter(extra => extra.type !== 'sceneAudioNode'");
        expect(g).toContain("const outputs = nodesRef.current.filter(n => n.type === 'output');");
    });
    it.each(CASES.map(c => [c.what, c] as const))('%s', (_w, c) => {
        useSegments.setState({ segments: [SEG('e-snd', 'text-to-music'), SEG('e-pic', 'image-to-video'), SEG('e-916', 'text-to-video', '9:16')] as never });
        useProjectStore.setState(st => ({ project: { ...st.project!, bibleEntities: [{ id: 'e-sal', type: 'character', name: 'Sal', description: '', shotIds: [], source: 'user' }] as never } }));
        if (c.shapes) useProjectStore.getState().setMediaShapes(c.shapes);
        lastFullSize.set('n', { w: 999, h: 111 });   // a LIE where the old code borrowed from
        mount([{ id: 'n', type: c.type, position: { x: 0, y: 0 }, data: c.data }], LOD_ZOOM / 2);
        const el = document.querySelector<HTMLElement>('[data-lite]')!;
        expect(el).toBeTruthy();
        if (!c.full) {   // declared "not a fixed box": the measured fallback (here: the last full size)
            expect(el.hasAttribute('data-lite-box')).toBe(false);
            expect(knownShapedSize(c.type, c.data, CARD_PX, CARD_H_PX)).toBeNull();
            return;
        }
        expect(el.hasAttribute('data-lite-box')).toBe(true);
        expect(el.style.width).toBe('');   // never a borrowed px size
        const light = lightOf(el);
        expect(Math.abs(light.w - c.full.w), `width light ${light.w} vs full ${c.full.w}`).toBeLessThanOrEqual(1);
        expect(Math.abs(light.h - c.full.h), `height light ${light.h} vs full ${c.full.h}`).toBeLessThanOrEqual(1);
        // Arrange / Fit read the same box (zoomed out, hidden, off-screen).
        const arr = knownShapedSize(c.type, c.data, CARD_PX, CARD_H_PX)!;
        expect(Math.abs(arr.w - c.full.w)).toBeLessThanOrEqual(1);
        expect(Math.abs(arr.h - c.full.h)).toBeLessThanOrEqual(1);
    });
});

describe('D. a picture\'s W×H is on its record right after it lands', () => {
    it('putMedia saves W×H by key before it returns (no card drawn)', async () => {
        const g = globalThis as unknown as { createImageBitmap?: unknown };
        const before = g.createImageBitmap;
        g.createImageBitmap = async () => ({ width: 1080, height: 1920, close() {} });
        try {
            const { putMedia } = await import('@/lib/media-store');
            const key = `shot-img:${P}:r1:t1`;
            await putMedia(key, new Blob([new Uint8Array(2048).fill(7)], { type: 'image/jpeg' }));
            expect(useProjectStore.getState().project?.mediaShapes?.[key]).toEqual([1080, 1920]);
        } finally { g.createImageBitmap = before; }
    });
    it('backfill: a key with no W×H is read once from the vault and saved', async () => {
        const g = globalThis as unknown as { createImageBitmap?: unknown };
        const before = g.createImageBitmap;
        g.createImageBitmap = async () => ({ width: 1440, height: 1080, close() {} });
        try {
            const { backfillMediaShapes } = await import('@/lib/media-shape');
            let reads = 0;
            const n = await backfillMediaShapes([`old-img:${P}:x`], async () => { reads++; return new Blob(['x'], { type: 'image/png' }); });
            expect(n).toBe(1); expect(reads).toBe(1);
            expect(useProjectStore.getState().project?.mediaShapes?.[`old-img:${P}:x`]).toEqual([1440, 1080]);
        } finally { g.createImageBitmap = before; }
    });
});
