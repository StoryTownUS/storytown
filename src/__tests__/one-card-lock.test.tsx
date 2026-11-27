// @vitest-environment jsdom
/* LOCK — ONE CARD (owner GO 2026-11-13: "a card is a container; it should be ONE thing — fix once, every kind gets it";
   "lock it so this doesn't happen again"). See LOCKS.md rows 2026-11-13.
     A. ONE-CARD CHECK: every card type the canvas registers (canvas-node-types.ts) renders with StCard as its root
        (`data-st-card`), full AND zoomed out (the light card) — except the phase-2 names on card/not-yet-one-card.ts.
        A new type that is not StCard fails here.
     B. SHRINK-ONLY: the phase-2 list has a pinned count. Adding a name fails; removing one asks you to lower the count.
     C. ONE PICTURE FRAME: no <img>/<video> for a card's main media and no `object-fit: cover` on card media anywhere
        under src/components/vpb outside card/CardMedia.tsx — except the phase-2 files/rules (shrink-only too) and
        thumbnails in menus/pickers/panels (excluded by path).
     D. SAME ANSWERS: a canvas of every StCard kind keeps the SAME handle ids + sides (saved cables connect by them)
        and the AD's canvas read says the SAME lines as before the move (pinned below, taken from the pre-StCard code). */
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlow, ReactFlowProvider, type Node, type NodeProps } from '@xyflow/react';
import { nodeTypes } from '@/components/vpb/canvas-node-types';
import { NOT_YET_ONE_CARD } from '@/components/vpb/card/not-yet-one-card';
import { speedNodeTypes } from '@/components/vpb/canvas-speed';
import { useSegments } from '@/stores/segment-store';
import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';
import { canvasCardRows, type CanvasReadContext } from '@/lib/assistant-director/ad-canvas-read';
import { mediaCardType } from '@/components/vpb/ltx/media-export-door';
import type { CanvasNodeView, CanvasEdgeView } from '@/components/vpb/ltx/muybridge-handle';
import { BIBLE_NODE_TYPE } from '@/components/vpb/bible-canvas';
import { COVERAGE_NODE_TYPE } from '@/components/vpb/coverage-card';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const SRC = resolve(__dirname, '..');
const VPB = resolve(SRC, 'components/vpb');
const read = (p: string) => readFileSync(p, 'utf8');

/* ── B. the pinned size of the phase-2 list ── */
const PINNED_NOT_YET = 12;

/** Minimal data that lets each StCard kind draw (identity by id — a segment card finds its shot by `segmentId`). */
const DATA: Record<string, Record<string, unknown>> = {
    cardNode: { shotIndex: 0, shotLabel: '1A', cssAspect: '16 / 9' },
    shotCard: { shotIndex: 0, shotLabel: '1A', cssAspect: '16 / 9' },
    importNode: { label: 'Café wide', mediaType: 'image' },
    segmentNode: { segmentId: 'seg-lock' },
};
const SEGMENT = { id: 'seg-lock', job: 'image-to-video', status: 'empty', prompt: 'rain', duration: 5, mentions: [] };
const SOUND_SEGMENT = { id: 'seg-sound', job: 'text-to-music', status: 'empty', prompt: 'strings', duration: 5, mentions: [] };
/** Kinds that draw differently by their data (a sound shot, a sound picture card) — checked as their own rows. */
const VARIANTS: Record<string, { type: string; data: Record<string, unknown> }> = {
    'segmentNode:sound': { type: 'segmentNode', data: { segmentId: 'seg-sound' } },
    'importNode:audio': { type: 'importNode', data: { label: 'Rain', mediaType: 'audio' } },
    'importNode:video': { type: 'importNode', data: { label: 'Take', mediaType: 'video' } },
};

let host: HTMLDivElement | null = null; let root: Root | null = null;
function mount(types: Record<string, React.ComponentType<NodeProps>>, nodes: Node[], zoom = 1) {
    host = document.createElement('div');
    host.style.width = '1600px'; host.style.height = '1000px';
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
        root!.render(
            <EditorStoreProvider store={createEditorStore(createInitialEditorState(
                { assets: [], bins: {}, timelines: [], activeTimelineId: null } as never, { ...DEFAULT_LAYOUT }))}>
                <ReactFlowProvider>
                    <div style={{ width: 1600, height: 1000 }}>
                        <ReactFlow nodes={nodes} edges={[]} nodeTypes={types} defaultViewport={{ x: 0, y: 0, zoom }} minZoom={0.05} />
                    </div>
                </ReactFlowProvider>
            </EditorStoreProvider>,
        );
    });
}
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); host = null; });
beforeAll(() => {
    useSegments.setState({ segments: [SEGMENT, SOUND_SEGMENT] } as never);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);   // React Flow's "parent size" chatter in jsdom
});
afterAll(() => { useSegments.setState({ segments: [] } as never); vi.restoreAllMocks(); });

const ALL_TYPES = Object.keys(nodeTypes);
const ON_ST_CARD = ALL_TYPES.filter(t => !NOT_YET_ONE_CARD.includes(t));
const nodeOf = (type: string, i = 0): Node => ({ id: `n-${type}-${i}`, type, position: { x: i * 600, y: 0 }, data: { ...(DATA[type] ?? {}) } });
const rootOf = (type: string) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="n-${type}-0"]`)?.firstElementChild as HTMLElement | null;

describe('A · every canvas card type is StCard (full and zoomed out)', () => {
    it('the registry is read (and phase 1 moved the shot, storyboard frame, picture and tool cards)', () => {
        expect(ALL_TYPES.length).toBeGreaterThan(15);
        for (const t of ['cardNode', 'shotCard', 'importNode', 'segmentNode', 'upscaleNode', 'refineNode', 'decompressNode']) expect(ON_ST_CARD).toContain(t);
    });
    for (const type of ON_ST_CARD) {
        it(`${type}: its root is StCard (data-st-card="${type}")`, () => {
            mount(nodeTypes as Record<string, React.ComponentType<NodeProps>>, [nodeOf(type)]);
            const el = rootOf(type);
            expect(el, `${type} drew nothing — give it minimal data in DATA`).toBeTruthy();
            expect(el!.getAttribute('data-st-card'),
                `${type} is a canvas card but its root is not StCard. Build it from <StCard> (src/components/vpb/card/StCard.tsx): ` +
                `"Every canvas card is StCard. New kind = StCard + its back."`).toBe(type);
        });
    }
    it('zoomed out, EVERY type (phase 2 too) is StCard\'s light mode — one light look', () => {
        const speed = speedNodeTypes(nodeTypes as Record<string, React.ComponentType<NodeProps>>, ['groupNode']);
        const types = ALL_TYPES.filter(t => t !== 'groupNode');
        mount(speed, types.map((t, i) => ({ ...nodeOf(t), id: `n-${t}-0`, position: { x: i * 600, y: 0 } })), 0.1);
        for (const t of types) {
            const el = rootOf(t);
            expect(el?.getAttribute('data-st-card'), `${t} light card`).toBe(t);
            expect(el?.classList.contains('st-card--light'), `${t} light card`).toBe(true);
        }
    });
});

describe('B · the phase-2 list may only shrink', () => {
    it(`it holds exactly ${PINNED_NOT_YET} names`, () => {
        const n = NOT_YET_ONE_CARD.length;
        expect(n, n > PINNED_NOT_YET
            ? `A name was ADDED to src/components/vpb/card/not-yet-one-card.ts — that list may only shrink. Build the new card kind on StCard instead (StCard + its back).`
            : `A kind left the phase-2 list (good!). Now lower PINNED_NOT_YET in src/__tests__/one-card-lock.test.tsx to ${n}.`).toBe(PINNED_NOT_YET);
    });
    it('every name on it is a registered card type, once', () => {
        expect(new Set(NOT_YET_ONE_CARD).size).toBe(NOT_YET_ONE_CARD.length);
        for (const t of NOT_YET_ONE_CARD) expect(ALL_TYPES, `${t} is not a canvas type any more — remove it from the list`).toContain(t);
    });
});

/* ── C. ONE PICTURE FRAME ── */
function files(dir: string, ext: RegExp): string[] {
    return readdirSync(dir).flatMap(f => {
        const p = resolve(dir, f);
        return statSync(p).isDirectory() ? files(p, ext) : ext.test(f) ? [p] : [];
    });
}
/** Not cards: menus, pickers, popovers, panels, the Bin, lightboxes/overlays, the timeline, the canvas host, the old storyboard page. */
const NOT_A_CARD = [/^Bin/, /^Vpb/, /Picker/, /Popover/, /Overlay/, /Lightbox/, /QuickLook/, /Panel/, /Shelf/, /Settings/, /Timeline/i,
    /timeline-thumb/, /version-badge/, /^StepInside/, /^PerfReimagineBody/, /^TransitionCard/, /^SceneHeader/, /^ShotIngredients/, /^MuybridgeNodeGraph/];
/** Each registered type → its component's file (read off canvas-node-types.ts), so phase-2 FILES follow the phase-2 names. */
function fileOfType(type: string): string {
    const reg = read(resolve(VPB, 'canvas-node-types.ts'));
    const keyOf = (k: string) => (k === '[BIBLE_NODE_TYPE]' ? BIBLE_NODE_TYPE : k === '[COVERAGE_NODE_TYPE]' ? COVERAGE_NODE_TYPE : k);
    const comp = [...reg.matchAll(/^\s*(\w+|\[\w+\]):\s*(\w+),/gm)].find(m => keyOf(m[1]) === type)?.[2];
    const imp = comp ? new RegExp(`import ${comp} from '\\./([^']+)'`).exec(reg)?.[1] : undefined;
    return imp ? `${imp}.tsx` : '';
}
/** Phase-2 card pieces that are not a registered type's own file (shrink-only, pinned): the modifier bodies, the old unregistered shot node. */
const PHASE2_EXTRA_FILES = ['ModifierBodies.tsx', 'MuybridgeShotNode.tsx'];
const PINNED_EXTRA_FILES = 2;
/** CSS rules with object-fit: cover that belong to phase-2 cards / non-card panels (shrink-only, pinned). Thumbnails (thumb/chip/menu) are not card media. */
const COVER_ALLOWED = ['.vpb-shot-image', '.muybridge-inline-video', '.muybridge-output-kf-img', '.muybridge-output-poster__img',
    '.muybridge-import-preview', '.muybridge-reframe-master-img', '.muybridge-edit-result__img', '.dv-frame img'];
const PINNED_COVER_ALLOWED = 8;
const THUMB = /thumb|chip|menu|kf-line|muybridge-tl-/;
const stripComments = (s: string) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

describe('C · one picture frame (CardMedia) for every card', () => {
    const phase2Files = new Set([...NOT_YET_ONE_CARD.map(fileOfType), ...PHASE2_EXTRA_FILES]);
    it('the phase-2 file lists may only shrink', () => {
        expect(PHASE2_EXTRA_FILES.length, 'PHASE2_EXTRA_FILES may only shrink — lower PINNED_EXTRA_FILES when one moves to CardMedia').toBe(PINNED_EXTRA_FILES);
        expect(COVER_ALLOWED.length, 'COVER_ALLOWED may only shrink — lower PINNED_COVER_ALLOWED when one goes').toBe(PINNED_COVER_ALLOWED);
        for (const t of NOT_YET_ONE_CARD) expect(fileOfType(t), `file of ${t}`).toMatch(/\.tsx$/);
    });
    it('no <img>/<video> outside CardMedia in any card file under src/components/vpb', () => {
        const bad: string[] = [];
        for (const p of files(VPB, /\.tsx$/)) {
            const rel = relative(VPB, p);
            const base = rel.split('/').pop()!;
            if (rel === 'card/CardMedia.tsx' || phase2Files.has(rel) || NOT_A_CARD.some(r => r.test(base))) continue;
            const src = stripComments(read(p));
            for (const m of src.matchAll(/<(img|video)[\s>]/g)) bad.push(`${rel}: <${m[1]}> at ${src.slice(0, m.index).split('\n').length}`);
        }
        expect(bad, 'A card draws its own picture. Use <CardMedia> (src/components/vpb/card/CardMedia.tsx) — the ONE frame: real shape, never cropped.').toEqual([]);
    });
    it('no object-fit: cover on card media in any stylesheet under src/components/vpb', () => {
        const bad: string[] = [];
        for (const p of files(VPB, /\.css$/)) {
            const css = read(p).replace(/\/\*[\s\S]*?\*\//g, '');
            for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
                if (!/object-fit:\s*cover/.test(m[2])) continue;
                const sel = m[1].trim();
                if (THUMB.test(sel) || COVER_ALLOWED.some(a => sel.includes(a))) continue;
                bad.push(`${relative(VPB, p)}: ${sel}`);
            }
        }
        expect(bad, 'A card picture is cropped (object-fit: cover). Card media is contain — the CardMedia frame takes the real shape.').toEqual([]);
    });
    it('CardMedia itself never crops', () => {
        expect(read(resolve(VPB, 'card/st-card.css'))).not.toMatch(/object-fit:\s*cover/);
        expect(read(resolve(VPB, 'card/CardMedia.tsx'))).not.toMatch(/objectFit:\s*'cover'/);
    });
});

/* ── D. same answers before/after (pinned from the pre-StCard code, 2026-11-13) ── */
describe('D · cables and the AD read the same as before the move', () => {
    /** Handle ids + sides each StCard kind mounts (saved cables connect by these). */
    function handles(key: string): string[] {
        const v = VARIANTS[key];
        const type = v?.type ?? key;
        mount(nodeTypes as Record<string, React.ComponentType<NodeProps>>, [{ ...nodeOf(type), data: { ...(v?.data ?? DATA[type] ?? {}) } }]);
        return [...document.querySelectorAll(`.react-flow__node[data-id="n-${type}-0"] .react-flow__handle`)]
            .map(h => `${h.classList.contains('source') ? 'out' : 'in'}:${h.getAttribute('data-handleid')}@${h.getAttribute('data-handlepos')}`)
            .sort();
    }
    const BEFORE: Record<string, string[]> = {
        'cardNode': ["in:frame-in@top", "in:in@top", "in:prompt-in@top", "in:sequence-in@left", "out:audio-out@bottom", "out:cable-left@left", "out:cable-right@right", "out:image-out@bottom", "out:out@bottom", "out:sequence-out@right"],
        'shotCard': ["in:frame-in@top", "in:in@top", "in:prompt-in@top", "in:sequence-in@left", "out:audio-out@bottom", "out:cable-left@left", "out:cable-right@right", "out:image-out@bottom", "out:out@bottom", "out:sequence-out@right"],
        'importNode': ["in:frame-in@top", "in:image-in@top", "in:in@top", "in:prompt-in@top", "in:sequence-in@left", "out:cable-left@left", "out:cable-right@right", "out:image-out@bottom", "out:out@bottom", "out:sequence-out@right"],
        'importNode:audio': ["in:frame-in@top", "in:image-in@top", "in:in@top", "in:prompt-in@top", "out:audio-out@bottom", "out:cable-left@left", "out:cable-right@right", "out:out@bottom"],
        'importNode:video': ["in:frame-in@top", "in:image-in@top", "in:in@top", "in:prompt-in@top", "in:sequence-in@left", "out:cable-left@left", "out:cable-right@right", "out:image-out@bottom", "out:out@bottom", "out:sequence-out@right"],
        'segmentNode': ["in:audio-in@left", "in:bible-in@top", "in:in@top", "in:pictures@top", "in:prompt@top", "out:cable-right@right", "out:out@bottom"],
        'segmentNode:sound': ["in:audio-in@left", "in:in@top", "in:prompt@top", "out:cable-right@right", "out:out@bottom"],
        'refineNode': ["in:finish-clip-in@left", "out:finish-clip-out@right"],
        'upscaleNode': ["in:finish-clip-in@left", "out:finish-clip-out@right"],
        'decompressNode': ["in:finish-clip-in@left", "out:finish-clip-out@right"],
        'mergeNode': ["in:merge-bg-in@left", "in:merge-fg-in@left", "in:merge-matte-in@left", "out:merge-clip-out@right"],
        'matteNode': ["in:matte-clip-in@left", "out:matte-out@right"],
        'gradeNode': ["in:finish-clip-in@left", "out:finish-clip-out@right"],
    };
    for (const type of Object.keys(BEFORE)) {
        it(`${type}: the same handle ids on the same sides`, () => { expect(handles(type)).toEqual(BEFORE[type]); });
    }

    const node = (id: string, type: string, data: Record<string, unknown> = {}, x = 0, y = 0): CanvasNodeView => ({ id, type, position: { x, y }, data });
    const edge = (source: string, target: string, sourceHandle: string, targetHandle: string): CanvasEdgeView => ({ id: `${source}-${target}`, source, target, sourceHandle, targetHandle });
    const CANVAS = {
        nodes: [
            node('card-1', 'cardNode', { shotIndex: 0, shotLabel: '1A', approvedImageUrl: 'blob:x', mediaKey: 'shot-img:1' }, 0, 0),
            node('segment-s1', 'segmentNode', { segmentId: 's1' }, 700, 0),
            node('segment-s2', 'segmentNode', { segmentId: 's2' }, 1400, 0),
            node('import-pic', 'importNode', { label: 'Café wide', mediaKey: 'bin:pic1', mediaType: 'image' }, 0, 600),
            node('import-snd', 'importNode', { label: 'Rain', mediaKey: 'bin:snd1', mediaType: 'audio' }, 700, 600),
            node('upscale-1', 'upscaleNode', {}, 1400, 600),
        ],
        edges: [
            edge('import-pic', 'segment-s1', 'image-out', 'pictures'),
            edge('card-1', 'segment-s1', 'image-out', 'pictures'),
            edge('import-snd', 'segment-s1', 'audio-out', 'audio-in'),
            edge('segment-s1', 'upscale-1', 'out', 'finish-clip-in'),
        ],
    };
    const CTX: CanvasReadContext = {
        segments: [{ id: 's1', status: 'done', clipId: 'c1' }, { id: 's2', status: 'empty' }],
        shotName: (id) => (id === 's1' ? 'Shot 1' : 'Sound 2'),
        bibleName: () => undefined,
        stillSize: (k) => (k === 'bin:pic1' ? { width: 1920, height: 1080 } : null),
        mediaCardType,
    };
    it('the AD reads the 3-kind canvas (+ a tool card) exactly as before', () => {
        // G-1 (2026-11-24): a tool card says its plain name (card + engine), no line prints a canvas spot (x/y stay in data)
        expect(canvasCardRows(CANVAS.nodes, CANVAS.edges, CTX).map(r => r.line)).toEqual([
            "[card-1] picture · Picture · ready · out: image-out→segment-s1.pictures",
            "[segment-s1] shot · Shot 1 · made · in: import-pic.image-out→pictures, card-1.image-out→pictures, import-snd.audio-out→audio-in · out: out→upscale-1.finish-clip-in",
            "[segment-s2] shot · Sound 2 · not made",
            "[import-pic] picture · Café wide · ready, 1920×1080 · out: image-out→segment-s1.pictures",
            "[import-snd] picture · Rain · ready · out: audio-out→segment-s1.audio-in",
            "[upscale-1] tool:upscale · Upscale (no engine picked) · not made · in: segment-s1.out→finish-clip-in",
        ]);
    });
});
