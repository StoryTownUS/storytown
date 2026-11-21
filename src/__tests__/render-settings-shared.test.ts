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
    // 2026-10-17 (Alejandro): Resolution, Aspect and Look live behind ONE "Film" button that shows all
    // three values — the same button Muybridge uses.
    it('Storyboard header shows Model and ONE Film button with resolution, aspect and look', () => {
        const html = renderToStaticMarkup(React.createElement(VpbHeader, {
            isLocal: false, activeProviderName: 'x', aspectRatio: '16:9', conceptTitle: 'Film', approvedCount: 1, totalShots: 3,
        }));
        expect(html).toContain('MODEL-PICKER');
        expect(html).toContain('film-settings-trigger');
        expect(html).toContain('Film settings: resolution, aspect and look');
        // Step 4b (owner law): real pixels, never a tier word — no picture engine here → the short-side floor in px
        expect(html).toContain('short side 1080 px · Auto · No look');
        expect(html).not.toMatch(/\b(720p|1080p|2K|4K)\b/);
        expect(html.match(/iel-engine-trigger/g)?.length).toBe(1);   // no separate Resolution/Aspect/Look boxes
        expect(html).toContain('1/3 approved');
    });
    it('Chain shots toggle says On/Off in plain words', () => {
        expect(renderToStaticMarkup(React.createElement(ToggleSetting, { label: 'Chain shots', on: true }))).toContain('On');
        expect(renderToStaticMarkup(React.createElement(ToggleSetting, { label: 'Chain shots', on: false }))).toContain('Off');
    });
});
