// Job 27 — model menu opens straight DOWN like the Muybridge File menu; the storyboard picture's
// 3 icons moved off the card into the image editor top bar as plain words.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { ImageModelMenu, groupEngineOptions } from '@/components/vpb/ImageEngineSelect';
import type { EditorProviderOption } from '@/components/image-editor-providers';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const opt = (providerId: string, modelId: string, route: string): EditorProviderOption =>
    ({ providerId, modelId, modelName: modelId, route } as unknown as EditorProviderOption);

describe('A. model menu = File-menu dropdown, not an item-aligned Select', () => {
    const file = src('src/components/vpb/ImageEngineSelect.tsx');
    it('is a Radix DropdownMenu opening at the bottom, start-aligned, never flipping', () => {
        expect(file).toMatch(/DropdownMenu as DM/);
        expect(file).toContain('side="bottom"');
        expect(file).toContain('align="start"');
        expect(file).toContain('avoidCollisions={false}');
        expect(file).not.toMatch(/<SelectContent|<SelectItem|from '@\/components\/ui\/select'/);
    });
    it('picks are radio items with a check indicator; groups get a separator line', () => {
        expect(file).toContain('DM.RadioItem');
        expect(file).toContain('DM.ItemIndicator');
        expect(file).toContain('DM.Separator');
    });
    it('the image editor top bar uses the SAME menu (one picker everywhere)', () => {
        const iel = src('src/components/ImageEditLightbox.tsx');
        expect(iel).toContain('<ImageModelMenu options={engineOptions} selected={selectedEngine} onPick={pickEngine} capability={activeCapability ?? undefined}>');
        expect(iel).not.toContain('className="iel-engine-trigger" aria-label="Image model"');
    });
    it('File-menu styling: no open/close animation, zinc panel, st-sel hover', () => {
        const css = src('src/components/ImageEditLightbox.css');
        expect(css).toMatch(/\.iel-engine-content\.iel-model-menu \{[^}]*animation: none/);
        expect(css).toMatch(/\.iel-model-menu-item\[data-highlighted\] \{[^}]*var\(--st-sel\)/);
        expect(css).toMatch(/\.iel-model-menu-sep \{[^}]*height: 1px/);
    });
    it('groups: Local · Direct · via fal.ai in first-seen order, every Local route together', () => {
        const g = groupEngineOptions([
            opt('comfy', 'a', 'Local · ComfyUI'), opt('google', 'b', 'Direct · Google'),
            opt('fal', 'c', 'via fal.ai'), opt('comfy2', 'd', 'Local · Forge'), opt('fal', 'e', 'via fal.ai'),
        ]);
        expect(g.map(x => x.map(o => o.modelId))).toEqual([['a', 'd'], ['b'], ['c', 'e']]);
    });
    it('trigger keeps the iel-engine-trigger class + the label it is given', () => {
        const html = renderToStaticMarkup(React.createElement(ImageModelMenu, {
            options: [opt('google', 'nb2', 'Direct · Google')], selected: undefined, onPick: vi.fn(), triggerClassName: 'x-call-site',
        }, React.createElement('span', { className: 'iel-engine-model' }, 'Nano Banana 2')));
        expect(html).toContain('iel-engine-trigger');
        expect(html).toContain('x-call-site');
        expect(html).toContain('aria-label="Image model"');
        expect(html).toContain('Nano Banana 2');
    });
});

describe('B. picture icons off the card, into the image editor', () => {
    it('the shot card picture has no Download / Pin / Extract icons', () => {
        const card = src('src/components/vpb/VpbShotCard.tsx');
        expect(card).not.toContain('vpb-download-overlay');
        expect(card).not.toContain('Extract characters into the Visual Bible');
        expect(card).not.toContain('Pin as reference for this shot');
        expect(card).not.toContain('handleExtractCharacters');
    });
    it('the editor top bar shows the 3 actions as plain words, only when opened from a shot', () => {
        const iel = src('src/components/ImageEditLightbox.tsx');
        expect(iel).toContain('{shotActions && (');
        for (const w of ["'Extract characters'", "'Pin as reference'", 'Download\n']) expect(iel).toContain(w);
    });
    it('the storyboard host passes the SAME functions (lib extract, handlePinAsReference, downloadImage)', () => {
        const host = src('src/components/VisualPromptBuilder.tsx');
        expect(host).toContain("import { extractShotCharacters } from '@/lib/extract-shot-characters'");
        expect(host).toContain('onPinAsReference: () => handlePinAsReference(idx)');
        expect(host).toContain('vpb.downloadImage(url,');
        expect(host).toContain('shotActions={lightboxShotActions}');
    });
});
