/* REFERENCE PICTURES lock (owner 2026-11-13): "if the reference has no image the system must say the image has not been
   generated … we don't do anything with sending a reference that has no image." LOCKS.md row of the same date.
   Follow-up (owner 2026-11-13): "make it easier … click to create, and it takes you to the image tool that lives inside
   the character, like in the Story Bible."
   a) the + picker: a no-picture entry is greyed, never added — its row is "Make its picture" (THE door, by id);
   b) a no-picture ref in the Make box slot holds Generate with the plain line + "Make its picture"; × = move on;
   c) a WIRED no-picture Bible card: the Edit card OPENS; only a run that would SEND it is held (editor + shot runner);
   d) "Make its picture" = lib/make-its-picture: opens the Story Bible on that entry with its picture tool open;
   e) chips + hover preview resolve the picture via useMediaUrl — no vault key is ever an <img src>. */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';

const resolved: string[] = [];
vi.mock('@/lib/media-url-cache', () => ({
    resolveMediaUrl: async (k: string) => { resolved.push(k); return `blob:shown-${k}`; },
    resolveMediaUrls: async () => [], resolveThumbUrl: async (k: string) => `blob:thumb-${k}`,
}));
const execute = vi.fn();
const door = vi.fn();
vi.mock('@/lib/make-its-picture', () => ({ makeItsPicture: (id: string) => { door(id); return id; } }));
vi.mock('@/lib/assistant-director/ad-executor', () => ({ executeADTool: (...a: unknown[]) => execute(...a) }));

import { referencePictureOf, refsWithoutPictureLine, mentionWarnings } from '@/lib/bible-mentions';
import { applyCables, segmentWithCables } from '@/components/vpb/canvas-cables';
import { useProjectStore } from '@/stores/project-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import type { BibleEntity } from '@/lib/schema';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

const MAYA = { id: 'c-maya', type: 'character', name: 'Maya', media: { imageRef: 'media:maya' } } as unknown as BibleEntity;
const REGULARS = { id: 'c-reg', type: 'character', name: 'Diner Regulars' } as unknown as BibleEntity;
const LINE = 'Diner Regulars has no picture yet — take it out (×) or Make its picture.';
const setBible = (list: BibleEntity[]) => act(() => { useProjectStore.setState({ project: { bibleEntities: list } as never }); });

describe('the one rule', () => {
    it('referencePictureOf = the entry\'s picture or the plain "no picture yet" line; bibleReferenceOf reads it', () => {
        expect(referencePictureOf(MAYA)).toEqual({ mediaKey: 'media:maya' });
        expect(referencePictureOf(REGULARS)).toEqual({ none: 'Diner Regulars has no picture yet — make its picture in the Story Bible first.' });
        expect(src('src/components/vpb/bible-canvas.ts')).toMatch(/referencePictureOf\(e\)/);
        expect(refsWithoutPictureLine(['c-maya', 'c-reg'], [MAYA, REGULARS])).toBe(LINE);
        expect(refsWithoutPictureLine(['c-maya'], [MAYA, REGULARS])).toBeNull();
    });
    it('typed @mentions stay words — their warning is said before Generate', () => {
        expect(mentionWarnings('@Diner Regulars at the counter', [], [MAYA, REGULARS])).toEqual(['Diner Regulars has no picture yet — only the words are sent for it, no picture.']);
    });
});

describe('the Make box (jsdom)', () => {
    let host: HTMLDivElement; let root: Root;
    beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); execute.mockReset(); door.mockReset(); resolved.length = 0; });
    afterEach(() => { act(() => root.unmount()); host.remove(); });

    it('picker: Maya with her thumbnail; Diner Regulars greyed, never added, its row = "Make its picture" (the door, by id). Picture removed later → Generate held, no run', async () => {
        setBible([MAYA, REGULARS]);
        const { default: MakeBox } = await import('@/components/assistant-director/MakeBox');
        await act(async () => { root.render(<MakeBox mode="picture" onBack={() => {}} />); });
        await act(async () => { (host.querySelector('[aria-label="Add from the Story Bible"]') as HTMLButtonElement).click(); });
        const pop = document.querySelector('[data-testid="mk-pop-refs"]')!;
        const reg = pop.querySelector('[data-row="c-reg"]') as HTMLElement;
        expect(reg.tagName).not.toBe('BUTTON');   // the row itself never adds
        expect(reg.textContent).toMatch(/no picture yet/);
        await act(async () => { reg.click(); });
        expect(host.querySelector('[data-ref="c-reg"]')).toBeNull();
        await act(async () => { (reg.querySelector('[data-make-picture="c-reg"]') as HTMLButtonElement).click(); });
        expect(door).toHaveBeenCalledWith('c-reg');
        expect(host.querySelector('[data-ref="c-reg"]')).toBeNull();
        const maya = pop.querySelector('[data-row="c-maya"]') as HTMLButtonElement;
        expect(maya.querySelector('img')!.getAttribute('src')).toBe('blob:shown-media:maya');
        await act(async () => { maya.click(); });
        const chip = host.querySelector('[data-ref="c-maya"]')!;
        expect(chip.querySelector('img')!.getAttribute('src')).toBe('blob:shown-media:maya');
        expect(host.querySelector('[data-testid="mk-hold"]')).toBeNull();
        // Her picture is taken away after she was added → the chip is marked, Generate held with the line, nothing runs.
        setBible([{ ...MAYA, media: {} } as BibleEntity, REGULARS]);
        await act(async () => {});
        expect(host.querySelector('[data-ref="c-maya"]')!.getAttribute('data-nopic')).toBe('true');
        expect(host.querySelector('[data-testid="mk-hold-line"]')!.textContent).toBe('Maya has no picture yet — take it out (×) or Make its picture.');
        // the chip: dashed + its own "Make its picture" + the × (take it out = move forward)
        expect(host.querySelector('[data-ref="c-maya"] [data-make-picture="c-maya"]')).not.toBeNull();
        door.mockReset();
        await act(async () => { (host.querySelector('[data-testid="mk-hold"] [data-make-picture="c-maya"]') as HTMLButtonElement).click(); });
        expect(door).toHaveBeenCalledWith('c-maya');
        const go = host.querySelector('[data-testid="mk-generate"]') as HTMLButtonElement;
        expect(go.disabled).toBe(true);
        await act(async () => { go.click(); });
        expect(execute).not.toHaveBeenCalled();
        // × takes it out → nothing held, move forward
        await act(async () => { (host.querySelector('[aria-label="Take Maya out"]') as HTMLButtonElement).click(); });
        expect(host.querySelector('[data-testid="mk-hold"]')).toBeNull();
    }, 30_000); // ponytail: the first cold import of MakeBox takes >5 s under a full run (flaked on main too, 2026-11-15)

    it('chips and the hover preview resolve through useMediaUrl — never a vault key as <img src>', () => {
        const box = src('src/components/assistant-director/MakeBox.tsx');
        const refUi = box.slice(box.indexOf('function RefChip('), box.indexOf('function RefSlot('));
        expect(refUi.match(/useMediaUrl\(/g)?.length).toBe(2);
        expect(refUi).toMatch(/<HoverCard /);
        expect(refUi).not.toMatch(/src=\{(?!url\})/);
    });
});

describe('a WIRED no-picture Bible card: refused at the shared run door, before any call', () => {
    it('applyCables / segmentWithCables carry the same line (shot runner, AD and Make box read it)', () => {
        const w = applyCables('Rosie pours coffee', [], [{ kind: 'bible', entityId: 'c-reg' }], { bibleEntities: [MAYA, REGULARS] } as never);
        expect(w.refused).toBe(LINE);
        setBible([MAYA, REGULARS]);
        act(() => { useSegmentWired.setState({ byId: { 'shot-A': { cables: [{ kind: 'bible', entityId: 'c-reg' }] } } }); });
        expect(segmentWithCables({ id: 'shot-A', prompt: 'Rosie pours coffee', job: 'text-to-video' }).refused).toBe(LINE);
        act(() => { useSegmentWired.setState({ byId: { 'shot-A': { cables: [{ kind: 'bible', entityId: 'c-maya' }] } } }); });
        expect(segmentWithCables({ id: 'shot-A', prompt: 'Rosie pours coffee', job: 'text-to-video' }).refused).toBeNull();
    });
    it('the shot runner stops on it before the sound run, the confirm asks and any engine call', () => {
        const runner = src('src/components/vpb/ltx/use-segment-runner.ts');
        const body = runner.slice(runner.indexOf('const run = useCallback(async (segmentId: string'));
        const stopAt = body.indexOf('if (withCables.refused) return stop(withCables.refused);');
        expect(stopAt).toBeGreaterThan(0);
        for (const later of ['runSound(', 'askConfirm(', 'videoCell(', 'route(']) {
            const at = body.indexOf(later);
            if (at >= 0) expect(stopAt).toBeLessThan(at);
        }
        expect(src('src/components/vpb/SegmentCard.tsx')).toMatch(/cableRun\?\.refused && <div[^>]*><NoPictureHold ids=\{wiredBibleIds\(cables\)\}/);
    });
    it('the Edit card OPENS with a wired no-picture card; only a run that would SEND it is held in the editor, with the line', () => {
        const edit = src('src/components/vpb/MuybridgeModifierNode.tsx');
        expect(edit).toMatch(/const openEditor = \(\) => setActive\(true\);/);
        expect(edit).toMatch(/heldRefIds=\{wiredBibleIds\(cables\)\}/);
        expect(src('src/components/ImageEditor.tsx')).toMatch(/heldRefIds=\{heldRefIds\}/);
        const iel = src('src/components/ImageEditLightbox.tsx');
        expect(iel).toMatch(/const heldLine = refsWithoutPictureLine\(heldIds, foundEntities\);/);
        // only the tools that send the words; the run door (button AND Ctrl+Enter) stops first; the button is held
        expect(iel).toMatch(/const sendsWords = mode === 'describe' \|\| mode === 'area' \|\| mode === 'recreate' \|\| mode === 'relight' \|\| mode === 'change' \|\| mode === 'expand';/);
        expect(iel).toMatch(/const runActiveMode = useCallback\(\(\) => \{\n\s+if \(heldLine\) \{ appToast\.error\(heldLine/);
        expect(iel).toMatch(/const genDisabled = genBusy \|\| \(needsPrompt && !editPrompt\.trim\(\)\) \|\| !!heldLine/);
        expect(iel).toMatch(/<NoPictureHold ids=\{heldIds\}/);
    });
    it('the canvas Bible card says "No picture yet · Make its picture" (THE picture rule)', () => {
        expect(src('src/components/vpb/BibleCardNode.tsx')).toMatch(/'none' in referencePictureOf\(entity\) && \([\s\S]{0,200}No picture yet · <MakeItsPicture entityId=\{entity\.id\} \/>/);
    });
});

describe('"Make its picture" = ONE door (lib/make-its-picture), by id', () => {
    it('opens the Story Bible on that entry with its picture tool open — the same request the card menu\'s "Image editor" makes', async () => {
        const { makeItsPicture } = await vi.importActual<typeof import('@/lib/make-its-picture')>('@/lib/make-its-picture');
        const { registerADNavigator } = await import('@/lib/assistant-director/ad-page-wait');
        const { useBibleViewStore } = await import('@/stores/bible-view-store');
        const went: string[] = [];
        registerADNavigator({ go: (h) => went.push(h), path: () => '/muybridge', failed: () => null });
        setBible([MAYA, REGULARS]);
        expect(makeItsPicture('c-reg')).toBe('Diner Regulars');
        expect(useBibleViewStore.getState().openCardId).toBe('c-reg');
        expect(useBibleViewStore.getState().pictureToolId).toBe('c-reg');
        expect(went).toEqual(['/bible']);
        expect(() => makeItsPicture('gone')).toThrow(/no longer in the Story Bible/);
        registerADNavigator(null);
        expect(() => makeItsPicture('c-reg')).toThrow(/could not move to the Story Bible/);
        // BibleStudio's picture tool request IS the store's (one door with the card menu's "Image editor")
        const studio = src('src/components/bible/BibleStudio.tsx');
        expect(studio).toMatch(/const editorRequest = useBibleViewStore\(\(s\) => s\.pictureToolId\);/);
        expect(studio).toMatch(/setEditorRequest\(cardMenu\.id\)/);
        // every "Make its picture" link calls it
        expect(src('src/components/bible/MakeItsPicture.tsx')).toMatch(/try \{ makeItsPicture\(entityId\); \} catch \(x\) \{ appToast\.error/);
    });
});
