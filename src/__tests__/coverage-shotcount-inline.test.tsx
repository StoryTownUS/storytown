/* Coverage: the shot count sits on the Directing line ("DIRECTING  Classical  24 shots"); the row that held ONLY
   the count in Coverage is gone. Write keeps its Align header, but the count moves to the Directing line too
   (it appears once, only there). The non-embedded header (h3 Shot List) is unchanged. */

import { describe, it, expect, vi } from 'vitest';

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
        saveProject: async () => {}, loadProject: async () => null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ShotListPanel, { DirectingStyleBar } from '@/components/ShotListPanel';

const count = (h: string, re: RegExp) => (h.match(re) || []).length;
const panel = (extra: Record<string, unknown>) =>
    renderToStaticMarkup(<ShotListPanel sceneGraph={[]} screenplayLines={[]} isOpen onToggle={() => {}} {...extra} />);

describe('DirectingStyleBar: the shot count beside the style', () => {
    it('shows "N shots" right after the style label, plain (no box)', () => {
        const h = renderToStaticMarkup(<DirectingStyleBar shotCount={24} />);
        expect(h).toMatch(/Directing[\s\S]*Classical<\/span>\s*<span[^>]*data-shot-count=""[^>]*>24 shots<\/span>/);
        const span = h.match(/<span[^>]*data-shot-count=""[^>]*>/)![0];
        expect(span).not.toContain('background');
        expect(span).not.toContain('border');
    });
    it('singular: "1 shot"', () => {
        expect(renderToStaticMarkup(<DirectingStyleBar shotCount={1} />)).toContain('>1 shot<');
    });
    it('no count given → nothing extra (0 shots still shows)', () => {
        expect(renderToStaticMarkup(<DirectingStyleBar />)).not.toContain('data-shot-count');
        expect(renderToStaticMarkup(<DirectingStyleBar shotCount={0} />)).toContain('>0 shots<');
    });
    it('the Blocking switch (right slot) stays on the same line, after the count', () => {
        const h = renderToStaticMarkup(<DirectingStyleBar shotCount={3} right={<button>Blocking</button>} />);
        expect(h).toMatch(/3 shots[\s\S]*margin-left:auto[\s\S]*Blocking/);
    });
});

describe('ShotListPanel headers', () => {
    it('Coverage (embedded + one scene): no separate header row; the count appears once, on the Directing line', () => {
        const h = panel({ embedded: true, onlySceneId: 'scene-1', directingRight: <button>Blocking</button> });
        expect(h).not.toContain('shot-list-header');
        expect(count(h, /\d+ shots?</g)).toBe(1);
        expect(h).toMatch(/Classical<\/span>\s*<span[^>]*data-shot-count=""[^>]*>0 shots</);
    });
    it('Write (embedded, all scenes): Align header stays, but the count lives only on the Directing line', () => {
        const h = panel({ embedded: true });
        expect(h).toContain('shot-list-header shot-list-header--embedded');
        expect(h).not.toContain('class="shot-count"');
        expect(count(h, /\d+ shots?</g)).toBe(1);
        expect(h).toContain('data-shot-count');
    });
    it('non-embedded: h3 Shot List header unchanged (count there, not on the Directing line)', () => {
        const h = panel({});
        expect(h).toMatch(/<h3>Shot List<\/h3><span class="shot-count">0 shots<\/span>/);
        expect(h).not.toContain('data-shot-count');
    });
});
