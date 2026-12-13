// @vitest-environment jsdom
/** LOCK — CLIP MENU SHORT (owner GO 2026-12-11, mockups research/clip-menu-mockup v1–v4).
 *  The Muybridge timeline clip right-click menu, in this order (v4): Take (header "TAKE · name", row ‹ n / N › · size — see take-row-steady-lock) at the
 *  very top → Edit row (Copy · Paste · Copy+ · Split · Replace) → Speed row (+ Reverse) → Clip row (Mute · Disable ·
 *  Unlink · Flip H · Flip V, lit when ON) + "Label" dots → AI folders (Make it again … Sound, Use this frame · <time of
 *  the frame: playhead on the clip, else the right-click point>) → File folder → Delete · Ripple Delete side by side.
 *  Every button calls the SAME function the old row did (no copies). Cut stays on its key (not in the mockup). */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { readFileSync } from 'node:fs';

const ripple = vi.fn();
const del = vi.fn();
vi.mock('@ltx-editor/views/editor/editor-store', () => ({ useEditorGetState: () => () => ({}), useEditorActions: () => ({}) }));
vi.mock('@ltx-editor/views/editor/timeline-delete', () => ({ rippleDeleteTimelineItems: (...a: unknown[]) => ripple(...a), deleteTimelineItems: (...a: unknown[]) => del(...a) }));
vi.mock('@ltx-editor/contexts/KeyboardShortcutsContext', () => ({ useKeyboardShortcuts: () => ({ activeLayout: null }) }));
vi.mock('@ltx-editor/views/editor/video-editor-utils', async (orig) => ({ ...(await orig() as object), getShortcutLabel: (_l: unknown, id: string) => ({ 'edit.copy': 'Ctrl+C', 'edit.paste': 'Ctrl+V', 'edit.duplicate': 'Ctrl+Shift+/', 'edit.addEdit': 'Ctrl+K', 'edit.rippleDelete': 'Shift+Del' } as Record<string, string>)[id] ?? '' }));

import { ClipContextMenu } from '@ltx-editor/views/editor/ClipContextMenu';
import { EditorMenusContext } from '@/components/vpb/ltx/editor-menus-context';

const src = (p: string) => readFileSync(p, 'utf8');
const takes = [
    { url: 'a', width: 1472, height: 624, settings: { Model: 'Kling 4.0 Flash', 'Words sent to the model': 'a man walks' } },
    { url: 'b', width: 1472, height: 624, settings: { Model: 'LTX 2.3 Quality', 'Made with': 'Day to Night' } },
];
const asset = { id: 'as1', type: 'video', prompt: 'p', path: '/x.mp4', duration: 5, takes, activeTakeIndex: 0 };

function setup(clip: Record<string, unknown>, hasClipboard = false, opts: { playhead?: number; atTime?: number } = {}) {
    const h = {
        handleCopy: vi.fn(), handleCut: vi.fn(), handlePaste: vi.fn(), duplicateClip: vi.fn(), splitClipAtPlayhead: vi.fn(),
        updateClip: vi.fn(), setClips: vi.fn(), handleClipTakeChange: vi.fn(), handleDeleteTake: vi.fn(), close: vi.fn(),
        replaceFromDisk: vi.fn(),
    };
    const c = { id: 'c1', type: 'video', assetId: 'as1', startTime: 0, duration: 5, trimStart: 0, speed: 1, trackIndex: 0, ...clip };
    const menus = { availability: null, busyClipId: null, currentTime: () => opts.playhead ?? 1.58, refreshAvailability: () => {}, replaceFromDisk: h.replaceFromDisk } as never;
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    act(() => {
        root.render(
            <EditorMenusContext.Provider value={menus}>
                <ClipContextMenu
                    clipContextMenu={{ kind: 'clip', clipId: 'c1', x: 10, y: 10, atTime: opts.atTime }} contextClip={c as never}
                    clipContextMenuRef={React.createRef()} clips={[c as never]} tracks={[]} selectedClipIds={new Set(['c1'])}
                    setSelectedClipIds={() => {}} currentTime={1.58} hasClipboard={hasClipboard} isRegenerating={false}
                    currentProjectId="p1" updateAsset={() => {}} handleCopy={h.handleCopy} handleCut={h.handleCut} handlePaste={h.handlePaste}
                    setClipContextMenu={h.close} addTextClip={() => {}} setClips={h.setClips} handleRegenerate={() => {}}
                    handleCancelRegeneration={() => {}} handleClipTakeChange={h.handleClipTakeChange} handleDeleteTake={h.handleDeleteTake}
                    duplicateClip={h.duplicateClip} splitClipAtPlayhead={h.splitClipAtPlayhead} removeClip={() => {}} updateClip={h.updateClip}
                    getLiveAsset={() => asset as never} getMaxClipDuration={() => 99} onRevealAsset={() => {}} onCreateVideoFromImage={() => {}}
                    onRetakeClip={() => {}} onICLoraClip={() => {}} canUseIcLora={false} onCaptureFrameForVideo={() => {}} onCreateVideoFromAudio={() => {}} />
            </EditorMenusContext.Provider>,
        );
    });
    const tool = (id: string) => el.querySelector(`[data-tool="${id}"]`) as HTMLButtonElement;
    return { el, h, tool, done: () => act(() => root.unmount()) };
}

beforeEach(() => { ripple.mockReset(); del.mockReset(); });

describe('clip-menu-short-lock', () => {
    it('order: Take (top) → Edit → Speed → Clip + Label dots → AI folders → File → Delete · Ripple Delete (last)', () => {
        const { el, done } = setup({});
        expect(el.querySelector('.uppercase')!.textContent).toBe('Take');   // the first header, on its own
        expect(el.textContent).not.toMatch(/Take & label/);
        const order = ['[data-take-label]', '[data-row="edit"]', '[data-row="speed"]', '[data-row="clip"]', '[data-testid="clip-label-dots"]']
            .map(q => el.querySelector(q)!);
        expect(order[4].textContent).toBe('Label');   // the dots carry their small word
        expect(order[3].nextElementSibling).toBe(order[4]);   // dots = one line right under the Clip buttons
        order.forEach((n, i) => { expect(n, `#${i}`).toBeTruthy(); if (i) expect(order[i - 1].compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); });
        const folders = [...el.querySelectorAll('button.st-menu__folder')].map(b => b.firstChild!.textContent);
        expect(folders).toEqual(['Make it again', 'Change it', 'Finishing tools', 'Repair', 'Sound', 'Use this frame · 1.58 s', 'File']);
        expect(order[4].compareDocumentPosition(el.querySelector('button.st-menu__folder')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        const buttons = [...el.querySelectorAll('button')];
        expect(buttons.slice(-2).map(b => b.textContent)).toEqual(['Delete', 'Ripple Delete']);
        expect(buttons.at(-1)!.parentElement).toBe(buttons.at(-2)!.parentElement);   // side by side, one row
        expect(buttons.at(-1)!.className).toMatch(/text-red-400/);
        expect(buttons.at(-1)!.getAttribute('title')).toMatch(/Shift\+Del/);
        expect(buttons.filter(b => /^Cut\b/.test(b.textContent ?? '')).length).toBe(0);
        // the Edit row: 5 buttons, tooltip = name + shortcut; Paste greys with nothing copied
        expect([...el.querySelectorAll('[data-row="edit"] button')].map(b => b.textContent)).toEqual(['Copy', 'Paste', 'Copy+', 'Split', 'Replace']);
        expect(el.querySelector('[data-tool="duplicate"]')!.getAttribute('title')).toBe('Duplicate  Ctrl+Shift+/');
        expect(el.querySelector('[data-tool="copy"]')!.getAttribute('title')).toBe('Copy  Ctrl+C');
        expect(el.querySelector('[data-tool="split"]')!.getAttribute('title')).toBe('Split at Playhead  Ctrl+K');
        expect((el.querySelector('[data-tool="paste"]') as HTMLButtonElement).disabled).toBe(true);
        expect([...el.querySelectorAll('[data-row="clip"] button')].map(b => b.textContent)).toEqual(['Mute', 'Disable', 'Unlink', 'Flip H', 'Flip V']);
        done();
    });

    it('every button calls the same handler as before', () => {
        const { el, h, tool, done } = setup({}, true);
        const click = (b: Element) => act(() => { (b as HTMLButtonElement).click(); });
        click(tool('copy')); expect(h.handleCopy).toHaveBeenCalledOnce();
        click(tool('paste')); expect(h.handlePaste).toHaveBeenCalledOnce();
        click(tool('duplicate')); expect(h.duplicateClip).toHaveBeenCalledWith('c1');
        click(tool('split')); expect(h.splitClipAtPlayhead).toHaveBeenCalledWith('c1');
        click(tool('replace')); expect(h.replaceFromDisk).toHaveBeenCalledWith('c1');
        click(tool('reverse')); expect(h.updateClip).toHaveBeenLastCalledWith('c1', { reversed: true });
        click(tool('mute')); expect(h.updateClip).toHaveBeenLastCalledWith('c1', { muted: true });
        click(tool('disable')); expect(h.updateClip).toHaveBeenLastCalledWith('c1', { enabled: false });
        click(tool('flipH')); expect(h.updateClip).toHaveBeenLastCalledWith('c1', { flipH: true });
        click(tool('flipV')); expect(h.updateClip).toHaveBeenLastCalledWith('c1', { flipV: true });
        click([...el.querySelectorAll('[data-row="speed"] button')].find(b => b.textContent === '2x')!);
        expect(h.updateClip.mock.calls.at(-1)![1]).toMatchObject({ speed: 2 });
        click(el.querySelector('[aria-label="Next take"]')!); expect(h.handleClipTakeChange).toHaveBeenLastCalledWith('c1', 'next');
        click([...el.querySelectorAll('button')].at(-1)!); expect(ripple).toHaveBeenCalledWith(expect.anything(), expect.anything(), ['c1']);
        click(tool('delete')); expect(del).toHaveBeenCalledWith(expect.anything(), expect.anything(), { clipIds: ['c1'], shotIds: [] });
        // [ and ] step takes while the menu is open
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '[' })); });
        expect(h.handleClipTakeChange).toHaveBeenLastCalledWith('c1', 'prev');
        done();
        h.handleClipTakeChange.mockReset();
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: ']' })); });
        expect(h.handleClipTakeChange).not.toHaveBeenCalled();   // menu closed → keys are free again
        // source: same handlers as the old rows (one action, two doors)
        const m = src('src/vendor/ltx-editor/frontend/views/editor/ClipContextMenu.tsx');
        expect(m).toMatch(/clipAtSpeed\(contextClip, speed/);
        expect(m).toMatch(/linkAudioPartners\(prev, contextClip\.id, linkCandidates\)/);
        expect(m).toMatch(/st:relink-offline/);
    });

    it('toggles show the clip\'s real state; the take row says size + model, Original on the first take', () => {
        const off = setup({});
        for (const id of ['mute', 'disable', 'flipH', 'flipV', 'reverse']) expect(off.tool(id).getAttribute('aria-pressed'), id).toBe('false');
        expect(off.el.querySelector('[data-take-n]')!.textContent).toBe('1 / 2');
        expect(off.el.querySelector('[data-take-size]')!.textContent).toBe('1472 × 624');
        expect(off.el.querySelector('[data-take-header]')!.textContent).toBe('Take · Original');
        expect(off.el.querySelector('[data-take-label]')!.getAttribute('title')).toMatch(/Take 1 · 1472 × 624[\s\S]*a man walks/);
        expect((off.el.querySelector('[aria-label="Previous take"]') as HTMLButtonElement).disabled).toBe(true);
        expect((off.el.querySelector('[aria-label="Next take"]') as HTMLButtonElement).disabled).toBe(false);
        off.done();
        const on = setup({ muted: true, enabled: false, flipH: true, flipV: true, reversed: true, takeIndex: 1 });
        for (const id of ['mute', 'disable', 'flipH', 'flipV', 'reverse']) expect(on.tool(id).getAttribute('aria-pressed'), id).toBe('true');
        expect(on.el.querySelector('[data-take-size]')!.textContent).toBe('1472 × 624');
        expect(on.el.querySelector('[data-take-header]')!.textContent).toBe('Take · LTX 2.3 Quality');
        expect((on.el.querySelector('[aria-label="Next take"]') as HTMLButtonElement).disabled).toBe(true);
        on.done();
    });

    it('a folder opens to the side on hover (flips left at the window edge) and starts closed', () => {
        const { el, done } = setup({});
        const file = [...el.querySelectorAll('button.st-menu__folder')].find(b => b.textContent?.startsWith('File'))!;
        expect(file.getAttribute('aria-expanded')).toBe('false');
        act(() => { file.parentElement!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
        expect(file.getAttribute('aria-expanded')).toBe('true');
        expect(el.querySelector('[data-menu-folder]')!.textContent).toMatch(/Relink…[\s\S]*Reveal in Assets[\s\S]*Show in folder/);
        expect(src('src/components/vpb/ltx/menu-rows.tsx')).toMatch(/menu\.right \+ width \+ 8 > window\.innerWidth \? Math\.max\(8, menu\.left - width\)/);
        done();
    });

    it('"Use this frame" shows the frame time: playhead on the clip, else the right-click point (never a stuck 0.00 s)', () => {
        const title = (o: { playhead?: number; atTime?: number }, clip: Record<string, unknown> = { startTime: 10, trimStart: 0.5 }) => {
            const { el, done } = setup(clip, false, o);
            const t = [...el.querySelectorAll('button.st-menu__folder')].map(b => b.firstChild!.textContent).find(x => x?.startsWith('Use this frame'));
            done(); return t;
        };
        expect(title({ playhead: 11.25, atTime: 13 })).toBe('Use this frame · 1.75 s');   // playhead on the clip wins
        expect(title({ playhead: 2, atTime: 13 })).toBe('Use this frame · 3.50 s');      // playhead elsewhere → right-click point
        expect(title({ playhead: 2, atTime: 13 }, { startTime: 10, trimStart: 0, speed: 2 })).toBe('Use this frame · 6.00 s');
        expect(src('src/vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx')).toMatch(/kind: 'clip', clipId: clip\.id, x: e\.clientX, y: e\.clientY, atTime \}/);
    });
});
