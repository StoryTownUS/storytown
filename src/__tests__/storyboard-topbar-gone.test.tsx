// @vitest-environment node
/* Job 23 (t_aa49eba5, owner 2026-11-01): the Storyboard top bar (VpbHeader — "Cards · List ·
   Storyboard · <title> 0/6 approved · MODEL … · FILM …") is no longer rendered. Model + Film
   live INSIDE every scene banner (SceneHeader), as the SAME shared components. The orphan
   "not in script" warning moved to the first scene banner. */
import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import SceneHeader from '../components/vpb/SceneHeader';
import type { StoryScene } from '@/lib/types';

const scene = {
    id: 's1', location: 'INT. KITCHEN', timeOfDay: 'DAY', characters: [], summary: '',
    dramaticPurpose: '', emotionalTone: '', props: [], beatRefs: [], beats: [],
} as unknown as StoryScene;

const render = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(
    <SceneHeader scene={scene} sceneIndex={0} shotCount={3} collapsed={false}
        onToggleCollapse={() => {}} onUpdateScene={() => {}} {...extra} />,
);

describe('Storyboard page — no top bar', () => {
    const src = fs.readFileSync(path.join(__dirname, '../components/VisualPromptBuilder.tsx'), 'utf8');
    it('VpbHeader is gated off (code kept, not rendered)', () => {
        expect(src).toMatch(/const SHOW_STORYBOARD_TOP_BAR = false/);
        expect(src).toMatch(/\{SHOW_STORYBOARD_TOP_BAR && <VpbHeader/);
        // every VpbHeader render goes through the gate
        expect(src.match(/<VpbHeader\b/g)?.length).toBe(1);
        // the file itself stays
        expect(fs.existsSync(path.join(__dirname, '../components/vpb/VpbHeader.tsx'))).toBe(true);
    });
    it('the orphan warning rides on the FIRST scene banner only', () => {
        expect(src).toMatch(/notInScriptCount=\{gi === 0 \? orphanShotCount : undefined\}/);
    });
});

describe('SceneHeader — Model + Film in the banner', () => {
    it('renders the shared model picker and the Film button', () => {
        const html = render();
        expect(html).toContain('scene-header__render');
        // ImageEngineSelect: either the Radix trigger or its empty state (no keys in a test)
        expect(html.includes('aria-label="Image model"') || html.includes('No model yet')).toBe(true);
        expect(html).toMatch(/aria-label="Picture size [^"]* — change the film shape, safe lines and look"/); // storyboard-doors-3
        expect(html).toContain('>Picture size<');
        expect(html).not.toMatch(/>Film<|FILM|will make/);
    });
    it('uses the SAME shared components (no per-scene copy)', () => {
        const src = fs.readFileSync(path.join(__dirname, '../components/vpb/SceneHeader.tsx'), 'utf8');
        expect(src).toContain("import ImageEngineSelect from './ImageEngineSelect'");
        expect(src).toContain("import { FilmSettingsButton } from './RenderSettings'");
        expect(src).toMatch(/<ImageEngineSelect capability="text-to-image"/);
    });
    it('shows the "not in script" warning only when it has something to say', () => {
        expect(render()).not.toContain('not in script');
        expect(render({ notInScriptCount: 0 })).not.toContain('not in script');
        expect(render({ notInScriptCount: 4 })).toContain('4 not in script');
    });
});
