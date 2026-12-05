// @vitest-environment jsdom
// LoRA MENU IN FRONT (owner 2026-11-20): Settings → Training "+ New LoRA" opened "What do you want to train?" BEHIND the
// Settings window. Now it closes Settings (like the tab's other links) and the menu opens on the page via TrainKindHost
// (the askConfirm / confirm-host pattern), at confirm-host's z — above Settings' --z-system.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ tier: 'pro', proStorageGb: 10, planKnown: true }) }));

import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useProjectStore } from '@/stores/project-store';
import TrainingTab from '@/components/settings/TrainingTab';
import { TrainKindHost } from '@/components/bible/TrainKindHost';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
beforeEach(() => {
    if (root) act(() => root!.unmount());
    document.body.innerHTML = '';
    useProjectStore.setState({ project: { id: 'p1', name: 'Klotho', bibleEntities: [], scenes: [], shotRows: [], binAssets: [] } as never });
});

/** The (pipeline) layout, cut down: Settings only while showSettings; the host always. */
function Page() {
    const open = usePipelineUIStore((s) => s.showSettings);
    return <>{open && <div className="stw-backdrop"><TrainingTab /></div>}<TrainKindHost /></>;
}

describe('Settings → Training "+ New LoRA"', () => {
    it('closes Settings and shows the menu on the page', () => {
        usePipelineUIStore.getState().setShowSettings(true);
        const box = document.body.appendChild(document.createElement('div'));
        root = createRoot(box);
        act(() => root!.render(<Page />));
        expect(document.body.textContent).toContain('Train a LoRA for this project. Actors train from their card in the Story Bible.');
        expect(document.body.textContent).toContain('No LoRAs yet.');
        act(() => (document.querySelector('[data-lora-add]') as HTMLElement).click());
        expect(usePipelineUIStore.getState().showSettings).toBe(false);
        expect(document.querySelector('[data-testid="training-settings"]')).toBeNull();
        expect(document.querySelector('[data-train-menu]')).toBeTruthy();
        expect(document.querySelectorAll('[data-train-kind-next]')).toHaveLength(2); // Voice / Sound + Control
    });
    it('the menu sits above the Settings window (z higher than --z-system), both doors', () => {
        const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
        const system = Number(/--z-system:\s*(\d+)/.exec(css)![1]);
        for (const f of ['src/components/bible/TrainKindHost.tsx', 'src/components/bible/ProjectLorasPanel.tsx']) {
            const z = Number(/<DialogContent className="(?:[a-z-]+ )*z-\[(\d+)\]/.exec(readFileSync(join(process.cwd(), f), 'utf8'))![1]);
            expect(z, f).toBeGreaterThan(system);
        }
    });
});
