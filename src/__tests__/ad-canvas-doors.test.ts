// @vitest-environment jsdom
/**
 * AD canvas doors (2026-11-10): readCanvas (every card, by id, with its cables), the Crop door (cropOnCanvas = the
 * picture card's "+" → Edit picture… → the editor's Crop → the Edit card's own run), unwired tool cards from the
 * canvas Tools menu (addToolCard unwired → canvasCardDoors.addToolCardAt), Export audio (exportShotAudio), and the
 * honesty rows that know Crop-on-canvas / readCanvas exist (with honest sentences that must NOT trip them).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const crop = vi.hoisted(() => ({ cropImage: vi.fn(async () => ({ url: 'data:image/png;base64,AAAA', w: 100, h: 100 })) }));
vi.mock('@/lib/image-local-ops', async (orig) => ({ ...(await orig<typeof import('@/lib/image-local-ops')>()), cropImage: crop.cropImage }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<typeof import('@/lib/media-store')>()), getMedia: vi.fn(async () => new Blob(['x'], { type: 'image/png' })) }));

import {
    registerCanvasCardDoors, registerPictureToolDoor, registerShotAudioExporter,
    type CanvasCardDoors, type CanvasNodeView, type CanvasEdgeView, type PictureToolDoor,
} from '@/components/vpb/ltx/muybridge-handle';
import { canvasCardRows, rowMatches, readCanvas, READ_CANVAS_CAP, type CanvasReadContext } from '@/lib/assistant-director/ad-canvas-read';
import { cropOnCanvas, exportShotAudio, addPictureToolCard, NOT_A_CARD_DOOR } from '@/lib/assistant-director/ad-media-export-tools';
import { addToolCard } from '@/lib/assistant-director/ad-muybridge-tools';
import { mediaCardType } from '@/components/vpb/ltx/media-export-door';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { LOOK_ONLY_TOOLS, cantClaimOf } from '@/lib/assistant-director/ad-honesty';
import { proceduresFor } from '@/lib/assistant-director/ad-persona-operations';

const node = (id: string, type: string, data: Record<string, unknown> = {}, x = 0, y = 0): CanvasNodeView => ({ id, type, position: { x, y }, data });
const edge = (source: string, target: string, sourceHandle: string, targetHandle: string): CanvasEdgeView => ({ id: `${source}-${target}`, source, target, sourceHandle, targetHandle });

/** One card of every kind, wired. */
const FIXTURE: { nodes: CanvasNodeView[]; edges: CanvasEdgeView[] } = {
    nodes: [
        node('segment-s1', 'segmentNode', {}, 100, 0),
        node('import-pic', 'importNode', { label: 'Café wide', mediaKey: 'bin:pic1', mediaType: 'image' }, 0, 400),
        node('import-vid', 'importNode', { label: 'Rain take', mediaKey: 'bin:vid1', mediaType: 'video' }, 600, 400),
        node('sound-1', 'soundNode', { label: 'Rain loop', mediaKey: 'bin:snd1' }),
        node('bible-1', 'bibleNode', { kind: 'character', entityId: 'e-sal' }),
        node('cov-1', 'coverageNode', { sceneId: 'sc1', locationId: 'loc1' }),
        node('sticky-1', 'stickyNote', { text: 'More rain in shot 3' }),
        node('group-1', 'groupNode', { label: 'Act one', childNodeIds: ['sticky-1', 'import-pic'] }),
        node('upscale-1', 'upscaleNode', { error: 'boom' }),
        node('reframe-edit', 'reframeNode', { toolKey: 'edit', modifierKind: 'reframe' }),
        node('prompt-1', 'promptNode', { text: 'fog', modifierKind: 'prompt' }),
    ],
    edges: [
        edge('import-pic', 'segment-s1', 'image-out', 'first'),
        edge('import-vid', 'upscale-1', 'image-out', 'clip-in'),
        edge('import-pic', 'reframe-edit', 'image-out', 'image-in'),
        edge('prompt-1', 'segment-s1', 'prompt-out', 'prompt-in'),
    ],
};
const CTX: CanvasReadContext = {
    segments: [{ id: 's1', status: 'done', clipId: 'c1' }],
    shotName: () => 'Shot 1',
    bibleName: (id) => (id === 'e-sal' ? 'Sal' : undefined),
    stillSize: (k) => (k === 'bin:pic1' ? { width: 1920, height: 1080 } : null),
    mediaCardType,
};

function fakeCardDoors(list = FIXTURE): CanvasCardDoors & { addToolCardAt: ReturnType<typeof vi.fn> } {
    return {
        add: vi.fn(), set: vi.fn(), remove: vi.fn(), duplicate: vi.fn(), group: vi.fn(), ungroup: vi.fn(), putBinAsset: vi.fn(),
        putBibleEntry: vi.fn(), putCoverageCard: vi.fn(), openNewPicture: vi.fn(),
        read: (id) => list.nodes.find((n) => n.id === id) ?? null,
        list: () => list,
        addToolCardAt: vi.fn((kind: string) => ({ ok: true as const, cardId: `${kind}-new` })),
    } as unknown as CanvasCardDoors & { addToolCardAt: ReturnType<typeof vi.fn> };
}

URL.createObjectURL = () => 'blob:test';
URL.revokeObjectURL = () => undefined;

beforeEach(() => { registerCanvasCardDoors(null); registerPictureToolDoor(null); registerShotAudioExporter(null); crop.cropImage.mockClear(); });

describe('readCanvas', () => {
    it('lists every card kind with id, name, state, cables and group', () => {
        const rows = canvasCardRows(FIXTURE.nodes, FIXTURE.edges, CTX);
        const by = Object.fromEntries(rows.map((r) => [r.id, r]));
        expect(rows).toHaveLength(FIXTURE.nodes.length);
        expect(by['segment-s1']).toMatchObject({ kind: 'shot', name: 'Shot 1', state: 'made' });
        expect(by['segment-s1'].into).toEqual(['import-pic.image-out→first', 'prompt-1.prompt-out→prompt-in']);
        expect(by['import-pic']).toMatchObject({ kind: 'picture', name: 'Café wide', state: 'ready, 1920×1080', group: 'group-1' });
        expect(by['import-pic'].out).toContain('image-out→segment-s1.first');
        expect(by['import-vid'].kind).toBe('video');
        expect(by['sound-1'].kind).toBe('sound');
        expect(by['bible-1']).toMatchObject({ kind: 'Bible', name: 'character: Sal' });
        expect(by['cov-1'].kind).toBe('Coverage');
        expect(by['sticky-1']).toMatchObject({ kind: 'sticky', name: '"More rain in shot 3"', group: 'group-1' });
        expect(by['group-1'].kind).toBe('group');
        expect(by['upscale-1']).toMatchObject({ kind: 'tool:upscale', state: 'failed' });
        expect(by['reframe-edit'].kind).toBe('tool:edit');
        expect(by['prompt-1'].kind).toBe('tool:prompt');
        expect(by['import-pic'].line).toMatch(/^\[import-pic\] picture · Café wide · ready, 1920×1080 · .* · group group-1$/); // G-1: no canvas spot on the line (data keeps x/y)
        // Never a MediaKey or url in the words.
        expect(rows.map((r) => r.line).join('\n')).not.toMatch(/bin:|blob:|https?:/);
    });
    it('the filter narrows by kind / name / state', () => {
        const rows = canvasCardRows(FIXTURE.nodes, FIXTURE.edges, CTX);
        expect(rows.filter((r) => rowMatches(r, 'videos')).map((r) => r.id)).toEqual(['import-vid']);
        expect(rows.filter((r) => rowMatches(r, 'upscale failed')).map((r) => r.id)).toEqual(['upscale-1']);
        expect(rows.filter((r) => rowMatches(r, 'Sal')).map((r) => r.id)).toEqual(['bible-1']);
        expect(rows.filter((r) => rowMatches(r, 'tool')).length).toBe(3);
    });
    it('the tool reads the canvas\'s own list door, caps big canvases with a hint, and refuses when the canvas is closed', async () => {
        expect((await readCanvas.run({})).ok).toBe(false);
        registerCanvasCardDoors(fakeCardDoors());
        const r = await readCanvas.run({ find: 'picture' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/1 of 11 cards match "picture"/);
        expect(r.message).toMatch(/\[import-pic\]/);
        const many = { nodes: Array.from({ length: READ_CANVAS_CAP + 5 }, (_, i) => node(`s${i}`, 'stickyNote', { text: `n${i}` })), edges: [] };
        registerCanvasCardDoors(fakeCardDoors(many));
        const big = await readCanvas.run({});
        expect(big.message).toMatch(/…and 5 more — narrow with find/);
        expect(LOOK_ONLY_TOOLS.has('readCanvas')).toBe(true);
        expect(readCanvas.reads).toBe(true);
    });
});

describe('Crop on the canvas = the hand\'s Edit picture… → Crop', () => {
    function fakePictureDoor(): PictureToolDoor & { cards: Record<string, { id: string; type: string; data: Record<string, unknown> }> } {
        const cards: Record<string, { id: string; type: string; data: Record<string, unknown> }> = {
            'import-pic': { id: 'import-pic', type: 'importNode', data: { mediaKey: 'bin:pic1', mediaType: 'image' } },
            'import-vid': { id: 'import-vid', type: 'importNode', data: { mediaKey: 'bin:vid1', mediaType: 'video' } },
        };
        return {
            cards,
            addToolCard: vi.fn((cardId: string, toolKey: string) => { const id = `reframe-${toolKey}`; cards[id] = { id, type: 'reframeNode', data: { toolKey } }; return { ok: true as const, cardId: id, reused: false }; }),
            run: vi.fn(async () => ({ ok: true })),
            setParams: vi.fn(),
            read: (id: string) => cards[id] ?? null,
        };
    }
    it('adds the Edit card through the card menu\'s own adder, crops with the editor\'s cropImage and lands it through the Edit card\'s own run', async () => {
        const door = fakePictureDoor(); registerPictureToolDoor(door);
        // The run lands a result card wired from the Edit card (reframed-out) — the canvas list shows it.
        const list = { nodes: [...FIXTURE.nodes], edges: [...FIXTURE.edges] };
        (door.run as ReturnType<typeof vi.fn>).mockImplementation(async (id: string) => { list.edges.push(edge(id, 'mod-result', 'reframed-out', 'image-in')); return { ok: true }; });
        registerCanvasCardDoors(fakeCardDoors(list));
        const r = await cropOnCanvas.run({ cardId: 'import-pic', box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } });
        expect(r.ok, r.message).toBe(true);
        expect(door.addToolCard).toHaveBeenCalledWith('import-pic', 'edit');   // = "+" → Edit picture…
        expect(crop.cropImage).toHaveBeenCalledTimes(1);                      // = the editor's Crop
        expect(door.run).toHaveBeenCalledWith('reframe-edit', expect.objectContaining({ mode: 'crop', imageUrl: 'data:image/png;base64,AAAA', w: 0.5, h: 0.5 }));
        expect(r.data).toMatchObject({ editCardId: 'reframe-edit', resultCardId: 'mod-result' });
        expect(r.message).toMatch(/wired from the Edit card/);
    });
    it('refuses a video card, a missing card, a whole-picture crop and a closed canvas — nothing added', async () => {
        expect((await cropOnCanvas.run({ cardId: 'import-pic', aspect: '1:1' })).ok).toBe(false);
        const door = fakePictureDoor(); registerPictureToolDoor(door);
        expect((await cropOnCanvas.run({ cardId: 'import-vid', aspect: '1:1' })).message).toMatch(/isn't a picture card/);
        expect((await cropOnCanvas.run({ cardId: 'nope', aspect: '1:1' })).message).toMatch(/no card nope/);
        expect((await cropOnCanvas.run({ cardId: 'import-pic', box: { x: 0, y: 0, w: 1, h: 1 } })).message).toMatch(/nothing to crop/);
        expect(door.addToolCard).not.toHaveBeenCalled();
    });
    it('addPictureToolCard takes "edit" (the same menu pick); a crop card request points at cropOnCanvas', async () => {
        const door = fakePictureDoor(); registerPictureToolDoor(door);
        expect((await addPictureToolCard.run({ cardId: 'import-pic', tool: 'edit' })).ok).toBe(true);
        expect(door.addToolCard).toHaveBeenCalledWith('import-pic', 'edit');
        expect(NOT_A_CARD_DOOR.crop).toMatch(/cropOnCanvas/);
    });
});

describe('unwired tool cards (canvas right-click → Tools)', () => {
    it('addToolCard unwired calls the canvas menu\'s own handler through addToolCardAt', async () => {
        const doors = fakeCardDoors(); registerCanvasCardDoors(doors);
        const r = await addToolCard.run({ kind: 'grade', unwired: true, nearCardId: 'import-vid' });
        expect(r.ok, r.message).toBe(true);
        expect(doors.addToolCardAt).toHaveBeenCalledWith('grade', { nearNodeId: 'import-vid' });
        expect(r.data).toMatchObject({ cardId: 'grade-new', kind: 'grade' });
        for (const kind of ['merge', 'matte', 'refine', 'upscale', 'decompress']) {
            expect((await addToolCard.run({ kind, unwired: true })).ok, kind).toBe(true);
        }
        expect(doors.addToolCardAt.mock.calls.map((c) => c[0])).toEqual(['grade', 'merge', 'matte', 'refine', 'upscale', 'decompress']);
    });
});

describe('exportShotAudio = the shot card\'s Export audio', () => {
    it('calls the menu\'s own exporter by shot id and passes its refusal on', async () => {
        expect((await exportShotAudio.run({ shotId: 'segment-s1' })).ok).toBe(false);
        const ex = vi.fn(async (id: string) => (id === 's1' ? { ok: true as const, nodeId: 'sound-9' } : { ok: false as const, error: 'This shot has no sound linked.' }));
        registerShotAudioExporter(ex);
        const r = await exportShotAudio.run({ shotId: 'segment-s1' });
        expect(ex).toHaveBeenCalledWith('s1');
        expect(r).toMatchObject({ ok: true, data: { cardId: 'sound-9' } });
        expect((await exportShotAudio.run({ shotId: 's2' })).message).toMatch(/no sound linked\. Nothing was exported/);
    });
});

describe('registry + honesty', () => {
    it('the new tools are registered and the Muybridge rules say to read the canvas first', () => {
        for (const k of ['readCanvas', 'cropOnCanvas', 'exportShotAudio']) expect(AD_TOOLS.some((t) => t.key === k), k).toBe(true);
        expect(proceduresFor('timeline').map((p) => p.text).join('\n')).toMatch(/call readCanvas and use the card's id/);
    });
    it('a false "can\'t" about Crop on the canvas / listing the canvas names the tool', () => {
        expect(cantClaimOf('Crop is not available as a canvas card, so I made a cropped Bin still instead.')?.key).toBe('cropOnCanvas');
        expect(cantClaimOf("I can't crop that picture.")?.key).toBe('cropPicture');
        expect(cantClaimOf("I don't have a way to list the cards on the canvas.")?.key).toBe('readCanvas');
        expect(cantClaimOf("There's no way for me to know what's on the canvas.")?.key).toBe('readCanvas');
    });
    it('honest sentences do not trip the new rows', () => {
        const honest = [
            'I cropped the café picture to 16:9; the new card sits under the Edit card.',
            "I can't crop it any tighter without cutting off Sal's face.",
            "I couldn't find a card called 'rain' on the canvas.",
            'The canvas has 11 cards on it.',
            "I can't change the background crop until you approve the plan.",
            'Which card on the canvas do you mean — the Upscale card or the Grade card?',
            "I can't delete that shot card because it is on the timeline.",
            'The crop landed as a new picture card wired from the Edit card.',
            "I can't run the Upscale card without your fal key.",
            'Nothing on the canvas changed.',
        ];
        for (const s of honest) expect(cantClaimOf(s)?.key, s).toBeUndefined();
        // Already tried this message → a real result, not a missing tool.
        expect(cantClaimOf('Crop is not available as a canvas card.', [{ tool: 'cropOnCanvas', ok: false, message: 'x' } as never])).toBeUndefined();
    });
});
