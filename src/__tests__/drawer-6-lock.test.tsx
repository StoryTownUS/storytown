// @vitest-environment jsdom
/**
 * LOCK — AD drawer, owner bugs found live 2026-11-15 (job drawer-6; LOCKS.md rows "DRAWER HOLDS FOR ITS MENUS",
 * "DRAWER FORGIVING EDGE", "PUT IN TIMELINE = OVERWRITE AT THE PLAYHEAD").
 *  1. "LTX tools ▾" open in the drawer → pointer leaves the drawer root → past LEAVE_MS the drawer AND the menu are still
 *     open, and a row still runs the tool (the GPU tool window event = the one runner).
 *  2. the leave delay is forgiving (~600 ms), moving back in cancels the tuck, the card sits in a 12 px invisible reach.
 *  3. the sink = Premiere's Overwrite at the playhead on V1: start = playhead, clips outside the covered span keep their
 *     ids + starts, nothing ripples, ONE undo step, the line names the track + timecode. Every door uses that ONE function.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('@/lib/media-url-cache', async (orig) => ({ ...(await orig<typeof import('@/lib/media-url-cache')>()), resolveMediaUrl: async () => null,
    resolveMediaUrls: async (keys: string[]) => new Map(keys.map((k) => [k, `blob:${k}`])), getCachedMimeType: () => undefined }));
vi.mock('@/hooks/use-media-url', () => ({ useMediaUrl: () => null, useMediaUrls: () => new Map() }));

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ADTakesDrawer, { LEAVE_MS } from '@/components/assistant-director/ADTakesDrawer';
import { useADDrawer } from '@/stores/ad-drawer-store';
import { useMakeBox } from '@/stores/make-box-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { registerClipKeyReader, registerGpuToolRunner } from '@/components/vpb/ltx/muybridge-handle';
import { GPU_TOOL_WINDOW_EVENT } from '@/components/vpb/ltx/GpuToolWindow';
import { overwriteAtPlayhead } from '@/components/vpb/ltx/overwrite-at-playhead';
import { createEditorStore, type EditorActions } from '../vendor/ltx-editor/frontend/views/editor/editor-store';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import { selectActiveTimeline } from '../vendor/ltx-editor/frontend/views/editor/editor-selectors';
import * as editorActions from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import type { Asset, TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model';
import type { MakeResult } from '@/lib/make-box/make-run';
import type { BinAsset } from '@/lib/schema';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

let root: Root | null = null;
let host: HTMLDivElement;
const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const fire = async (el: Element, type: string, init: MouseEventInit = {}) => { await act(async () => { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init })); }); };
/** React's onPointerLeave/Enter are built from pointerout/pointerover. */
const leave = (el: Element) => fire(el, 'pointerout', { relatedTarget: document.body });
const enter = (el: Element) => fire(el, 'pointerover', { relatedTarget: document.body });

const take: MakeResult = { id: 'r1', mode: 'video', ok: true, take: 2, run: 1, runs: 1, line: 'Take 2 made.', checked: true, mediaKey: 'vid:take2',
    shotId: 'shot-1', clipId: 'clip-1', again: { mode: 'video', shotId: 'shot-1', pin: 'x|y' } };

beforeEach(async () => {
    localStorage.clear();
    useProjectStore.getState().newProject('Drawer 6');
    useProjectStore.getState().addBinAsset({ id: 'ba-take2', mediaKey: 'vid:take2', type: 'gen', label: 'Shot A T2', createdAt: 1 } as BinAsset);
    useADDrawer.setState({ view: 'open', all: false, focusId: null, moved: {}, inChat: {}, seen: {} });
    useSegments.setState({ segments: [] });
    useMakeBox.setState({ results: [take], marks: {}, running: { video: '', picture: '' } });
    useADConversationStore.setState({ turns: [] });
    process.env.NEXT_PUBLIC_COMFYUI_URL = 'http://gpu.test:8188';
    registerGpuToolRunner((async () => ({ ok: true })) as never);
    registerClipKeyReader(((id: string) => (id === 'clip-1' ? { kind: 'video', mediaKey: 'vid:take2', takes: [{ take: 2, key: 'vault-2', active: true }] } : null)) as never);
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<ADTakesDrawer />); });
});
afterEach(async () => {
    if (root) await act(async () => { root!.unmount(); });
    vi.useRealTimers();
    root = null;
    document.body.innerHTML = '';
    registerClipKeyReader(null); registerGpuToolRunner(null);
    delete process.env.NEXT_PUBLIC_COMFYUI_URL;
});

const drawer = () => q('[data-testid="ad-drawer"]')!;
const ltxTrigger = () => [...drawer().querySelectorAll('button')].find((b) => b.textContent === 'LTX tools ▾')!;

describe('1 · a menu opened from the drawer holds it open', () => {
    it('LTX tools open → pointer leaves → past LEAVE_MS the drawer and the menu are open, a row runs the tool', async () => {
        expect(ltxTrigger()).toBeTruthy();
        await act(async () => { ltxTrigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        expect(q('[role="menu"]'), 'the menu opened').not.toBeNull();
        await leave(drawer());
        await tick(LEAVE_MS * 3);
        expect(drawer().dataset.view).toBe('open');
        expect(q('[data-testid="ad-drawer-panel"]')).not.toBeNull();
        expect(q('[role="menu"]'), 'the menu is still open').not.toBeNull();
        const asked = new Promise<{ toolId: string; clipId: string; takeId?: string }>((res) =>
            window.addEventListener(GPU_TOOL_WINDOW_EVENT, (e) => res((e as CustomEvent).detail), { once: true }));
        const row = [...document.querySelectorAll<HTMLElement>('[data-ltx-tool]')].find((r) => r.getAttribute('aria-disabled') !== 'true' && !r.hasAttribute('data-disabled'))!;
        expect(row, 'an enabled row').toBeTruthy();
        await act(async () => { row.click(); });
        await tick(10);
        expect(await asked).toMatchObject({ toolId: row.dataset.ltxTool, clipId: 'clip-1', takeId: 'vault-2' });
    });
    it('the right-click Bin menu and the app\'s ask box hold it too (the one held rule)', () => {
        const d = src('src/components/assistant-director/ADTakesDrawer.tsx');
        expect(d).toMatch(/menuOpen\.current = !!menu;/);
        expect(d).toMatch(/\[data-testid="st-confirm"\]/);
        expect(d).toMatch(/onPointerLeave=\{tuckSoon\}/);
    });
});

describe('2 · a forgiving edge', () => {
    it('~600 ms to tuck, moving back in cancels it, Esc still tucks', async () => {
        expect(LEAVE_MS).toBeGreaterThanOrEqual(500);
        await leave(drawer());
        await tick(LEAVE_MS - 100);
        expect(drawer().dataset.view).toBe('open');
        await enter(drawer());
        await tick(LEAVE_MS * 2);
        expect(drawer().dataset.view, 'back in = stays').toBe('open');
        await leave(drawer());
        await tick(LEAVE_MS + 10);
        expect(drawer().dataset.view).toBe('tab');
        await act(async () => { useADDrawer.setState({ view: 'open' }); });
        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
        expect(drawer().dataset.view).toBe('tab');
    });
    it('the card sits in a 12 px invisible reach that counts as inside', () => {
        expect(src('src/styles/ad-window.css')).toMatch(/\.ad-dt__reach \{[^}]*padding: 12px;/);
        expect(src('src/components/assistant-director/ADTakesDrawer.tsx')).toMatch(/<div className="ad-dt__reach"[^>]*>\s*<aside className=\{`ad-dt__panel/);
    });
});

describe('3 · Put in timeline = Premiere Overwrite at the playhead', () => {
    function clip(id: string, trackIndex: number, startTime: number, duration: number): TimelineClip {
        return { id, assetId: null, type: 'video', startTime, duration, trimStart: 0, trimEnd: 0, speed: 1, trackIndex } as unknown as TimelineClip;
    }
    function setup(clips: TimelineClip[]) {
        const model = { assets: [], bins: {}, activeTimelineId: 'tl-1', timelines: [{ id: 'tl-1', name: 'Timeline', createdAt: 0, clips, subtitles: [], tracks: [
            { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' },
            { id: 'track-a1', name: 'A1', muted: false, locked: false, sourcePatched: true, kind: 'audio' }] }] } as unknown as EditorState['editorModel'];
        const store = createEditorStore(createInitialEditorState(model, { ...DEFAULT_LAYOUT }));
        const out = {} as Record<string, (...a: unknown[]) => void>;
        for (const [key, fn] of Object.entries(editorActions as unknown as Record<string, (...a: unknown[]) => unknown>)) {
            out[key] = (...args) => (key === 'undo' || key === 'redo' || key === 'setCurrentTime' ? store.getState().setStateWithoutHistory : store.getState().setStateWithHistory)((prev: EditorState) => fn(prev, ...args) as EditorState);
        }
        const getState = () => store.getState().state;
        return { getState, actions: out as unknown as EditorActions, tl: () => selectActiveTimeline(getState())! };
    }
    const asset = (): Asset => ({ id: 'mb-new', type: 'video', path: 'blob:x', prompt: 'New', resolution: '', duration: 2, createdAt: 1 } as Asset);

    it('playhead at 4 s → starts at 4 s on V1, overwrites what is under it, nothing else moves, one undo, says where', () => {
        const { getState, actions, tl } = setup([clip('c1', 0, 0, 3), clip('c2', 0, 3, 4), clip('c3', 0, 9, 2)]);
        actions.setCurrentTime(4);
        const before = tl().clips.map((c) => ({ ...c }));
        const line = overwriteAtPlayhead(getState, actions, asset());
        expect(line).toBe('Put on V1 at 00:00:04:00.');
        const v1 = tl().clips.filter((c) => c.trackIndex === 0);
        expect(v1.find((c) => c.assetId === 'mb-new')).toMatchObject({ startTime: 4, duration: 2 });
        // Outside the covered span [4, 6): same ids, same starts.
        expect(v1.find((c) => c.id === 'c1')).toMatchObject({ startTime: 0, duration: 3 });
        expect(v1.find((c) => c.id === 'c3')).toMatchObject({ startTime: 9, duration: 2 });
        // c2 [3, 7) is split around it, exactly like Premiere: [3, 4) keeps its id, [6, 7) is the tail. No ripple.
        expect(v1.find((c) => c.id === 'c2')).toMatchObject({ startTime: 3, duration: 1 });
        expect(v1.find((c) => c.id.startsWith('c2-split'))).toMatchObject({ startTime: 6, duration: 1, trimStart: 3 });
        // ONE undo step puts it all back.
        actions.undo();
        expect(tl().clips).toEqual(before);
    });
    it('a locked V1 / no timeline → a plain loud error, nothing added', () => {
        const { getState, actions, tl } = setup([]);
        actions.toggleTrackLock('track-v1');
        expect(() => overwriteAtPlayhead(getState, actions, asset())).toThrow(/locked/);
        expect(tl().clips).toEqual([]);
    });
    it('every door (Bin, drawer, Make box, canvas card) goes through the ONE sink → overwriteAtPlayhead', () => {
        expect(src('src/components/vpb/ltx/MuybridgeCanvasBridge.tsx')).toMatch(/return overwriteAtPlayhead\(getStateForSink, actions, asset\);/);
        expect(src('src/components/vpb/ltx/MuybridgeCanvasBridge.tsx')).not.toMatch(/insertAssetsToTimeline\(\{ assets: \[asset\], trackIndex: isAudio/);
        expect(src('src/components/vpb/use-bin-item-actions.ts')).toMatch(/return sink\(\{/);
        expect(src('src/components/assistant-director/MakeBox.tsx')).toMatch(/addBinAssetToTimeline\(a\)\.then\(say\(true\)/);
        expect(src('src/components/vpb/BinDrawer.tsx')).toMatch(/addBinAssetToTimeline\(asset\)\.then\(\(line\) => appToast\.success\(line/);
        // muybridge-page 2026-11-26: addNodeToTimeline returns the sink's promise (the AD's addCardToTimeline door); the menu's wrapper toasts its line.
        expect(src('src/components/vpb/MuybridgeNodeGraph.tsx')).toMatch(/return sink\(\{[\s\S]{0,800}addNodeToTimeline\(nodeId\)\.then\(\(line\) => appToast\.success\(line, undefined, 'muybridge'\)/);
    });
});
