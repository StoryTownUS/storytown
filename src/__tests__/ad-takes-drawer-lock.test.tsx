// @vitest-environment jsdom
/**
 * LOCK — the AD chat's media drawer (owner DECIDED 2026-11-14, ~/StoryTown/boards/parked.txt "AD CHAT TAKE CARDS";
 * job ad-takes-drawer 2026-11-15; owner correction 2026-11-15 + job ad-drawer-2). The drawer IS the Bin docked to the
 * AD window's RIGHT edge: a second VIEW of the same data.
 *  (a) a result card stays STAY_MS, then slides RIGHT + fades into the tab (not while hovered, not while making, never a
 *      failure), the tab receives it (count +1, one glow); reduced motion = fade only;
 *  (b) the drawer's items ARE the Bin's assets, by id — no second list / store / copy;
 *  (c) the hover pop is the SAME MakeResultCard: the same Keep / Retake (asks first) / Remove / See on canvas functions;
 *  (d) "this chat only" by default, "View all" = the whole Bin;
 *  (e) the tucked default = a narrow tab on the right edge, AT THE BOTTOM by the typing box, as tall as a result card;
 *      opened = an overlay that never pushes / narrows the chat;
 *  (f) AD-tool takes, GPU clip-tool takes, references and dropped files are in the chat's items, by id;
 *  (g) a docked AD + the open Bin never overlap (the dock offset); a floating AD is never covered;
 *  (h) the moved set survives a reload (saved per chat, by card id);
 *  (i) the drawer's right-click runs the Bin's OWN handlers (use-bin-item-actions, BinContextMenu);
 *  (j) no code names or ids in any row: "Shot E · New Lines · take 2", never a clip id / vault key / tool key (job ad-drawer-3);
 *  (k) a non-media tool's failure is never a drawer item; the tab is red only for an UNSEEN failed take, normal once seen;
 *  (l) the open drawer is opaque (computed style: the AD panel's solid --ad-bg, a left border, a shadow);
 *  OWNER REDESIGN 2026-11-15 (job ad-drawer-4):
 *  (m) the tab is anchored to the BOTTOM of the right edge, by the composer, clear of the scrollbar; the card slide aims at it;
 *  (n) 0 items = only the faint tab, never red;
 *  (o) the open drawer is ONE result card's size (never full height, never a list), ‹ › step through the chat's assets;
 *  (p) it holds ASSETS only (no failure / making rows, no Bell-style list), each with its REAL frame or "not found in the Bin";
 *  plus: no Bin label on screen carries a clip id (/clip-\d/), and the same app line twice in a row is posted once.
 *  OWNER 2026-11-15 after using it (job ad-drawer-5):
 *  (q) EVERY asset card has its actions: Remake/Retake (asks first) · Put in / Remove from timeline · See on canvas —
 *      one it can't do is greyed with the reason on hover, never missing;
 *  (r) clicking the thumbnail opens the Bin's own viewer (BinQuickLook) for THAT id;
 *  (s) no <video controls> in the drawer (no browser ⋮ menu): a still frame / muted poster + a small ▶;
 *  (t) ‹ › are real buttons with a hit size of 24 px or more (gold on hover); ← → step too while open;
 *  (u) the title says the maker once ("Shot S · Seedance 2.0 · take 1"), the full engine line on hover.
 * Plus: the chat line's click and the AD's showTakesDrawer go through ONE door (showDrawer).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const calls: string[] = [];
vi.mock('@/lib/make-box/make-run', async (orig) => ({
    ...(await orig<typeof import('@/lib/make-box/make-run')>()),
    removeFromTimeline: () => { calls.push('removeFromTimeline'); return { ok: true, line: 'Off the timeline.' }; },
    putBackOnTimeline: () => { calls.push('putBackOnTimeline'); return { ok: true, line: 'Back.' }; },
    runVideoTakes: async () => { calls.push('runVideoTakes'); return { landed: 1 }; },
    runPictureTakes: async () => { calls.push('runPictureTakes'); return { landed: 1 }; },
}));
let retakeOk = false;
vi.mock('@/components/assistant-director/retake-ask', () => ({
    askRetake: async () => { calls.push('askRetake'); return retakeOk; },
}));
vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<typeof import('@/components/vpb/ltx/muybridge-handle')>()),
    showShotOnCanvas: () => { calls.push('showShotOnCanvas'); },
}));
// The hover pop rendered inline (Radix hover needs a real pointer); the content is exactly what the pop shows.
vi.mock('@/components/ui/hover-card', async () => {
    const React = await import('react');
    const Pass = ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children);
    return { HoverCard: Pass, HoverCardTrigger: Pass, HoverCardContent: ({ children, ...p }: Record<string, unknown> & { children: React.ReactNode }) => React.createElement('div', { 'data-testid': p['data-testid'] }, children) };
});
vi.mock('@/lib/media-url-cache', async (orig) => ({ ...(await orig<typeof import('@/lib/media-url-cache')>()), resolveMediaUrl: async () => mediaUrl,
    resolveMediaUrls: async (keys: string[]) => new Map(keys.map((k) => [k, `blob:${k}`])), getCachedMimeType: () => undefined }));
let mediaUrl: string | null = null;
vi.mock('@/hooks/use-media-url', () => ({ useMediaUrl: () => mediaUrl, useMediaUrls: () => new Map() }));
// (i) the Bin's OWN handlers, spied (the real ones run underneath).
const binCalls: string[] = [];
vi.mock('@/components/vpb/use-bin-item-actions', async (orig) => {
    const real = await orig<typeof import('@/components/vpb/use-bin-item-actions')>();
    return {
        ...real,
        useBinItemActions: () => {
            const a = real.useBinItemActions();
            return { ...a, download: async (x: never) => { binCalls.push(`download:${(x as { id: string }).id}`); },
                getInfo: (x: never) => { binCalls.push(`getInfo:${(x as { id: string }).id}`); a.getInfo(x); },
                remove: (x: never) => { binCalls.push(`remove:${(x as { id: string }).id}`); a.remove(x); } };
        },
    };
});

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MakeResultCard } from '@/components/assistant-director/MakeBox';
import ADTakesDrawer, { ToDrawer, LEAVE_MS } from '@/components/assistant-director/ADTakesDrawer';
import { useADDrawer, showDrawer, drawerAssets, liveChatMedia, liveChatBinIds, loadDrawerTools, binBesideFloatingAD, placeBinBesideAD, STAY_MS, SLIDE_MS } from '@/stores/ad-drawer-store';
import { FILE_DROP_TOOL } from '@/lib/assistant-director/ad-chat-media';
import { useMakeBox } from '@/stores/make-box-store';
import { useADConversationStore, type ADTurn } from '@/stores/ad-conversation-store';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { registerClipKeyReader } from '@/components/vpb/ltx/muybridge-handle';
import { addedToBinTurns, IMPORT_NOTE_TOOL } from '@/lib/assistant-director/ad-file-door';
import { studioNote } from '@/lib/assistant-director/ad-loop';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { setBinQuickLookOpener } from '@/components/vpb/bin-quicklook-handle';
import { useTimelineSinkStore, type TimelineSinkClip } from '@/components/vpb/ltx/timeline-sink';
import { makerOnce } from '@/lib/assistant-director/ad-chat-media';
import type { MakeResult } from '@/lib/make-box/make-run';
import type { BinAsset, BibleEntity } from '@/lib/schema';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

const take = (id: string, key: string, extra: Partial<MakeResult> = {}): MakeResult => ({
    id, mode: 'video', ok: true, take: 2, run: 1, runs: 1, line: 'Take 2 made.', checked: true, mediaKey: key,
    shotId: 'shot-1', clipId: 'clip-1', again: { mode: 'video', shotId: 'shot-1', pin: 'x|y' }, ...extra,
});
const receipt = (tool: string, data: unknown, ok = true): ADTurn => ({ role: 'user', hidden: true, content: studioNote(tool, { ok, message: ok ? 'Done.' : 'The engine refused.', data }) });
const mkAsset = (id: string, key: string, label: string, extra: Partial<BinAsset> = {}): BinAsset => ({ id, mediaKey: key, type: 'gen', label, createdAt: 1, ...extra } as BinAsset);

let root: Root | null = null;
let host: HTMLDivElement;
const q = (sel: string) => host.querySelector<HTMLElement>(sel);
const qa = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const mount = async (el: React.ReactElement) => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(el); });
};
const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const click = async (el: HTMLElement | null) => { await act(async () => { el!.click(); await Promise.resolve(); }); };
const button = (root: ParentNode, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) ?? null;
const openDrawer = () => useADDrawer.setState({ view: 'open' });

beforeEach(() => {
    calls.length = 0; binCalls.length = 0; retakeOk = false; mediaUrl = null;
    localStorage.clear();
    useProjectStore.getState().newProject('Drawer lock');
    for (const a of [mkAsset('ba-take2', 'vid:take2', 'Shot A T2'), mkAsset('ba-pic1', 'img:pic1', 'Diner still'), mkAsset('ba-other', 'img:other', 'Not this chat')]) useProjectStore.getState().addBinAsset(a);
    useADDrawer.setState({ view: 'tab', all: false, focusId: null, moved: {}, inChat: {}, seen: {} });
    useSegments.setState({ segments: [] });
    useMakeBox.setState({ results: [], marks: {}, running: { video: '', picture: '' } });
    useMakeBox.getState().patchPicture({ refs: [] });
    useADConversationStore.setState({ turns: [] });
    registerClipKeyReader(null);
});
afterEach(async () => {
    vi.useRealTimers();
    if (root) await act(async () => { root!.unmount(); });
    root = null;
    host?.remove();
    document.body.innerHTML = '';
});

describe('(a) a result card stays, then slides RIGHT into the tab, and the tab receives it', () => {
    it('stays STAY_MS (one named constant, ~5 s), slides right while fading, leaves ONE line whose click opens the drawer on that Bin item', async () => {
        expect(STAY_MS).toBeGreaterThanOrEqual(4000);
        expect(SLIDE_MS).toBeGreaterThanOrEqual(600); expect(SLIDE_MS).toBeLessThanOrEqual(800);
        vi.useFakeTimers();
        await mount(<MakeResultCard r={take('r1', 'vid:take2')} />);
        await tick(STAY_MS - 100);
        expect(q('[data-testid="mk-result"]')).not.toBeNull();
        expect(q('.ad-to-drawer-wrap.is-leaving')).toBeNull();
        await tick(200);
        expect(q('.ad-to-drawer-wrap.is-leaving')).not.toBeNull(); // sliding now
        await tick(SLIDE_MS);
        expect(q('[data-testid="mk-result"]')).toBeNull();
        const line = q('[data-testid="ad-to-drawer"]')!;
        expect(line.textContent).toBe('Video · take 2 → drawer');
        expect(line.dataset.binId).toBe('ba-take2'); // by id, never a position
        await click(line);
        expect(useADDrawer.getState()).toMatchObject({ view: 'open', focusId: 'ba-take2' });
        // The slide goes toward the tab's real spot (aimAtTab → --ad-to-x/y) with an ease-out fade; reduced motion = no slide.
        const css = src('src/styles/ad-window.css');
        expect(css).toMatch(/\.ad-to-drawer-wrap\.is-leaving \{ transform: translate\(var\(--ad-to-x, \d+%\), var\(--ad-to-y, 0px\)\)[^;]*; opacity: 0; \}/);
        expect(css).toMatch(/\.ad-to-drawer-wrap \{ transition: transform var\(--ad-slide-ms, 700ms\) ease-out/);
        expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.ad-to-drawer-wrap\.is-leaving \{ transform: none; \}/);
    });
    it('the tab counts it only once it dropped in: count +1 and ONE glow, then still', async () => {
        vi.useFakeTimers();
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        await mount(<><ADTakesDrawer /><MakeResultCard r={take('r1', 'vid:take2')} /></>);
        const tab = () => q('[data-testid="ad-drawer-tab"]')!;
        expect(q('[data-testid="ad-drawer-count"]')!.textContent).toBe('0');
        expect(tab().className).not.toMatch(/is-glow/);
        await tick(STAY_MS + SLIDE_MS + 50);
        expect(q('[data-testid="ad-drawer-count"]')!.textContent).toBe('1');
        expect(tab().className).toMatch(/is-glow/);
        await tick(3000);
        expect(tab().className).not.toMatch(/is-glow/); // one time, then still
        expect(src('src/styles/ad-window.css')).toMatch(/\.ad-dt__tab\.is-glow \{[^}]*animation: ad-dt-drop [^}]*1;/); // never infinite
    });
    it('never moves while hovered; moves once the pointer leaves', async () => {
        vi.useFakeTimers();
        await mount(<MakeResultCard r={take('r1', 'vid:take2')} />);
        const wrap = q('[data-testid="ad-chat-result"]')!;
        await act(async () => { wrap.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })); });
        await tick(STAY_MS * 3);
        expect(q('[data-testid="mk-result"]')).not.toBeNull();
        await act(async () => { wrap.dispatchEvent(new MouseEvent('pointerout', { bubbles: true })); });
        await tick(STAY_MS + SLIDE_MS + 100);
        expect(q('[data-testid="ad-to-drawer"]')).not.toBeNull();
    });
    it('a card still making (a Retake running) stays until its result lands; a failure never leaves the chat', async () => {
        vi.useFakeTimers();
        useMakeBox.getState().mark('r1', { busy: true });
        await mount(<><MakeResultCard r={take('r1', 'vid:take2')} /><MakeResultCard r={take('r2', 'vid:none', { ok: false, line: 'Engine refused.' })} /></>);
        await tick(STAY_MS * 3);
        expect(qa('[data-testid="mk-result"]')).toHaveLength(2);
        await act(async () => { useMakeBox.getState().mark('r1', { busy: false }); });
        await tick(STAY_MS + SLIDE_MS + 100);
        expect(qa('[data-testid="mk-result"]').map((e) => e.dataset.ok)).toEqual(['false']);
    });
});

describe('(b) the drawer\'s items ARE the Bin\'s assets, by id — no second store', () => {
    it('drawerAssets hands back the Bin\'s own objects (same references), this chat\'s by id', () => {
        useADConversationStore.setState({ turns: [{ role: 'assistant', content: '', image: { url: 'blob:x', mediaKey: 'img:pic1', prompt: '' } }] });
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        const bin = useProjectStore.getState().project!.binAssets!;
        const items = drawerAssets(bin, liveChatBinIds(liveChatMedia(), bin), false);
        expect(items.map((a) => a.id)).toEqual(['ba-take2', 'ba-pic1']);
        for (const a of items) expect(bin).toContain(a);
    });
    it('the rendered drawer lists Bin ids; its store holds only view state; only the moved set is saved', async () => {
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        openDrawer();
        await mount(<ADTakesDrawer />);
        expect(qa('[data-testid="ad-drawer-item"]').map((e) => e.dataset.binId)).toEqual(['ba-take2']);
        expect(Object.keys(useADDrawer.getState()).sort()).toEqual(['all', 'focusId', 'inChat', 'markSeen', 'move', 'moved', 'seen', 'setAll', 'setView', 'showing', 'view']);
        expect(Object.keys(useADDrawer.persist.getOptions().partialize!(useADDrawer.getState()) as object)).toEqual(['moved', 'seen']);
        for (const f of ['src/stores/ad-drawer-store.ts', 'src/components/assistant-director/ADTakesDrawer.tsx', 'src/lib/assistant-director/ad-chat-media.ts']) {
            expect(src(f)).not.toMatch(/addBinAsset|putMediaToBin|putMedia\(|createObjectURL/);
        }
        expect(src('src/components/assistant-director/ADTakesDrawer.tsx')).toMatch(/useBinAssets\(\)/);
    });
});

describe('(c) the hover pop is the SAME MakeResultCard — the same functions', () => {
    it('Keep / Remove from timeline / See on canvas / Retake (asks first) in the drawer\'s pop', async () => {
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        openDrawer();
        await mount(<ADTakesDrawer />);
        const pop = q('[data-testid="ad-drawer-item"]')!; // the open drawer's card IS the result card
        expect(pop.querySelector('[data-testid="mk-result"]')).not.toBeNull();
        await click(button(pop, 'Remove from timeline'));
        await click(button(pop, 'See on canvas'));
        await click(button(pop, 'Retake'));
        expect(calls).toEqual(['removeFromTimeline', 'showShotOnCanvas', 'askRetake']); // said no → nothing ran
        retakeOk = true;
        await click(button(pop, 'Retake'));
        await act(async () => { await Promise.resolve(); });
        expect(calls.slice(-2)).toEqual(['askRetake', 'runVideoTakes']);
        expect(useMakeBox.getState().marks.r1).toMatchObject({ off: true });
        await click(q('[data-testid="mk-put-back"]'));
        await click(q('[data-testid="mk-keep"]'));
        expect(useMakeBox.getState().marks.r1).toMatchObject({ kept: true, off: false });
    });
    it('no copies: the drawer renders <MakeResultCard r={r} inDrawer /> and never calls the take functions itself', () => {
        const d = src('src/components/assistant-director/ADTakesDrawer.tsx');
        expect(d).toMatch(/<MakeResultCard r=\{r\} inDrawer \/>/);
        expect(d).not.toMatch(/removeFromTimeline|putBackOnTimeline|askRetake|runVideoTakes|runPictureTakes|showShotOnCanvas/);
    });
});

describe('(d) this chat only; another chat\'s item = the whole Bin for that look', () => {
    it('default = this chat\'s items (‹ › step through them, newest first)', async () => {
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        useADConversationStore.setState({ turns: [{ role: 'assistant', content: 'here', image: { url: 'blob:x', mediaKey: 'img:pic1', prompt: '' } }] });
        openDrawer();
        await mount(<ADTakesDrawer />);
        const id = () => q('[data-testid="ad-drawer-item"]')!.dataset.binId;
        expect(q('[data-testid="ad-drawer-pos"]')!.textContent).toBe('2 of 2');
        const seen = [id()];
        await click(q('[data-testid="ad-drawer-older"]'));
        seen.push(id());
        expect(seen.sort()).toEqual(['ba-pic1', 'ba-take2']);
        expect((q('[data-testid="ad-drawer-older"]') as HTMLButtonElement).disabled).toBe(true);
    });
    it('pointing at an item that is not this chat\'s switches to the whole Bin; tucking goes back; an unknown id throws', () => {
        showDrawer(true, 'ba-other');
        expect(useADDrawer.getState()).toMatchObject({ all: true, focusId: 'ba-other', view: 'open' });
        useADDrawer.getState().setView('tab');
        expect(useADDrawer.getState().all).toBe(false);
        expect(() => showDrawer(true, 'ba-nope')).toThrow(/no Bin item/);
    });
});

describe('(e) the tucked default = the narrow tab at the bottom right; opened = an overlay that never pushes the chat', () => {
    it('a fresh drawer is only the tab ("◂ N"): no panel, no card, no frames', async () => {
        useADDrawer.setState(useADDrawer.getInitialState());
        expect(useADDrawer.getState()).toMatchObject({ view: 'tab', all: false });
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        await mount(<ADTakesDrawer />);
        expect(q('[data-testid="ad-drawer"]')!.dataset.view).toBe('tab');
        expect(q('[data-testid="ad-drawer-tab"]')!.textContent).toBe('◂1');
        expect(q('[data-testid="ad-drawer-panel"]')).toBeNull();
        expect(qa('[data-testid="ad-drawer-item"]')).toHaveLength(0);
        expect(q('img, video')).toBeNull();
    });
    it('click OR hover the tab → it opens; click again / Esc / a click on the chat / the mouse leaving → tucked', async () => {
        vi.useFakeTimers();
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        await mount(<><div className="ad-transcript" data-testid="chat">words</div><ADTakesDrawer /></>);
        const panel = () => q('[data-testid="ad-drawer-panel"]');
        await click(q('[data-testid="ad-drawer-tab"]'));
        expect(panel()).not.toBeNull();
        expect(button(panel()!, 'Full Bin')).not.toBeNull();
        await click(q('[data-testid="ad-drawer-tab"]'));
        expect(panel()).toBeNull();
        await click(q('[data-testid="ad-drawer-tab"]'));
        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
        expect(panel()).toBeNull();
        await click(q('[data-testid="ad-drawer-tab"]'));
        await act(async () => { q('[data-testid="chat"]')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });
        expect(panel()).toBeNull();
        // Hover: in → open; out → tucked after a short beat.
        await act(async () => { q('[data-testid="ad-drawer-tab"]')!.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })); });
        expect(panel()).not.toBeNull();
        await act(async () => { q('[data-testid="ad-drawer-tab"]')!.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: q('[data-testid="chat"]') })); });
        await tick(LEAVE_MS + 50); // drawer-6: the forgiving ~600 ms delay
        expect(panel()).toBeNull();
    });
    it('absolutely placed OVER the chat (the chat keeps its full width); the tab ~16 px wide, as tall as a result card', () => {
        const css = src('src/styles/ad-window.css');
        expect(css).toMatch(/\.ad-mid \{[^}]*position: relative;/);
        expect(css).toMatch(/\.ad-mid > \.ad-transcript \{[^}]*flex: 1;/);
        expect(css).toMatch(/\.ad-dt \{ position: absolute; top: 0; right: 0; bottom: 0; width: 0;/); // takes no width from the chat
        const tab = /\.ad-dt__tab \{([^}]*)\}/.exec(css)![1];
        expect(tab).toMatch(/position: absolute;/);
        const w = Number(/width: (\d+)px/.exec(tab)![1]); expect(w).toBeGreaterThanOrEqual(14); expect(w).toBeLessThanOrEqual(20);
        expect(tab).toMatch(/height: var\(--ad-card-h\);/); // ONE height with the open card area
        expect(css).toMatch(/\.ad-dt__panel \{[^}]*min-height: var\(--ad-card-h\);/);
        expect(css).not.toMatch(/\.ad-media-drawer \{/); // round 1's left panel is gone
    });
});

describe('(f) AD-tool takes, GPU clip-tool takes, references and dropped files are in the chat\'s items, by id', () => {
    it('reads the chat\'s own receipts, @mentions, Make box slots; a read tool\'s list is never "used"; failures are red rows', async () => {
        const add = (a: BinAsset) => useProjectStore.getState().addBinAsset(a);
        add(mkAsset('ba-gen', 'img:gen', 'AD picture'));            // generateImage inside the AD loop (no turn.image)
        add(mkAsset('ba-gpu3', 'vid:gpu3', 'Reimagine T3'));        // runGpuTool take 3 on clip-9
        add(mkAsset('ba-src', 'vid:src', 'Source take'));           // the take the GPU tool worked FROM
        add(mkAsset('ba-shot', 'vid:shot1', 'Shot 1 T1'));          // a makeSegment take that landed later (resumed)
        add(mkAsset('ba-drop', 'img:drop', 'dropped.png', { type: 'import' }));
        add(mkAsset('ba-mara', 'img:mara', 'Mara', { type: 'bible' }));
        add(mkAsset('ba-diner', 'img:diner', 'Diner', { type: 'bible' }));
        add(mkAsset('ba-frame', 'img:frame', 'Start frame'));
        add(mkAsset('ba-listed', 'img:listed', 'Only listed'));
        const ent = (id: string, name: string, key: string) => ({ id, type: 'character', name, description: '', shotIds: [], source: 'user', media: { imageRef: key } }) as unknown as BibleEntity;
        useProjectStore.setState((s) => ({ project: { ...s.project!, bibleEntities: [ent('e-mara', 'Mara', 'img:mara'), ent('e-diner', 'Diner', 'img:diner')] } }));
        useSegments.setState({ segments: [{ id: 'seg-1', clipId: 'clip-1' } as never] });
        registerClipKeyReader((id) => id === 'clip-9' ? { kind: 'video', mediaKey: 'vid:gpu-active', takes: [{ take: 3, key: 'vid:gpu3', active: false }] }
            : id === 'clip-1' ? { kind: 'video', mediaKey: 'vid:shot1' } : null);
        useADConversationStore.setState({ turns: [
            { role: 'user', content: 'Mara walks in, use @Mara' },
            receipt('generateImage', { image: { url: 'blob:z', mediaKey: 'img:gen', binAssetId: 'ba-gen' }, binAssetId: 'ba-gen' }),
            receipt('runGpuTool', { clipId: 'clip-9', take: 3, sourceTake: 1, sourceKey: 'vid:src' }),
            receipt('makeSegment', { segmentId: 'seg-1', started: { jobId: 'shot:seg-1', what: 'Shot 1', engine: 'LTX' } }),
            ...addedToBinTurns({ binAssetId: 'ba-drop', mediaKey: 'img:drop', label: 'dropped.png', role: 'image' } as never),
            receipt('listBin', { binAssetId: 'ba-listed', mediaKey: 'img:listed' }),
            receipt('runGpuTool', { clipId: 'clip-x' }, false),
        ] });
        useSegments.setState({ segments: [{ id: 'seg-1', clipId: 'clip-1' } as never, { id: 'shot-1', clipId: 'clip-1' } as never] });
        useMakeBox.getState().patchPicture({ refs: ['e-diner'] });
        const { useSegmentWired } = await import('@/stores/segment-wired-store');
        useSegmentWired.setState({ byId: { 'shot-1': { wiredStart: 'img:frame' } } });
        useMakeBox.setState({ results: [take('r-fail', '', { ok: false, mediaKey: undefined, line: 'The engine refused the prompt.' })], running: { video: '', picture: 'Making the picture…' } });
        expect(FILE_DROP_TOOL).toBe(IMPORT_NOTE_TOOL);
        await loadDrawerTools();
        const bin = useProjectStore.getState().project!.binAssets!;
        const ids = liveChatBinIds(liveChatMedia(), bin);
        for (const id of ['ba-mara', 'ba-gen', 'ba-gpu3', 'ba-src', 'ba-shot', 'ba-drop', 'ba-diner', 'ba-frame']) expect(ids, id).toContain(id);
        expect(ids).not.toContain('ba-listed');
        expect(ids).not.toContain('ba-other');
        // The failed takes are read (Make box + a media AD tool) — the tab shows them red — but the drawer holds assets only;
        // making = the tab's breathing dot, never a row.
        expect(liveChatMedia().failures.map((f) => f.id)).toEqual(['turn:8', 'r-fail']);
        openDrawer();
        await mount(<ADTakesDrawer />);
        expect(q('[data-testid="ad-drawer-failed"], [data-testid="ad-drawer-making"]')).toBeNull();
        expect(q('[data-testid="ad-drawer-breath"]')).not.toBeNull();
        expect(q('[data-testid="ad-drawer-tab"]')!.className).toMatch(/is-making/);
    });
});

describe('(g) the docked AD + the open Bin never overlap; a floating AD is never covered', () => {
    it('docked: the Bin opens beside the AD, to its left (--ad-dock-w); closed it slides past the AD too', () => {
        const css = src('src/components/vpb/BinDrawer.css');
        const block = /\.bin-drawer \{([^}]*)\}/.exec(css)![1];
        expect(block).toMatch(/right: calc\(var\(--ad-dock-w, 0px\) \+ var\(--ad-float-right, 0px\)\);/);
        expect(block).toMatch(/max-width: var\(--ad-float-max, calc\(100vw - var\(--ad-dock-w, 0px\)\)\);/);
        expect(block).toMatch(/transform: translateX\(calc\(100% \+ var\(--ad-dock-w, 0px\) \+ var\(--ad-float-right, 0px\)\)\);/);
        // The computed layout at the owner's two screens: Bin [vw - dock - w, vw - dock] vs AD [vw - dock, vw].
        for (const [vw, dock, binW] of [[1896, 420, 300], [1366, 420, 300], [1366, 683, 900]]) {
            const w = Math.min(binW, vw - dock), binRight = vw - dock, binLeft = binRight - w;
            expect(binRight).toBeLessThanOrEqual(vw - dock);
            expect(binLeft).toBeGreaterThanOrEqual(0);
        }
    });
    it('floating: the Bin moves / narrows beside the AD window at 1896×943 and 1366×768', () => {
        const overlaps = (vw: number, ad: { left: number; right: number }, binW: number) => {
            const s = binBesideFloatingAD(ad, vw, binW);
            const w = Math.min(binW, s.maxW), r = vw - s.right, l = r - w;
            return l < ad.right && r > ad.left;
        };
        for (const vw of [1896, 1366]) {
            for (const ad of [{ left: vw - 460, right: vw - 20 }, { left: 40, right: 500 }, { left: vw / 2 - 200, right: vw / 2 + 200 }, { left: 10, right: vw - 10 }, { left: vw - 300, right: vw }]) {
                expect(overlaps(vw, ad, 300), `${vw} ${JSON.stringify(ad)}`).toBe(false);
            }
        }
        const ad = document.createElement('div');
        ad.getBoundingClientRect = () => ({ left: 900, right: 1346, top: 60, bottom: 700, width: 446, height: 640, x: 900, y: 60, toJSON: () => ({}) });
        Object.defineProperty(window, 'innerWidth', { value: 1366, configurable: true });
        placeBinBesideAD(ad);
        expect(document.documentElement.style.getPropertyValue('--ad-float-right')).toBe(`${1366 - 900}px`);
        placeBinBesideAD(null);
        expect(document.documentElement.style.getPropertyValue('--ad-float-right')).toBe('');
        expect(src('src/components/assistant-director/AssistantDirectorOverlay.tsx')).toMatch(/placeBinBesideAD\(overlayOpen && !dockedView \?/);
    });
});

describe('(h) the moved set survives a reload', () => {
    it('saved per chat by card id: after a reload the card shows as its line at once — it never slides again', async () => {
        vi.useFakeTimers();
        await mount(<ToDrawer chatId="turn:img:pic1" label="Picture" binId="ba-pic1"><div data-testid="pic">pic</div></ToDrawer>);
        await tick(STAY_MS + SLIDE_MS + 50);
        expect(q('[data-testid="ad-to-drawer"]')).not.toBeNull();
        expect(localStorage.getItem('storytown-ad-drawer-moved')).toMatch(/turn:img:pic1/);
        await act(async () => { root!.unmount(); }); root = null; host.remove();
        // "Reload": the store starts empty, then reads what was saved.
        const saved = localStorage.getItem('storytown-ad-drawer-moved')!;
        useADDrawer.setState({ moved: {} });
        localStorage.setItem('storytown-ad-drawer-moved', saved);
        await act(async () => { await useADDrawer.persist.rehydrate(); });
        await mount(<ToDrawer chatId="turn:img:pic1" label="Picture" binId="ba-pic1"><div data-testid="pic">pic</div></ToDrawer>);
        expect(q('[data-testid="pic"]')).toBeNull();
        expect(q('[data-testid="ad-to-drawer"]')!.textContent).toBe('Picture → drawer');
        // Another chat (project) does not inherit it.
        useADConversationStore.setState({ activeProjectId: 'another-project' });
        await act(async () => { root!.unmount(); }); root = null; host.remove();
        await mount(<ToDrawer chatId="turn:img:pic1" label="Picture" binId="ba-pic1"><div data-testid="pic">pic</div></ToDrawer>);
        expect(q('[data-testid="pic"]')).not.toBeNull();
        useADConversationStore.setState({ activeProjectId: null });
    });
});

describe('(i) the drawer\'s right-click runs the Bin\'s OWN handlers', () => {
    it('BinContextMenu opens on a row; Get Info / Download / Remove from Bin call use-bin-item-actions', async () => {
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        openDrawer();
        await mount(<ADTakesDrawer />);
        const row = () => q('[data-testid="ad-drawer-item"][data-bin-id="ba-take2"]');
        const menu = () => document.body.querySelector<HTMLElement>('.bin-ctx-menu');
        const rightClick = async () => { await act(async () => { row()!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 })); await Promise.resolve(); await Promise.resolve(); }); };
        await rightClick();
        expect(menu()).not.toBeNull();
        await click(button(menu()!, 'Get Info'));
        expect(document.body.textContent).toMatch(/Shot A T2/); // the Bin's own Info panel
        await rightClick();
        await click(button(menu()!, 'Download'));
        await rightClick();
        await click(button(menu()!, 'Remove from Bin'));
        expect(binCalls).toEqual(['getInfo:ba-take2', 'download:ba-take2', 'remove:ba-take2']);
        expect(useProjectStore.getState().project!.binAssets!.some((a) => a.id === 'ba-take2')).toBe(false);
        // ONE set of handlers: BinDrawer runs the same hook, keeps no copy of its own.
        const bd = src('src/components/vpb/BinDrawer.tsx');
        expect(bd).toMatch(/useBinItemActions\(\)/);
        expect(bd).not.toMatch(/saveExport\(/);
        expect(src('src/components/assistant-director/ADTakesDrawer.tsx')).toMatch(/useBinItemActions\(\)/);
        expect(src('src/components/assistant-director/ADTakesDrawer.tsx')).toMatch(/<BinContextMenu /);
    });
});

describe('the AD\'s door = the click\'s door (showDrawer)', () => {
    it('showTakesDrawer opens on an item, reads the drawer back on screen, and tucks it again', async () => {
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        await mount(<ADTakesDrawer />);
        const t = getADTool('showTakesDrawer')!;
        const r = await t.run({ open: true, id: 'ba-take2' }, {} as never);
        expect(r.ok, r.message).toBe(true);
        expect(q('[data-testid="ad-drawer"]')!.dataset.view).toBe('open');
        const back = await t.run({ open: false }, {} as never);
        expect(back.ok, back.message).toBe(true);
        expect(useADDrawer.getState().view).toBe('tab');
        expect((await t.run({ open: true, id: 'ba-nope' }, {} as never)).ok).toBe(false);
        expect(src('src/lib/assistant-director/ad-bin-tools.ts')).toMatch(/showDrawer\(open, id \|\| null\)/);
        expect(src('src/components/assistant-director/ADTakesDrawer.tsx')).toMatch(/showDrawer\(true, binId\)/);
    });
});

/** Code names the owner must never read: a clip id, a camelCase tool key, a vault key word. */
const CODE = /clip-\d|[a-z][A-Z]\w+Gpu|mediaKey|\b[a-z][A-Z]\w+\b|[a-z]:\S|\bba-\w*\d|\bseg-\w/;

/** Step through every asset of the open drawer (newest first) and hand back each shown card. */
const everyCard = async () => {
    const out: HTMLElement[] = [];
    for (;;) {
        out.push(q('[data-testid="ad-drawer-item"]')!.cloneNode(true) as HTMLElement);
        const older = q('[data-testid="ad-drawer-older"]') as HTMLButtonElement | null;
        if (!older || older.disabled) return out;
        await click(older);
    }
};

describe('(j) no code names or ids on any card', () => {
    it('a GPU-tool take, a Make box take, a picture and a sound read as plain names', async () => {
        const add = (a: BinAsset) => useProjectStore.getState().addBinAsset(a);
        add(mkAsset('ba-nl2', 'output-video:nl2', 'New Lines — clip-1794693414568-tr3k0s346'));
        add(mkAsset('ba-snd', 'shot-audio:snd', 'New Lines — clip-1794693414568-tr3k0s346', { type: 'import' }));
        add(mkAsset('ba-4k', 'output-video:4k', 'seg-mw5sered-vfibwe-4k'));
        add(mkAsset('ba-nolabel', 'shot-img:x/y.png', ''));
        useSegments.setState({ segments: [{ id: 'seg-a', clipId: 'clip-1', start: 0, timelineId: 't' } as never, { id: 'shot-1', clipId: 'clip-2', start: 5, timelineId: 't' } as never] });
        registerClipKeyReader((id) => id === 'clip-1' ? { kind: 'video', mediaKey: 'output-video:nl2', takes: [{ take: 1, key: 'output-video:nl1', active: false }, { take: 2, key: 'output-video:nl2', active: true }] } : null);
        const { useSegmentWired } = await import('@/stores/segment-wired-store');
        useSegmentWired.setState({ byId: { 'seg-a': { label: 'E' }, 'shot-1': { label: 'B' } } as never });
        useADConversationStore.setState({ turns: [
            receipt('runGpuTool', { clipId: 'clip-1', take: 2, sourceKey: 'output-video:nl1' }),
            { role: 'assistant', content: '', audio: { url: 'blob:s', mediaKey: 'shot-audio:snd' } } as ADTurn,
            { role: 'assistant', content: '', video: { url: 'blob:k', mediaKey: 'output-video:4k' } } as ADTurn,
            { role: 'assistant', content: '', image: { url: 'blob:n', mediaKey: 'shot-img:x/y.png', prompt: '' } },
        ] });
        useMakeBox.setState({ results: [take('r1', 'vid:take2', { take: 2 }), take('r-p', 'img:pic1', { mode: 'picture', take: 1, shotId: undefined, measured: '1024×1024' })] });
        await loadDrawerTools();
        openDrawer();
        await mount(<ADTakesDrawer />);
        const cards = await everyCard();
        const nameOf = (id: string) => cards.find((r) => r.dataset.binId === id)!.querySelector<HTMLElement>('.ad-dt__name')!;
        expect(nameOf('ba-nl2').textContent).toBe('Shot E · New Lines · take 2');
        expect(nameOf('ba-take2').textContent).toBe('Shot B · Video · take 2');
        expect(nameOf('ba-pic1').textContent).toBe('Picture · take 1');
        expect(nameOf('ba-snd').textContent).toBe('New Lines');
        expect(nameOf('ba-4k').textContent).toBe('Video');
        expect(nameOf('ba-nolabel').textContent).toBe('Picture');
        // Truncated with an ellipsis, the full name on hover.
        for (const r of cards) expect(r.querySelector<HTMLElement>('.ad-dt__name')!.title).toBe(r.querySelector('.ad-dt__name')!.textContent);
        expect(src('src/styles/ad-window.css')).toMatch(/\.ad-dt__name \{[^}]*text-overflow: ellipsis; white-space: nowrap;/);
        // No card's name / facts / titles carry a code name.
        const shown = cards.flatMap((r) => [...r.querySelectorAll<HTMLElement>('.ad-dt__name, .ad-dt__facts')].flatMap((e) => [e.textContent ?? '', e.title])).join('\n');
        expect(shown).not.toMatch(CODE);
    });
    it('the card shows the REAL frame (a video = the video, its length + size read from it); no file = said plainly', async () => {
        mediaUrl = 'blob:v';
        useProjectStore.getState().addBinAsset(mkAsset('ba-vid', 'output-video:v', 'Union Control — clip-1794693414568-tr3k0s346'));
        useADConversationStore.setState({ turns: [{ role: 'assistant', content: '', video: { url: 'blob:v', mediaKey: 'output-video:v' } } as ADTurn] });
        openDrawer();
        await mount(<ADTakesDrawer />);
        const v = q('[data-testid="ad-drawer-item"] video') as HTMLVideoElement;
        expect(v).not.toBeNull();
        expect(v.getAttribute('src')).toBe('blob:v');
        Object.defineProperty(v, 'duration', { value: 5 }); Object.defineProperty(v, 'videoWidth', { value: 1280 }); Object.defineProperty(v, 'videoHeight', { value: 704 });
        await act(async () => { v.dispatchEvent(new Event('loadedmetadata')); });
        expect(q('.ad-dt__facts')!.textContent).toBe('Video · 5.0 s · 1280×704');
        await act(async () => { root!.unmount(); }); root = null; host.remove();
        // The vault has no file: plain words, never an empty grey box — the drawer's own card AND the Make result card.
        mediaUrl = null;
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        await mount(<ADTakesDrawer />);
        expect(qa('[data-testid="ad-drawer-missing"], [data-testid="mk-missing"]').map((e) => e.textContent)).toContain('Video not found in the Bin');
        await click(q('[data-testid="ad-drawer-older"]'));
        expect(qa('[data-testid="ad-drawer-missing"], [data-testid="mk-missing"]').map((e) => e.textContent)).toContain('Video not found in the Bin');
    });
});

describe('(k)+(n) non-media failures never turn the tab red; a failed take does until seen; 0 items = never red', () => {
    it('a failed rentCloudGpu stays in the chat only; a failed take is red until the open drawer was seen; empty = faint, no red', async () => {
        await loadDrawerTools();
        useADConversationStore.setState({ turns: [receipt('rentCloudGpu', { pod: 'x' }, false)] });
        expect(liveChatMedia().failures).toEqual([]);
        useMakeBox.setState({ results: [take('r1', 'vid:take2')] });
        await mount(<ADTakesDrawer />);
        expect(q('[data-testid="ad-drawer-tab"]')!.className).not.toMatch(/is-failed/);
        await act(async () => { root!.unmount(); }); root = null; host.remove();
        // A failed TAKE (a media tool) with nothing in the drawer: the faint "0" tab, NOT red (ad-drawer-4).
        useMakeBox.setState({ results: [] });
        useADConversationStore.setState({ turns: [receipt('rentCloudGpu', {}, false), receipt('runGpuTool', { clipId: 'clip-1794693414568-tr3k0s346' }, false)] });
        await mount(<ADTakesDrawer />);
        const tab = () => q('[data-testid="ad-drawer-tab"]')!;
        expect(q('[data-testid="ad-drawer-count"]')!.textContent).toBe('0');
        expect(tab().className).toMatch(/is-faint/);
        expect(tab().className).not.toMatch(/is-failed/);
        // Something in it + an unseen failed take: red; opened once = seen, normal (saved per chat).
        await act(async () => { useMakeBox.setState({ results: [take('r1', 'vid:take2')] }); });
        expect(tab().className).toMatch(/is-failed/);
        expect(tab().title).not.toMatch(CODE);
        await click(tab());
        expect(q('[data-testid="ad-drawer-failed"]')).toBeNull(); // assets only: the failure is in the chat
        expect(tab().className).not.toMatch(/is-failed/);
        await click(tab());
        expect(tab().className).not.toMatch(/is-failed/);
        expect(localStorage.getItem('storytown-ad-drawer-moved')).toMatch(/"seen":\{[^}]*"turn:1"/);
    });
});

describe('(l) the open drawer has an opaque background', () => {
    it('computed style: the AD panel\'s solid --ad-bg (dark + light), a thin left border, a soft shadow', async () => {
        const st = document.createElement('style');
        st.textContent = src('src/styles/ad-window.css');
        document.head.appendChild(st);
        try {
            for (const theme of ['dark', 'light']) {
                document.documentElement.dataset.theme = theme;
                openDrawer();
                host = document.createElement('div');
                host.className = 'ad-panel';
                document.body.appendChild(host);
                root = createRoot(host);
                await act(async () => { root!.render(<ADTakesDrawer />); });
                const cs = getComputedStyle(q('[data-testid="ad-drawer-panel"]')!);
                expect(cs.backgroundColor, theme).toMatch(/^rgb\(\d+, \d+, \d+\)$/); // rgb = alpha 1; never rgba / transparent
                expect(cs.backgroundColor).toBe(getComputedStyle(host).getPropertyValue('--ad-bg').trim().replace(/^#(..)(..)(..)$/, (_m, r, g, b) => `rgb(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)})`));
                expect(cs.borderLeftWidth).toBe('1px');
                expect(cs.boxShadow).not.toBe('');
                await act(async () => { root!.unmount(); }); root = null; host.remove();
            }
        } finally { st.remove(); delete document.documentElement.dataset.theme; }
    });
});

describe('(m) the tab sits at the BOTTOM of the right edge, by the typing box; the slide aims at it', () => {
    it('bottom-anchored, clear of the 6 px scrollbar, never over the composer (it lives in .ad-mid, above it)', () => {
        const css = src('src/styles/ad-window.css');
        const tab = /\.ad-dt__tab \{([^}]*)\}/.exec(css)![1];
        expect(tab).toMatch(/bottom: \d+px;/);
        expect(tab).not.toMatch(/\btop:/);
        const bar = Number(/\.ad-transcript::-webkit-scrollbar \{ width: (\d+)px; \}/.exec(css)![1]);
        expect(Number(/right: (\d+)px;/.exec(tab)![1])).toBeGreaterThan(bar);
        // drawer-6: the card sits in its 12 px reach; the reach is what is bottom-anchored.
        const panel = /\.ad-dt__reach \{([^}]*)\}/.exec(css)![1];
        expect(panel).toMatch(/bottom: -?\d+px;/);
        expect(panel).not.toMatch(/\btop:/);
        // Mounted inside the chat's middle (directly above the composer), never in the composer row (send / mic).
        const ov = src('src/components/assistant-director/AssistantDirectorOverlay.tsx');
        expect(ov.indexOf('<ADTakesDrawer />')).toBeGreaterThan(ov.indexOf('className="ad-mid"'));
        expect(ov.indexOf('<ADTakesDrawer />')).toBeLessThan(ov.indexOf('className="ad-composer"'));
        // At the owner's two screens the tab (card height) fits the chat's middle, above the composer.
        const cardH = Number(/--ad-card-h: (\d+)px/.exec(css)![1]);
        for (const h of [943, 768]) expect(cardH + 12).toBeLessThan(h * 0.5);
    });
    it('the card slides toward the tab\'s real spot: aimAtTab measures card → tab (screen px)', async () => {
        const { aimAtTab } = await import('@/components/assistant-director/ADTakesDrawer');
        const rect = (left: number, top: number, w: number, h: number) => () => ({ left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top, toJSON: () => ({}) });
        const tabEl = document.createElement('button'); tabEl.dataset.testid = 'ad-drawer-tab';
        tabEl.getBoundingClientRect = rect(1880, 700, 16, 132);
        document.body.appendChild(tabEl);
        const card = document.createElement('div'); card.getBoundingClientRect = rect(1500, 300, 360, 132);
        expect(aimAtTab(card)).toEqual({ x: 1888 - 1680, y: 766 - 366 }); // down + right: the bottom tab
        tabEl.remove();
        expect(aimAtTab(card)).toBeNull();
        expect(src('src/components/assistant-director/ADTakesDrawer.tsx')).toMatch(/setAim\(aimAtTab\(wrapRef\.current\)\)/);
    });
});

describe('(o)+(p) open = ONE card-sized area holding assets only', () => {
    it('never full height, never a list: no rows, no Bell look, one card + ‹ › + Full Bin', async () => {
        const css = src('src/styles/ad-window.css');
        const panel = /\.ad-dt__panel \{([^}]*)\}/.exec(css)![1];
        // drawer-6: the height cap sits on the reach around the card (content-box: the card itself stays ≤ 100% - 12 px).
        expect(/\.ad-dt__reach \{([^}]*)\}/.exec(css)![1]).toMatch(/box-sizing: content-box; max-height: calc\(100% - \d+px\);/);
        expect(panel).toMatch(/width: min\(\d+px/);
        expect(css).not.toMatch(/\.ad-dt__row|\.ad-dt__list|\.ad-dt__top/);
        const d = src('src/components/assistant-director/ADTakesDrawer.tsx');
        expect(d).not.toMatch(/ad-drawer-failed|ad-drawer-making|HoverCard|BinAssetCard|<Switch/);
        useMakeBox.setState({ results: [take('r1', 'vid:take2'), take('r2', 'vid:none', { ok: false, line: 'Engine refused.' })], running: { video: 'Making…', picture: '' } });
        openDrawer();
        await mount(<ADTakesDrawer />);
        const p = q('[data-testid="ad-drawer-panel"]')!;
        expect(p.querySelectorAll('[data-testid="ad-drawer-item"]')).toHaveLength(1);
        expect(p.querySelectorAll('[data-testid="mk-result"][data-ok="false"]')).toHaveLength(0);
        expect(button(p, 'Full Bin')).not.toBeNull();
    });
});

describe('no Bin label on screen carries a clip id', () => {
    it('new GPU takes save a plain label; old saved labels show without their ids (Bin card, its title, Quick Look)', async () => {
        const runner = src('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).not.toMatch(/saveMakerResult\([^)]*\$\{clip\.id\}/);
        expect(runner).toMatch(/saveMakerResult\(previewRaw, 'video', `\$\{name\} \(your GPU\)`, binLabel\('Video'/);
        expect(src('src/components/vpb/BinQuickLook.tsx')).toMatch(/\{withoutIds\(activeTake\.label\)\}/);
        const { default: BinAssetCard, binCardName } = await import('@/components/vpb/BinAssetCard');
        const old = mkAsset('ba-old', 'output-video:old', 'New Lines — clip-1794693414568-tr3k0s346');
        expect(binCardName(old)).toBe('New Lines');
        await mount(<BinAssetCard asset={old} />);
        const onScreen = [host.textContent ?? '', ...qa('[title]').map((e) => e.title)].join('\n');
        expect(onScreen).not.toMatch(/clip-\d/);
        expect(old.label).toMatch(/clip-\d/); // stored data untouched
    });
});

describe('the same app line twice in a row is posted once', () => {
    it('same words + same kind → one line (hidden studio notes between do not count); an Undo offer is never folded', () => {
        useADConversationStore.setState({ turns: [], activeProjectId: null });
        const line = 'Shots 1D, 2A, 2B can\'t find their words in the script.';
        const add = (t: ADTurn) => useADConversationStore.getState().addTurn(t);
        add({ role: 'assistant', content: '', step: line, appLine: true });
        add({ role: 'user', hidden: true, content: 'note' });
        add({ role: 'assistant', content: '', step: line, appLine: true });
        add({ role: 'assistant', content: '', step: line, appLine: true });
        expect(useADConversationStore.getState().turns.filter((t) => t.step === line)).toHaveLength(1);
        add({ role: 'assistant', content: '', step: 'Something else.', appLine: true });
        add({ role: 'assistant', content: '', step: line, appLine: true });
        expect(useADConversationStore.getState().turns.filter((t) => t.step === line)).toHaveLength(2); // not in a row = said again
        add({ role: 'assistant', content: '', step: 'Moved it.', appLine: true, undoOffer: true });
        add({ role: 'assistant', content: '', step: 'Moved it.', appLine: true, undoOffer: true });
        expect(useADConversationStore.getState().turns.filter((t) => t.step === 'Moved it.')).toHaveLength(2);
    });
});

/* ═══ job ad-drawer-5 (owner 2026-11-15, after using it) ═══ */
/** A Make take, a Make picture, a GPU take on a shot, a sound, a plain picture — every kind the drawer holds. */
const everyKind = async () => {
    const add = (a: BinAsset) => useProjectStore.getState().addBinAsset(a);
    add(mkAsset('ba-nl2', 'output-video:nl2', 'New Lines — clip-1794693414568-tr3k0s346'));
    add(mkAsset('ba-snd', 'shot-audio:snd', 'New Lines', { type: 'import' }));
    add(mkAsset('ba-nolabel', 'shot-img:x/y.png', ''));
    useSegments.setState({ segments: [{ id: 'seg-a', clipId: 'clip-1', start: 0, timelineId: 't', modelPick: 'x|y' } as never, { id: 'shot-1', clipId: 'clip-2', start: 5, timelineId: 't' } as never] });
    registerClipKeyReader((id) => id === 'clip-1' ? { kind: 'video', mediaKey: 'output-video:nl2', takes: [{ take: 1, key: 'output-video:nl1', active: false }, { take: 2, key: 'output-video:nl2', active: true }] } : null);
    useADConversationStore.setState({ turns: [
        receipt('runGpuTool', { clipId: 'clip-1', take: 2, sourceKey: 'output-video:nl1' }),
        { role: 'assistant', content: '', audio: { url: 'blob:s', mediaKey: 'shot-audio:snd' } } as ADTurn,
        { role: 'assistant', content: '', image: { url: 'blob:n', mediaKey: 'shot-img:x/y.png', prompt: '' } },
    ] });
    useMakeBox.setState({ results: [take('r1', 'vid:take2', { take: 2 }), take('r-p', 'img:pic1', { mode: 'picture', take: 1, shotId: undefined, measured: '1024×1024' })] });
    await loadDrawerTools();
    mediaUrl = 'blob:frame';
    openDrawer();
    await mount(<ADTakesDrawer />);
};
/** Runs `fn` on each LIVE card, newest first (‹ steps). */
const eachCard = async (fn: (card: HTMLElement) => Promise<void> | void) => {
    const seen: string[] = [];
    for (;;) {
        const card = q('[data-testid="ad-drawer-item"]')!;
        seen.push(card.dataset.binId!);
        await fn(card);
        const older = q('[data-testid="ad-drawer-older"]') as HTMLButtonElement | null;
        if (!older || older.disabled) return seen;
        await click(older);
    }
};
const btnLike = (card: ParentNode, re: RegExp) => [...card.querySelectorAll<HTMLButtonElement>('[data-testid="ad-drawer-actions"] button')].find((b) => re.test(b.textContent ?? '')) ?? null;

describe('(q) every asset card has its actions', () => {
    it('Remake/Retake · timeline · See on canvas on EVERY card; greyed ones say why; the plain ones run the shared doors', async () => {
        const sunk: TimelineSinkClip[] = [];
        useTimelineSinkStore.setState({ addToTimeline: async (c) => { sunk.push(c); return 'Put on A1 at 00:00:00:00.'; } });
        await everyKind();
        const ids = await eachCard((card) => {
            const row = card.querySelector('[data-testid="ad-drawer-actions"]');
            expect(row, card.dataset.binId).not.toBeNull();
            for (const re of [/^(Remake|Retake|Making…)$/, /timeline/, /canvas/]) expect(btnLike(card, re), `${card.dataset.binId} ${re}`).not.toBeNull();
            for (const b of row!.querySelectorAll<HTMLButtonElement>('button:disabled')) expect(b.title, `${card.dataset.binId} ${b.textContent}`).not.toBe('');
        });
        expect(ids.sort()).toEqual(['ba-nl2', 'ba-nolabel', 'ba-pic1', 'ba-snd', 'ba-take2']);
        // A plain picture can't go on the timeline — greyed, said why.
        await act(async () => { root!.unmount(); }); root = null; host.remove();
        await mount(<ADTakesDrawer />);
        const goTo = async (id: string) => { while (q('[data-testid="ad-drawer-item"]')!.dataset.binId !== id) await click(q('[data-testid="ad-drawer-older"]')); return q('[data-testid="ad-drawer-item"]')!; };
        const pic = await goTo('ba-nolabel');
        expect(btnLike(pic, /timeline/)!.disabled).toBe(true);
        expect(btnLike(pic, /timeline/)!.title).toMatch(/picture can't go on the timeline/);
        // The sound → the Bin's OWN add-to-timeline door (its vault key, A1).
        const snd = await goTo('ba-snd');
        await click(btnLike(snd, /^Put in timeline$/));
        await act(async () => { await Promise.resolve(); });
        expect(sunk.map((c) => [c.mediaKey, c.kind])).toEqual([['shot-audio:snd', 'audio']]);
        // The GPU take on Shot E: Remake asks first (said no → nothing ran), Remove = the take door, See on canvas = its shot.
        const gpu = await goTo('ba-nl2');
        calls.length = 0;
        await click(btnLike(gpu, /^Remake$/));
        await act(async () => { await Promise.resolve(); });
        await click(btnLike(gpu, /^Remove from timeline$/));
        await click(btnLike(gpu, /^See on canvas$/));
        expect(calls).toEqual(['askRetake', 'removeFromTimeline', 'showShotOnCanvas']);
        useTimelineSinkStore.setState({ addToTimeline: null });
    });
});

describe('(r) clicking the thumbnail opens BinQuickLook for that id', () => {
    it('every card\'s picture opens the Bin\'s viewer on ITS Bin id (Make takes too)', async () => {
        const opened: string[] = [];
        setBinQuickLookOpener((id) => { opened.push(id); return true; });
        try {
            await everyKind();
            const ids = await eachCard(async (card) => { await click(card.querySelector<HTMLElement>('[data-testid="ad-drawer-open"]')); });
            expect(opened).toEqual(ids);
        } finally { setBinQuickLookOpener(null); }
    });
});

describe('(s) no <video controls> in the drawer', () => {
    it('no card has the browser\'s own player (no ⋮ menu): a muted still + a small ▶', async () => {
        await everyKind();
        let videos = 0;
        await eachCard((card) => {
            expect(card.querySelectorAll('video[controls], audio[controls]'), card.dataset.binId).toHaveLength(0);
            for (const v of card.querySelectorAll('video')) { videos++; expect((v as HTMLVideoElement).muted).toBe(true); expect(v.closest('[data-testid="ad-drawer-open"]')!.querySelector('.ad-dt__play')).not.toBeNull(); }
        });
        expect(videos).toBeGreaterThanOrEqual(2);
        expect(src('src/components/assistant-director/ADTakesDrawer.tsx')).not.toMatch(/<(video|audio)[^>]*\bcontrols\b/);
    });
});

describe('(t) arrow buttons have a hit size of 24 px or more', () => {
    it('computed size ≥ 24 px, gold on hover, clear at rest; ← → step while open', async () => {
        const st = document.createElement('style');
        st.textContent = src('src/styles/ad-window.css');
        document.head.appendChild(st);
        try {
            await everyKind();
            for (const id of ['ad-drawer-older', 'ad-drawer-newer']) {
                const cs = getComputedStyle(q(`[data-testid="${id}"]`)!);
                expect(parseFloat(cs.width), id).toBeGreaterThanOrEqual(24);
                expect(parseFloat(cs.height), id).toBeGreaterThanOrEqual(24);
            }
            const css = src('src/styles/ad-window.css');
            expect(css).toMatch(/\.ad-dt__step:not\(:disabled\):hover \{[^}]*color: var\(--st-gold\)/);
            expect(/\.ad-dt__foot \.ad-dt__step \{([^}]*)\}/.exec(css)![1]).toMatch(/color: var\(--ad-txt\)/);
            const pos = () => q('[data-testid="ad-drawer-pos"]')!.textContent;
            expect(pos()).toBe('5 of 5');
            await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })); });
            expect(pos()).toBe('4 of 5');
            await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); });
            expect(pos()).toBe('5 of 5');
        } finally { st.remove(); }
    });
});

describe('(u) no duplicated maker in the title', () => {
    it('"Shot S · Seedance 2.0 · take 1" on the card, the full engine line on hover', async () => {
        expect(makerOnce('Seedance 2.0 (via OpenRouter) · OpenRouter')).toBe('Seedance 2.0');
        expect(makerOnce('New Lines')).toBe('New Lines');
        useProjectStore.getState().addBinAsset(mkAsset('ba-sd', 'output-video:sd', 'Seedance 2.0 (via OpenRouter) · OpenRouter — clip-1794693414568-tr3k0s346'));
        useSegments.setState({ segments: [{ id: 'seg-s', clipId: 'clip-s', start: 0, timelineId: 't' } as never] });
        registerClipKeyReader((id) => id === 'clip-s' ? { kind: 'video', mediaKey: 'output-video:sd', takes: [{ take: 1, key: 'output-video:sd', active: true }] } : null);
        const { useSegmentWired } = await import('@/stores/segment-wired-store');
        useSegmentWired.setState({ byId: { 'seg-s': { label: 'S' } } as never });
        useADConversationStore.setState({ turns: [{ role: 'assistant', content: '', video: { url: 'blob:sd', mediaKey: 'output-video:sd' } } as ADTurn] });
        openDrawer();
        await mount(<ADTakesDrawer />);
        const name = q('.ad-dt__name')!;
        expect(name.textContent).toBe('Shot S · Seedance 2.0 · take 1');
        expect(name.title).toBe('Shot S · Seedance 2.0 (via OpenRouter) · OpenRouter · take 1');
    });
});
