// @vitest-environment node
/* Job 36 (t_705bf60a, owner 2026-11-02): the Storyboard ALWAYS shows the saved project — with or
   without an image key. Before, `if (!vpb.activeProvider) return <div className="vpb-empty">No Image
   Engine Available …` hid every scene, shot card and picture. Only MAKING a picture needs an engine,
   and that says so loudly ("No image engine — add a key in Settings → Access"). The dev-only
   .env.local / COMFYUI_URL / OPENAI_API_KEY text is gone. The top bar shows a "No image engine"
   dash light that opens Settings (Access). */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {},
        listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/storyboard' }));

// The shot card itself is heavy; stand it in with a marker that proves it was rendered.
vi.mock('@/components/vpb/VpbShotCard', () => ({
    default: (p: { shot: { shotId: string }; hasActiveProvider: boolean }) =>
        <div data-testid="shot-card" data-shot={p.shot.shotId} data-has-engine={String(p.hasActiveProvider)} />,
}));

// No image engine: activeProvider null, providers loaded (not the skeleton).
const toastSpy = vi.fn();
vi.mock('@/hooks/use-vpb-generation', () => {
    const base: Record<string, unknown> = {
        activeProvider: null, providers: [], loadingProviders: false, isLocal: false,
        shotStates: [], videoStates: [], shotStateById: new Map(), videoStateById: new Map(),
        generatingAll: false, generatingAllVideos: false, regenFeedback: {}, showRegenInput: {},
        lightboxUrl: null, lightboxShotIndex: null, exportProgress: null, stitchedVideoUrl: null,
        storyboardUndoStack: { current: [] }, userConfig: {}, approvedCount: 0, generatedCount: 0,
        aspectRatio: '16:9', cssAspect: '16/9', providerOverrideId: null, modelOverrideId: null,
    };
    const vpb = new Proxy(base, {
        get: (t, k: string) => (k in t ? t[k] : () => {}),   // every action is a no-op stub
    });
    return { useVpbGeneration: () => vpb };
});

import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import VisualPromptBuilder from '@/components/VisualPromptBuilder';
import { NO_IMAGE_ENGINE_MESSAGE, notifyNoImageEngine, hasImageEngine } from '@/lib/image-engine';
import type { Shot } from '@/lib/types';

const shot = (id: string, n: number) => ({
    shotId: id, shotNumber: n, shotType: 'WS', cameraMovement: 'Static', subjectDescription: `Shot ${n}`,
    action: '', duration: 3, imagePrompt: 'a kitchen', videoPrompt: '', audioDescription: '',
} as unknown as Shot);

describe('Storyboard with NO image engine', () => {
    beforeEach(() => toastSpy.mockReset());

    it('renders every saved shot card when activeProvider is null', () => {
        const html = renderToStaticMarkup(
            <VisualPromptBuilder shotList={[shot('a', 1), shot('b', 2), shot('c', 3)]}
                conceptTitle="Klotho" platform="youtube" onToast={toastSpy} />,
        );
        expect(html).not.toContain('No Image Engine Available');
        expect(html).not.toContain('vpb-empty');
        expect(html.match(/data-testid="shot-card"/g)?.length).toBe(3);
        expect(html).toContain('data-shot="a"');
        expect(html).toContain('data-shot="c"');
        expect(html).toContain('data-has-engine="false"');
    });

    it('the early return and the dev env text are gone from the Storyboard', () => {
        const src = fs.readFileSync(path.join(__dirname, '../components/VisualPromptBuilder.tsx'), 'utf8');
        expect(src).not.toMatch(/if \(!vpb\.activeProvider\) \{?\s*return \(?\s*<div className="vpb-empty"/);
        expect(src).not.toContain('.env.local');
        expect(src).not.toContain('<code>OPENAI_API_KEY</code>');
        expect(src).not.toContain('<code>COMFYUI_URL</code>');
        const i18n = fs.readFileSync(path.join(__dirname, '../lib/i18n.tsx'), 'utf8');
        expect(i18n).not.toContain("'visual.noEngine'");
    });

    it('making a picture with no engine is loud — never a silent no-op', () => {
        expect(NO_IMAGE_ENGINE_MESSAGE).toBe('No image engine — add a key in Settings → Access');
        notifyNoImageEngine(toastSpy);
        expect(toastSpy).toHaveBeenCalledWith(NO_IMAGE_ENGINE_MESSAGE, 'error');
        const hook = fs.readFileSync(path.join(__dirname, '../hooks/use-vpb-generation.ts'), 'utf8');
        expect(hook).toMatch(/if \(!activeProvider\) \{ warnNoImageEngine\(\); return; \}/);
        expect(hook).not.toMatch(/if \(!shot \|\| !activeProvider \|\| !state\) return;/);
    });

    it('Generate buttons stay clickable without an engine', () => {
        for (const f of ['vpb/VpbShotCard.tsx', 'vpb/ShotBottomActions.tsx', 'vpb/VpbSubShotCard.tsx', 'vpb/VpbBatchActions.tsx']) {
            const src = fs.readFileSync(path.join(__dirname, '../components', f), 'utf8');
            expect(src, f).not.toMatch(/disabled=\{!hasActiveProvider/);
            expect(src, f).not.toMatch(/disabled=\{[^}]*\|\| !hasActiveProvider\}/);
        }
    });
});

describe('hasImageEngine — mirrors the Storyboard provider list (read-only)', () => {
    it('no keys, no ComfyUI → false', () => {
        expect(hasImageEngine({} as never)).toBe(false);
    });
    it('a text-to-image key → true; ComfyUI on → true', () => {
        expect(hasImageEngine({ googleKey: 'k' } as never)).toBe(true);
        expect(hasImageEngine({ comfyEnabled: true } as never)).toBe(true);
    });
});

describe('Top bar "No image engine" dash light', () => {
    const src = fs.readFileSync(path.join(__dirname, '../components/AppHeader.tsx'), 'utf8');
    it('sits in the header center, plain text, opens Settings via the same action as the gear', () => {
        const at = src.indexOf('data-testid="no-image-engine-warning"');
        expect(at).toBeGreaterThan(src.indexOf('className="app-header-center"'));
        expect(src).toMatch(/\{!hasEngine && \(/);
        expect(src.slice(at, at + 400)).toContain('usePipelineUIStore.getState().setShowSettings(true)');
        expect(src).toContain('No image engine');
    });
});
