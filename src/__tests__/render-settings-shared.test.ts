// The Storyboard header and the Muybridge bar share ONE set of controls (RenderSettings.tsx).
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/components/ImageEditLightbox.css', () => ({}));
vi.mock('../components/ImageEditLightbox.css', () => ({}));
vi.mock('../components/vpb/ImageEngineSelect', () => ({ default: () => React.createElement('span', null, 'MODEL-PICKER') }));

import VpbHeader from '../components/vpb/VpbHeader';
import { ToggleSetting } from '../components/vpb/RenderSettings';

describe('shared render settings', () => {
    // 2026-10-17 (the owner): Resolution, Aspect and Look live behind ONE "Film" button that shows all
    // three values — the same button Muybridge uses.
    it('Storyboard header shows Model and ONE Film button with aspect, safe lines and look', () => {
        const html = renderToStaticMarkup(React.createElement(VpbHeader, {
            isLocal: false, activeProviderName: 'x', aspectRatio: '16:9', conceptTitle: 'Film', approvedCount: 1, totalShots: 3,
        }));
        expect(html).toContain('MODEL-PICKER');
        expect(html).toContain('film-settings-trigger');
        expect(html).toContain('change the film shape, safe lines and look'); // storyboard-doors-3: label = Picture size
        // shape-not-resolution: no film size; no picture engine here → the shape at the engine's top size (no tier word)
        expect(html).toMatch(/16:9 at the engine(&#x27;|')s top size · Auto · No look/);
        expect(html).not.toMatch(/\b(720p|1080p|2K|4K)\b/);
        expect(html.match(/iel-engine-trigger/g)?.length).toBe(1);   // no separate Resolution/Aspect/Look boxes
        expect(html).toContain('1/3 kept'); // storyboard-cleanup: Keep selected = the approval
    });
    it('Chain shots toggle says On/Off in plain words', () => {
        expect(renderToStaticMarkup(React.createElement(ToggleSetting, { label: 'Chain shots', on: true }))).toContain('On');
        expect(renderToStaticMarkup(React.createElement(ToggleSetting, { label: 'Chain shots', on: false }))).toContain('Off');
    });
});
