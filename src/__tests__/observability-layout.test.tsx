/* KEY-G2b · /observability layout: the page scrolls (its own scroll box, since globals.css locks
   html/body) and the tabs look like tabs (the open one wears the house selection class). */
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));

import { ObsScroll, ObsTabsList, OBS_TABS } from '@/app/observability/ObservabilityClient';
import { Tabs } from '@/components/ui/tabs';

const css = readFileSync(join(process.cwd(), 'src/app/observability/observability.css'), 'utf8');

describe('KEY-G2b · observability layout', () => {
    it('the page wrapper is its own vertical scroll box with the thin house scrollbar', () => {
        const html = renderToStaticMarkup(<ObsScroll><main>x</main></ObsScroll>);
        expect(html).toMatch(/^<div class="obs-scroll h-screen overflow-y-auto"><main>x<\/main><\/div>$/);
        expect(css).toMatch(/\.obs-scroll\s*\{[^}]*scrollbar-width:\s*thin/);
        expect(css).not.toMatch(/180,\s*140,\s*100/); // never the brown global thumb
    });

    it.each(OBS_TABS.map((t) => t.id))('only the open tab (%s) gets the selected class', (open) => {
        const html = renderToStaticMarkup(<Tabs value={open}><ObsTabsList tab={open} /></Tabs>);
        const triggers = [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)];
        expect(triggers.map((m) => m[1])).toEqual(['AD', 'People', 'Guests', 'Models', 'Authorship', 'Run map', 'X-Ray']);
        for (const m of triggers) {
            const isOpen = OBS_TABS.find((t) => t.label === m[1])!.id === open;
            expect(m[0].includes('obs-tab--on')).toBe(isOpen);
            expect(m[0]).toContain('obs-tab');
            if (isOpen) expect(m[0]).toContain('data-state="active"');
        }
        expect(html).toMatch(/<div[^>]*role="tablist"[^>]*class="[^"]*obs-tabs/);
    });

    it('an X-Ray-only viewer sees ONLY the X-Ray tab', () => {
        const html = renderToStaticMarkup(<Tabs value="xray"><ObsTabsList tab="xray" only={['xray']} /></Tabs>);
        expect([...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1])).toEqual(['X-Ray']);
    });

    it('selected = house selection look, row has the 1px line and 16px below, no pill', () => {
        expect(css).toMatch(/\.obs-tab--on[^{]*\{[^}]*background:\s*var\(--st-sel\)/);
        expect(css).toMatch(/\.obs-tab\.obs-tab:hover\s*\{[^}]*var\(--st-sel-bg\)/);
        expect(css).toMatch(/\.obs-tabs[^{]*\{[^}]*border-bottom:\s*1px solid/);
        expect(css).toMatch(/\.obs-tabs[^{]*\{[^}]*margin-bottom:\s*16px/);
        expect(css).toMatch(/\.obs-tab\.obs-tab\s*\{[^}]*font-size:\s*13px[^}]*padding:\s*8px 14px[^}]*border-radius:\s*4px/);
    });
});
