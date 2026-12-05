// @vitest-environment jsdom
/* Owner 2026-11-06 (plan-mockup.html): Settings → Save is grey (like Cancel) until something in the panel
   changed, orange after a change, grey again after undo. Plan tab: the orange "Save N%" / "Best value"
   words are plain text and still pick that size when clicked. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.hoisted(() => { process.env.NEXT_PUBLIC_PAYMENTS_OPEN = '1'; });

vi.mock('@/lib/auth', () => ({
    useAuth: () => ({ planKnown: true,
        user: { id: 'u1', email: 'a@b.c', user_metadata: {} },
        tier: 'free', proStorageGb: null, proStorageError: null,
        refreshTier: async () => 'free',
    }),
}));
vi.mock('@/lib/research-consent', async (orig) => ({
    ...(await orig<typeof import('@/lib/research-consent')>()),
    useResearchConsent: () => ({ on: false, busy: false, error: null, set: async () => {} }),
}));
vi.mock('@/components/settings/CloudStorageMeter', () => ({ default: () => null }));

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { settingsChanged, type SettingsSnapshot } from '@/components/SettingsPanel';
import PlanTab from '@/components/settings/PlanTab';
import { bestValueGb, yearlySavingPercent } from '@/lib/plans';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const snap = (over: Partial<SettingsSnapshot> = {}): SettingsSnapshot => ({
    profile: { city: '', state: '', department: '', audience: '', role: '' },
    logoPreview: null,
    providerConfig: { preferredCloud: 'openai' },
    ...over,
});

describe('Settings Save: grey until a change (settingsChanged)', () => {
    const opened = snap();
    it('grey on open (nothing changed, or not read yet)', () => {
        expect(settingsChanged(opened, snap())).toBe(false);
        expect(settingsChanged(null, snap({ logoPreview: 'data:x' }))).toBe(false);
    });
    it('orange after a profile, logo or provider-settings change', () => {
        expect(settingsChanged(opened, snap({ profile: { ...opened.profile, city: 'Sunblood' } }))).toBe(true);
        expect(settingsChanged(opened, snap({ logoPreview: 'data:image/png;base64,AA' }))).toBe(true);
        expect(settingsChanged(opened, snap({ providerConfig: { preferredCloud: 'openai', falKey: 'fal-1' } }))).toBe(true);
    });
    it('grey again after the change is undone (cleared field / removed key / any key order)', () => {
        expect(settingsChanged(opened, snap({ profile: { ...opened.profile, city: '' } }))).toBe(false);
        expect(settingsChanged(opened, snap({ providerConfig: { preferredCloud: 'openai', falKey: undefined } }))).toBe(false);
        const a = snap({ providerConfig: { preferredCloud: 'openai', falKey: 'k' } });
        const b = snap({ providerConfig: { falKey: 'k', preferredCloud: 'openai' } });
        expect(settingsChanged(a, b)).toBe(false);
    });
});

describe('Plan tab: the Save % / Best value words pick that size', () => {
    let host: HTMLDivElement;
    let root: Root;
    beforeEach(() => {
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        act(() => { root.render(React.createElement(PlanTab)); });
    });
    afterEach(() => { act(() => root.unmount()); host.remove(); });
    const q = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement;

    it('clicking "Save N%" under a size selects it (button follows)', () => {
        expect(q('plan-storage-value').textContent).toBe('10 GB');
        act(() => { q('plan-stop-save-50').click(); });
        expect(q('plan-storage-value').textContent).toBe('50 GB');
        expect(q('plan-upgrade').textContent).toBe('Choose 50 GB');
        expect(q('plan-big-save').textContent).toBe(`Save ${yearlySavingPercent(50)}%`);
    });
    it('clicking "Best value" selects the best-value size', () => {
        act(() => { q('plan-best-value').click(); });
        expect(q('plan-storage-value').textContent).toBe(`${bestValueGb()} GB`);
        expect(q('plan-upgrade').textContent).toBe(`Choose ${bestValueGb()} GB`);
    });
    it('labels are plain text spans (no pill class change needed) inside the size button', () => {
        const lbl = q('plan-stop-save-10');
        expect(lbl.tagName).toBe('SPAN');
        expect(lbl.closest('button')?.getAttribute('data-testid')).toBe('plan-storage-stop-10');
    });
});
