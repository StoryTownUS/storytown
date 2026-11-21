/* t_dbc45ffd — Story tab cleanup (owner 2026-10-29):
   1. "Dialogue in Story = Script, Image = Freeform … clicking either opens the same thing as the Script/Freeform menu."
   2. No "Story Identity — Define your story's identity…" header.
   3. Beats + Treatment fit the panel: no sideways scroll.
   4. One font in the side panel (DM Sans); the screenplay page keeps Courier Prime.
   Node env: SSR markup + store calls + CSS source checks. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'fs';
import path from 'path';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => mem.clear(),
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
    get length() { return mem.size; },
};

vi.mock('@/lib/repository', () => {
    const saved = new Map<string, string>();
    return {
        getRepository: () => ({
            saveProject: async (p: any) => { saved.set(p.id, JSON.stringify(p)); },
            loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
            listProjectIds: async () => Array.from(saved.keys()),
            deleteProject: async (id: string) => { saved.delete(id); },
            saveRestorePoint: async () => {},
            listRestorePoints: async () => [],
            deleteRestorePoint: async () => {},
            loadRestorePoint: async () => null,
        }),
    };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/write' }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import NavigatorPanel from '@/components/screenplay/NavigatorPanel';
import ScreenplayToolbar from '@/components/screenplay/toolbar/ScreenplayToolbar';
import { useStoryProjection } from '@/hooks/screenplay/use-story-projection';
import { setWriteFormat, getWriteFormat, writeFormatOf } from '@/lib/write-format';

const SRC = (p: string) => readFileSync(path.resolve(__dirname, '..', p), 'utf8');

beforeEach(() => {
    useProjectStore.getState().newProject('blank');
});

const nav = (tab: string) => renderToStaticMarkup(
    <NavigatorPanel {...({
        navWidth: 300, onNavWidthChange: () => {}, isLight: false, zoom: 100,
        navigatorTab: tab, onNavigatorTabChange: () => {},
        sceneGraph: [], spDoc: { lines: [] }, handleShotClick: () => {}, onClose: () => {},
        titleCard: { title: 'Klotho', writtenBy: '', contact: '' },
        prodSettings: { directingStyle: 'classical', format: 'film', pacing: 'moderate', genre: 'drama' },
        conceptId: 0, visionAnswers: {}, storyLogline: '', storyNarrative: '', storyWorld: '',
        generateStoryIdentity: () => {}, isGeneratingIdentity: false, analysisState: 'idle',
    } as unknown as React.ComponentProps<typeof NavigatorPanel>)} />,
);

const toolbarMenu = (writingMode: string) => {
    const h = renderToStaticMarkup(
        <ScreenplayToolbar {...({
            title: 'Klotho', openMenu: 'mode', onOpenMenuChange: () => {},
            writingMode, onWritingModeChange: () => {},
            currentElement: 'action', activeElements: ['action'], showElementDropdown: false,
            onToggleElementDropdown: () => {}, onChangeElement: () => {}, elementDropdownRef: { current: null },
        } as any)} />,
    );
    const active = h.match(/spe-menu-option--active"[^>]*>([\s\S]*?)<\/button>/);
    return (active?.[1] ?? '').replace(/<[^>]+>/g, '').replace('✓', '').trim().toLowerCase();
};

describe('Story tab: Script / Freeform buttons', () => {
    it('read "Script" and "Freeform" (no ✓/— marks, owner 2026-10-29); no Dialogue / Image, no hint line', () => {
        const h = nav('story');
        expect(h).toMatch(/>Script<\/button>/);
        expect(h).toMatch(/>Freeform<\/button>/);
        expect(h).not.toMatch(/>Dialogue /);
        expect(h).not.toMatch(/>Image /);
        expect(h).not.toContain('Scenes, dialogue, and dramatic structure</div>');
        expect(h).not.toContain('Sequences, voiceover, and visual imagery</div>');
    });
    it('no "Story Identity" header or its hint; Generate from script stays', () => {
        const h = nav('story');
        expect(h).not.toContain('Story Identity');
        expect(h).not.toContain('Define your story');
        expect(h).toContain('Generate from script');
    });
    it('the active button reads the store (SSR sees the initial project = Script)', () => {
        // zustand's server snapshot is the store's INITIAL state, so SSR can only show the default;
        // that the buttons read the live store is checked in source below (useWriteFormat).
        expect(nav('story')).toMatch(/spe-action-btn spe-format-btn active"[^>]*>Script/);
        const navSrc = SRC('components/screenplay/NavigatorPanel.tsx');
        const fn = navSrc.slice(navSrc.indexOf('function ScriptFormatToggle()'));
        expect(fn.slice(0, 400)).toContain('const format = useWriteFormat();');
    });
});

describe('ONE state: Story buttons and Write menu call the same handler', () => {
    it('setWriteFormat moves project.sequenceMode, and back', () => {
        expect(getWriteFormat()).toBe('script');
        expect(setWriteFormat('freeform')).toBe(true);
        expect(useProjectStore.getState().project!.sequenceMode).toBe('freeform');
        expect(getWriteFormat()).toBe('freeform');
        expect(setWriteFormat('script')).toBe(true);
        expect(useProjectStore.getState().project!.sequenceMode).toBe('narrative');
    });
    it("old page modes ('beats'/'treatment') never flip a Freeform project", () => {
        setWriteFormat('freeform');
        expect(setWriteFormat('treatment')).toBe(false);
        expect(setWriteFormat('beats')).toBe(false);
        expect(getWriteFormat()).toBe('freeform');
    });
    it("Write's mode (useStoryProjection) reads the store and its setter IS setWriteFormat", () => {
        let got: ReturnType<typeof useStoryProjection> | null = null;
        const Probe = () => { got = useStoryProjection(); return null; };
        renderToStaticMarkup(<Probe />);
        expect(got!.writingMode).toBe('script');
        expect(got!.setWritingMode).toBe(setWriteFormat);
        // The menu item → setWritingMode(mode) = setWriteFormat(mode) → the store.
        got!.setWritingMode('freeform');
        expect(getWriteFormat()).toBe('freeform');
        got!.setWritingMode('script');
        expect(getWriteFormat()).toBe('script');
        const hook = SRC('hooks/screenplay/use-story-projection.ts');
        expect(hook).toContain('const writingMode = useWriteFormat();');
        expect(hook).not.toMatch(/useState<WritingMode>/);
    });
    it('the top menu shows what the Story buttons set', () => {
        setWriteFormat('freeform');
        expect(toolbarMenu(writeFormatOf(useProjectStore.getState().project!.sequenceMode))).toContain('freeform');
        setWriteFormat('script');
        expect(toolbarMenu(writeFormatOf(useProjectStore.getState().project!.sequenceMode))).toContain('script');
    });
    it('source: Story buttons call setWriteFormat; the editor has no internal sequence-mode copy', () => {
        const navSrc = SRC('components/screenplay/NavigatorPanel.tsx');
        expect(navSrc).toMatch(/onClick=\{\(\) => setWriteFormat\('script'\)\}/);
        expect(navSrc).toMatch(/onClick=\{\(\) => setWriteFormat\('freeform'\)\}/);
        expect(navSrc).not.toMatch(/setSequenceMode\(/);
        const ed = SRC('components/ScreenplayEditor.tsx');
        expect(ed).not.toContain('internalSequenceMode');
        expect(ed).not.toContain('handleGenreFlavorChange');
        expect(ed).toMatch(/onWritingModeChange=\{setWritingMode\}/);
    });
    it('switching to Freeform never rewrites the A/V script (the script page stays on the screenplay)', () => {
        const av = JSON.stringify([{ id: 'r1', video: 'Sunrise over the mill', audio: 'VO: It began with a thread.' }]);
        useProjectStore.getState().addConcept({ id: 7, title: 'Klotho', screenplay: 'INT. MILL - DAY\n\nMara walks.', visualScript: av } as any);
        useProjectStore.getState().selectConcept?.(7);
        const pid = useProjectStore.getState().project!.id;
        useScreenplayStore.getState().loadForProject(pid);
        setWriteFormat('freeform');
        useScreenplayStore.getState().loadForProject(pid);
        const c = useProjectStore.getState().project!.concepts.find((x) => x.id === 7)!;
        expect(c.visualScript).toBe(av);
        expect((c as any).visualScriptDoc).toBeUndefined();
    });
});

describe('Story tab fits the panel, one font', () => {
    const wm = SRC('styles/writing-modes.css');
    const sp = SRC('styles/screenplay.css');
    const block = (css: string, marker: string) => css.slice(css.indexOf(marker), css.indexOf(marker) + 3000);
    it('compact beats/treatment: width 100%, min-width 0, border-box; no fixed px widths', () => {
        const b = block(wm, '/* ── Story tab (side panel)');
        expect(b).toMatch(/\.ws-beats--compact,\s*\n\.ws-treatment--compact\s*\{[^}]*width:\s*100%[^}]*min-width:\s*0[^}]*box-sizing:\s*border-box/);
        expect(b).not.toMatch(/(?<![-\w])(min-)?width:\s*\d+px/);
        expect(b).toMatch(/overflow-wrap:\s*anywhere/);
    });
    it('compact empty state is one small line (no big box)', () => {
        const b = block(wm, '/* ── Story tab (side panel)');
        expect(b).toMatch(/\.ws-beats--compact \.ws-beats-empty/);
        expect(b).toMatch(/\.ws-beats--compact \.ws-beats-empty-cta/);
    });
    it('Story tab body never scrolls sideways (final guard); compact textareas count padding inside 100%', () => {
        expect(nav('story')).toContain('spe-navigator-story');
        expect(wm).toMatch(/\.spe-navigator-story\s*\{[^}]*overflow-x:\s*hidden/);
        expect(wm).toMatch(/\.ws-treatment--compact \.ws-treatment-textarea\s*\{[^}]*width:\s*100%;[^}]*box-sizing:\s*border-box/);
    });
    it('compact editors carry no inline page widths', () => {
        for (const f of ['components/screenplay/BeatSheetEditor.tsx', 'components/screenplay/TreatmentEditor.tsx']) {
            expect(SRC(f)).not.toMatch(/maxWidth: 'none'/);
        }
    });
    it('compact empty state reads "+ Add first beat"', () => {
        const h = nav('story');
        expect(h).toContain('+ Add first beat');
        expect(h).toContain('No beats yet.</p>');
    });
    it('side panel = var(--font-sans); its fields inherit it; the scene list too', () => {
        expect(sp).toMatch(/\.spe-navigator\s*\{[^}]*font-family:\s*var\(--font-sans\)/);
        expect(sp).toMatch(/\.spe-navigator-content input,\s*\n\.spe-navigator-content textarea,\s*\n\.spe-navigator-content button,\s*\n\.spe-navigator-content select\s*\{[^}]*font-family:\s*inherit/);
        const scene = sp.slice(sp.indexOf('.spe-navigator-scene-text {'));
        expect(scene.slice(0, scene.indexOf('}'))).not.toMatch(/mono|Courier/);
    });
    it('the screenplay page keeps Courier Prime', () => {
        expect(sp).toMatch(/\.spe-environment\s*\{[^}]*font-family:\s*'Courier Prime'/);
    });
});
