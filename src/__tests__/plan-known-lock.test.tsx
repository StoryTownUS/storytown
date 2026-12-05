// @vitest-environment jsdom
// LOCK (owner 2026-11-29): the plan not read yet = WAITING, never Free. A Pro user on slow internet must never see
// "part of the Pro plan — open Settings → Plan to upgrade" or lose a paid button while the tier read is in flight.
// A failed read is said plainly ("Couldn't read your plan"), never a silent Free.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

let auth: Record<string, unknown> = {};
vi.mock('@/lib/auth', () => ({ useAuth: () => auth }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('entity=e1&kind=actor'), useRouter: () => ({ push: () => {} }) }));
vi.mock('@/lib/training/training-storage', () => ({ clipPreviewUrl: vi.fn(async () => '') }));

import TrainingStudio from '@/components/training/TrainingStudio';
import { TrainActorLine } from '@/components/bible/TrainActorLine';
import { useProjectStore } from '@/stores/project-store';
import { useTrainingStore } from '@/stores/training-store';
import { PAGE_LOADER_DELAY_MS, resetPageLoader } from '@/components/ui/page-loader';
import { PLAN_READ_ERROR_LINE } from '@/lib/plans';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let el: HTMLDivElement;
beforeEach(() => {
    vi.useFakeTimers();
    resetPageLoader();
    el = document.createElement('div');
    document.body.appendChild(el);
    root = createRoot(el);
    useProjectStore.setState({ isHydrated: true, project: { id: 'p1', name: 'Objetos', bibleEntities: [{ id: 'e1', type: 'character', name: 'Ana', description: '' }] } as never });
    useTrainingStore.setState({ target: null, job: null, clips: [] });
});
afterEach(() => { act(() => root.unmount()); el.remove(); vi.useRealTimers(); });

describe('plan not known yet = waiting, never Free', () => {
    it('Training Studio: the horse, no "Pro plan" upsell', () => {
        auth = { user: { id: 'u1' }, tier: 'free', proStorageGb: null, planKnown: false, tierError: null };
        act(() => root.render(<TrainingStudio />));
        act(() => { vi.advanceTimersByTime(PAGE_LOADER_DELAY_MS); });
        expect(el.textContent).not.toContain('Pro plan');
        expect(el.querySelector('[data-page-loader]')).not.toBeNull();
    });
    it('Training Studio: project still loading = the horse, not "not in the open project"', () => {
        auth = { user: { id: 'u1' }, tier: 'pro', proStorageGb: 10, planKnown: true, tierError: null };
        useProjectStore.setState({ isHydrated: false, project: null } as never);
        act(() => root.render(<TrainingStudio />));
        act(() => { vi.advanceTimersByTime(PAGE_LOADER_DELAY_MS); });
        expect(el.textContent).not.toContain('not in the open project');
        expect(el.querySelector('[data-page-loader]')).not.toBeNull();
    });
    it('Train this actor: the loading line, not the greyed "· Pro" button', () => {
        auth = { user: { id: 'u1' }, tier: 'free', proStorageGb: null, planKnown: false, tierError: null };
        act(() => root.render(<TrainActorLine type="character" entityId="e1" />));
        expect(el.textContent).not.toContain('· Pro');
        expect(el.querySelector('[data-loading-line]')).not.toBeNull();
    });
    it('a failed read is said plainly, never the upgrade line', () => {
        auth = { user: { id: 'u1' }, tier: 'free', proStorageGb: null, planKnown: true, tierError: 'Failed to fetch' };
        act(() => root.render(<TrainingStudio />));
        expect(el.textContent).toContain("Couldn't read your plan");
        expect(el.textContent).not.toContain('Pro plan');
        act(() => root.render(<TrainActorLine type="character" entityId="e1" />));
        expect(el.textContent).toContain(PLAN_READ_ERROR_LINE);
    });
});
