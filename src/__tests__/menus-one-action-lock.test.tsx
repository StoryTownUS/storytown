// @vitest-environment jsdom
/**
 * LOCK — Muybridge's top menus = the keys (muybridge-menus-one-action, owner GO 2026-11-29; editor keys match Premiere).
 * One action, two doors: a top-menu item (buildMenuDefinitions.ts) runs the SAME function its key runs
 * (useEditorKeyboard `run`, handed to the menu as `runKey`). The menu used to run its own copies: Undo skipped the
 * shared undo, Delete / Ripple Delete skipped "picture + its sound + the shot boxes go together", Speed skipped
 * "never longer than its file", Split cut only one clip, Select All / Deselect skipped the shot boxes.
 *
 * 1. source lock: buildMenuDefinitions.ts never calls a raw store action where a shared function exists (PAIRS);
 *    every item that shows a key runs THAT key (runKey('<same id>')).
 * 2. spy: clicking the menu item and pressing its key call the same shared function.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

vi.mock('../vendor/ltx-editor/frontend/views/editor/timeline-undo', async (orig) => {
    const real = await orig<typeof import('../vendor/ltx-editor/frontend/views/editor/timeline-undo')>();
    return { ...real, undoTimelineEdit: vi.fn(real.undoTimelineEdit) };
});
vi.mock('../vendor/ltx-editor/frontend/views/editor/timeline-delete', async (orig) => {
    const real = await orig<typeof import('../vendor/ltx-editor/frontend/views/editor/timeline-delete')>();
    return { ...real, deleteTimelineItems: vi.fn(real.deleteTimelineItems), rippleDeleteTimelineItems: vi.fn(real.rippleDeleteTimelineItems) };
});
vi.mock('../vendor/ltx-editor/frontend/views/editor/premiere-edits', async (orig) => {
    const real = await orig<typeof import('../vendor/ltx-editor/frontend/views/editor/premiere-edits')>();
    return { ...real, clipAtSpeed: vi.fn(real.clipAtSpeed), clipsToCut: vi.fn(real.clipsToCut) };
});

import { undoTimelineEdit } from '../vendor/ltx-editor/frontend/views/editor/timeline-undo';
import { deleteTimelineItems, rippleDeleteTimelineItems } from '../vendor/ltx-editor/frontend/views/editor/timeline-delete';
import { clipAtSpeed, clipsToCut } from '../vendor/ltx-editor/frontend/views/editor/premiere-edits';
import { EditorStoreProvider, createEditorStore } from '../vendor/ltx-editor/frontend/views/editor/editor-store';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import { useEditorKeyboard, type RunEditorKey } from '../vendor/ltx-editor/frontend/views/editor/useEditorKeyboard';
import { useBuildMenuDefinitions } from '../vendor/ltx-editor/frontend/views/editor/buildMenuDefinitions';
import { PREMIERE_LAYOUT, type ActionId } from '../vendor/ltx-editor/frontend/lib/keyboard-shortcuts';
import type { MenuDefinition } from '../vendor/ltx-editor/frontend/components/MenuBar';

const MENU = readFileSync('src/vendor/ltx-editor/frontend/views/editor/buildMenuDefinitions.ts', 'utf8');

/** raw store call in the menu → the shared function its key / the AD use instead. */
const PAIRS: Array<[RegExp, string]> = [
    [/actions\.undo\(/, "runKey('edit.undo') → undoTimelineEdit (the AD's undoEdit)"],
    [/actions\.redo\(/, "runKey('edit.redo')"],
    [/actions\.deleteClips\(/, "runKey('edit.delete') → deleteTimelineItems"],
    [/rippleDeleteClips\(/, "runKey('edit.rippleDelete') → rippleDeleteTimelineItems"],
    [/actions\.splitClipsAtTime\(/, "runKey('edit.addEdit') → clipsToCut + split"],
    [/actions\.duplicateClips\(/, "runKey('edit.duplicate')"],
    [/actions\.selectAllClips\(/, "runKey('edit.selectAll') (shot boxes too)"],
    [/actions\.clearClipSelection\(/, "runKey('edit.deselect') (shot boxes too)"],
    [/actions\.(cut|copy|paste)Selection\(/, "runKey('edit.cut' | 'edit.copy' | 'edit.paste')"],
    [/actions\.zoom(In|Out)\(/, "runKey('timeline.zoomIn' | 'timeline.zoomOut')"],
    [/actions\.setActiveTool\(/, "runKey('tool.*')"],
    [/updateClip\([^)]*\{\s*speed:\s*[\d.]+\s*\}/, 'clipAtSpeed (right-click Speed / the AD setClipSpeed)'],
];

describe('lock: the top menu calls the shared functions, never a raw store copy', () => {
    it.each(PAIRS)('no %s in buildMenuDefinitions.ts', (re, use) => {
        expect(re.test(MENU), `use ${use}`).toBe(false);
    });

    it('every item that shows a key runs THAT key', () => {
        const items = [...MENU.matchAll(/shortcut: getShortcutLabel\(p\.kbLayout, '([\w.]+)'\), action: \(\) => ([^,]+?),?\s*(?:disabled|\})/g)];
        expect(items.length).toBeGreaterThanOrEqual(30);
        const off = items.filter(([, id, act]) => act.trim() !== `p.runKey('${id}')`).map(([, id, act]) => `${id}: ${act}`);
        expect(off).toEqual([]);
        // and no item shows a key without running it
        expect(MENU.match(/shortcut: getShortcutLabel/g)!.length).toBe(items.length);
    });

    it('Speed uses clipAtSpeed with the file-length max', () => {
        expect(MENU).toMatch(/clipAtSpeed\(clip, speed, selectClipMaxDuration\(getEditorState\(\), \{ \.\.\.clip, speed \}\)\)/);
    });
});

describe('lock: one "Add to timeline", the app\'s own boxes', () => {
    const ED = 'src/vendor/ltx-editor/frontend/';
    it('Assets "Add to Timeline" = overwriteAtPlayhead (the Bin / card door), never track 0 at 0 s', () => {
        const panel = readFileSync(ED + 'views/editor/VideoEditorAssetsPanel.tsx', 'utf8');
        expect(panel).toMatch(/overwriteAtPlayhead\(getEditorState, actions, asset\)/);
        expect(panel).not.toMatch(/insertAssetsToTimeline\(\{ assets: \[asset\], trackIndex, startTime \}\)/);
    });
    it.each(['views/editor/VideoEditorTimelineEditingPanel.tsx', 'views/editor/AssetContextMenu.tsx', 'views/editor/TakeContextMenu.tsx',
        'views/editor/VideoEditorAssetsPanel.tsx', 'views/editor/ClipPropertiesPanel.tsx', 'components/KeyboardShortcutsModal.tsx'])(
        '%s: no native confirm()/prompt() box', (f) => {
            const src = readFileSync(ED + f, 'utf8').replace(/\/\/.*$/gm, '');
            expect(src).not.toMatch(/(^|[^.\w])(confirm|prompt)\(/m);
        });
    it('right-click Delete / Ripple Delete = the keys\' functions', () => {
        const ctx = readFileSync(ED + 'views/editor/ClipContextMenu.tsx', 'utf8');
        expect(ctx).toMatch(/rippleDeleteTimelineItems\(getEditorState, editorActions, \[clip\.id\]\)/);
        expect(ctx).toMatch(/deleteTimelineItems\(getEditorState, editorActions, \{ clipIds: selectedClipIds/);
        expect(ctx).not.toMatch(/rippleDeleteClips\(/);
    });
});

/* ── spy: the menu item and the key call the same function ── */
function model() {
    const asset = (id: string, type: string, duration: number) => ({ id, type, path: `/m/${id}.mp4`, duration, createdAt: 0, takes: [{ path: `/m/${id}.mp4`, duration, createdAt: 0 }], activeTakeIndex: 0 });
    return {
        assets: [asset('a-vid', 'video', 10)],
        bins: [],
        timelines: [{
            id: 'tl-1', name: 'Cut One', createdAt: 0,
            tracks: [
                { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' as const },
                { id: 'track-a1', name: 'A1', muted: false, locked: false, sourcePatched: true, kind: 'audio' as const },
            ],
            clips: [
                { id: 'c1', assetId: 'a-vid', type: 'video', startTime: 0, duration: 4, trimStart: 0, trimEnd: 0, speed: 1, trackIndex: 0 },
                { id: 'c2', assetId: 'a-vid', type: 'video', startTime: 4, duration: 4, trimStart: 4, trimEnd: 3, speed: 1, trackIndex: 0 },
            ],
            subtitles: [],
        }],
        activeTimelineId: 'tl-1',
    } as unknown as EditorState['editorModel'];
}

let root: Root | null = null;
let host: HTMLElement;
let menus: MenuDefinition[] = [];
let store: ReturnType<typeof createEditorStore>;
const ref = <T,>(v: T) => ({ current: v });

function Harness() {
    const runKey: RunEditorKey = useEditorKeyboard({
        refs: {
            kbLayoutRef: ref(PREMIERE_LAYOUT), isKbEditorOpenRef: ref(false), getState: () => store.getState().state,
            playbackTimeRef: ref(0), sourceDispatchRef: ref(() => {}), sourcePauseRef: ref(() => {}),
            centerOnPlayheadRef: ref(false), getMinZoomRef: ref(() => 0.1), gapGenerateModeRef: ref(null),
            clearSelectedGapRef: ref(() => {}), closeSelectedGapRef: ref(() => {}), fitToViewRef: ref(() => {}),
            toggleFullscreenRef: ref(() => {}), insertEditRef: ref(() => {}), overwriteEditRef: ref(() => {}), matchFrameRef: ref(() => {}),
        },
        context: { deleteAssetActionRef: ref(() => {}) },
    });
    menus = useBuildMenuDefinitions({
        kbLayout: PREMIERE_LAYOUT, fileInputRef: ref(null), subtitleFileInputRef: ref(null),
        handleExportTimelineXml: () => {}, handleExportSrt: () => {}, handleInsertEdit: () => {}, handleOverwriteEdit: () => {},
        handleMatchFrame: () => {}, setKbEditorOpen: () => {}, fitToViewRef: ref(() => {}), handleResetLayout: () => {},
        canUseIcLora: false, onICLoraClip: () => {}, runKey,
    });
    return null;
}

const item = (menu: string, id: string) => {
    const it = menus.find((m) => m.id === menu)!.items.find((i) => i.id === id);
    if (!it?.action) throw new Error(`no ${menu} → ${id}`);
    return it;
};
const press = (action: ActionId) => {
    const c = PREMIERE_LAYOUT[action]![0];
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: c.key === 'delete' ? 'Delete' : c.key, ctrlKey: !!c.ctrl, shiftKey: !!c.shift, altKey: !!c.alt, bubbles: true })); });
};
const select = (...ids: string[]) => act(() => { store.getState().setStateWithoutHistory((s: EditorState) => ({ ...s, session: { ...s.session, selection: { ...s.session.selection, clipIds: new Set(ids) } } })); });
const clipIds = () => store.getState().state.editorModel.timelines[0].clips.map((c) => c.id);

beforeEach(() => {
    vi.clearAllMocks();
    store = createEditorStore(createInitialEditorState(model(), { ...DEFAULT_LAYOUT }));
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(<EditorStoreProvider store={store}><Harness /></EditorStoreProvider>); });
});
afterEach(() => { if (root) { act(() => root!.unmount()); root = null; host.remove(); } });

describe('menu item = key: the same shared function runs', () => {
    it('Edit → Undo and Ctrl+Z → undoTimelineEdit', () => {
        act(() => item('edit', 'undo').action!());
        press('edit.undo');
        expect(vi.mocked(undoTimelineEdit)).toHaveBeenCalledTimes(2);
    });

    it('Clip → Delete and the Delete key → deleteTimelineItems (same ask)', () => {
        select('c1');
        act(() => item('clip', 'delete').action!());
        expect(clipIds()).toEqual(['c2']);
        select('c2');
        press('edit.delete');
        expect(clipIds()).toEqual([]);
        const calls = vi.mocked(deleteTimelineItems).mock.calls.map((c) => [[...c[2].clipIds], c[2].keepLinks]);
        expect(calls).toEqual([[['c1'], false], [['c2'], false]]);
    });

    it('Clip → Ripple Delete and its key → rippleDeleteTimelineItems', () => {
        select('c1');
        act(() => item('clip', 'ripple-delete').action!());
        expect(store.getState().state.editorModel.timelines[0].clips.find((c) => c.id === 'c2')?.startTime).toBe(0); // gap closed
        select('c2');
        press('edit.rippleDelete');
        expect(vi.mocked(rippleDeleteTimelineItems)).toHaveBeenCalledTimes(2);
    });

    it('Clip → Add Edit and its key → clipsToCut (every clip under the playhead when none is selected)', () => {
        act(() => { store.getState().setStateWithoutHistory((s: EditorState) => ({ ...s, session: { ...s.session, transport: { ...s.session.transport, currentTime: 2 } } })); });
        act(() => item('clip', 'split').action!());
        expect(clipIds()).toHaveLength(3);
        press('edit.addEdit');
        expect(vi.mocked(clipsToCut)).toHaveBeenCalledTimes(2);
    });

    it('Clip → Speed: 0.5x = clipAtSpeed — never longer than the file', () => {
        select('c2'); // 4 s of a 10 s file from 4 s, 3 s left after it → at 0.5x it would run 8 s, the file allows (10-4-3)/0.5 = 6 s
        act(() => item('clip', 'speed-050').action!());
        expect(vi.mocked(clipAtSpeed)).toHaveBeenCalledTimes(1);
        const c2 = store.getState().state.editorModel.timelines[0].clips.find((c) => c.id === 'c2')!;
        expect(c2.speed).toBe(0.5);
        expect(c2.duration).toBe(6);
    });
});
