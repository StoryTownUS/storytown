// @vitest-environment jsdom
/**
 * personal-first-launch (2026-11-21): a brand-new browser lands on /develop?tab=write with no project.
 * The route wrapper seeds 'Untitled' (same path signed-in SaaS users take — page.tsx sends both here),
 * but ScreenplayEditor's mount effect runs first (child before parent) and used to log
 * "No project found … routing or lifecycle bug" from a stale snapshot. One project, no error.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams('tab=write'),
  usePathname: () => '/develop',
}));

let root: Root | null = null;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { act(() => root?.unmount()); root = null; });

describe('first launch on the Writer\'s Room with an empty browser', () => {
  it('seeds one project and logs no "No project found" error', async () => {
    localStorage.clear();
    const errors: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a.map(String).join(' ')); });
    const { useProjectStore } = await import('@/stores/project-store');
    const { default: DevelopPage } = await import('@/app/(pipeline)/develop/page');
    expect(useProjectStore.getState().project).toBeNull();
    const host = document.createElement('div');
    document.body.appendChild(host);
    await act(async () => { root = createRoot(host); root.render(<DevelopPage />); });
    await act(async () => { await new Promise(r => setTimeout(r, 500)); }); // editor's async IDB lookup
    expect(useProjectStore.getState().project?.id).toBeTruthy();
    spy.mockRestore();
    expect(errors.filter(e => e.includes('No project found'))).toEqual([]);
  }, 30000);
});
