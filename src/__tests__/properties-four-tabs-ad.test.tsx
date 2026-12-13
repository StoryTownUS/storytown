/* ═══════════════════════════════════════════════════════════════
   t_fee640cf IN-APP PROOF — the AD drives a shot's Properties, and the REAL panel
   (SegmentSettings) shows FOUR tabs, each one showing only its own rows.

   the owner (v1.97): "Do: PROPERTY_TABS = Inputs/Direction/Advanced/Tools. Sound tab goes
   away. Advanced tab = today's Advanced fold + Bitrate, Beat sync (no Take length). Tools
   tab = the Change this shot grid with each tool's NAME next to its icon. Nothing shows
   under all tabs any more except the bottom Delete / Make it bar. Done = four tabs, each
   one shows only its own rows."

   The live browser on CDP 9400 is off-limits per the owner rule, so this drives the REAL AD
   door (`setShotSettings` from `ad-muybridge-tools.ts` — the tool the AD calls to change a
   shot exactly like its Properties panel) and renders the REAL panel for that shot, the same
   recipe as t_550fd851's end-to-end spec.
   ═══════════════════════════════════════════════════════════════ */
// @vitest-environment jsdom

import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

vi.mock('@/components/vpb/ltx/muybridge-handle', () => ({
    showShotOnCanvas: vi.fn(),
    getMuybridgeReader: () => null,
    shotModelName: () => 'LTX 2 Fast',
}));

import { setShotSettings } from '@/lib/assistant-director/ad-muybridge-tools';
import { useSegments } from '@/stores/segment-store';
import SegmentSettings from '@/components/vpb/SegmentSettings';
import { PROPERTY_TABS } from '@/components/vpb/muybridge-properties-panel';
import type { Segment } from '@/lib/segments';
import { saveProviderConfig } from '@/lib/providerStore';
import { initUserScope } from '@/lib/user-storage';

import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';

const shot = (over: Partial<Segment> = {}): Segment => ({
    id: 'seg-tabs', timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5,
    source: { kind: 'words' }, prompt: 'a dancer in neon rain', status: 'empty',
    job: 'text-to-video', modelPick: 'fal-ltx', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

function editorStore() {
    return createEditorStore(
        createInitialEditorState(
            { assets: [], bins: {}, timelines: [], activeTimelineId: null } as never,
            { ...DEFAULT_LAYOUT },
        ),
    );
}

async function renderPanel(segmentId: string): Promise<HTMLElement> {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
        root.render(
            <EditorStoreProvider store={editorStore()}>
                <SegmentSettings segmentId={segmentId} />
            </EditorStoreProvider>,
        );
    });
    return host;
}

/** Click a tab by its exact label and hand back the tab body that is on screen. */
async function pickTab(host: HTMLElement, label: string): Promise<HTMLElement> {
    const btn = [...host.querySelectorAll<HTMLElement>('[role="tab"]')]
        .find((b) => (b.textContent ?? '').trim() === label);
    expect(btn, `no tab labelled "${label}"`).toBeTruthy();
    await act(async () => { btn!.click(); });
    const pane = host.querySelector<HTMLElement>('.seg-tabpane');
    expect(pane, `tab "${label}" rendered no .seg-tabpane`).toBeTruthy();
    return pane!;
}

beforeEach(() => {
    document.body.innerHTML = '';
    // Nov 5 2026: keys are only saved for a signed-in account (c57401b0, keys never cross accounts on a
    // shared browser). Signed out, this save is refused, the shot has no ready model and every row below
    // reads 'Pick a model'. So sign a test user in first: the app is right, the test setup was stale.
    initUserScope('test-user-properties');
    saveProviderConfig({ falKey: 'test-key', openaiKey: 'test-key' } as never);
    useSegments.setState({ segments: [shot()] } as never);
});

describe('t_fee640cf — the AD writes a shot, and the panel shows the four tabs', () => {
    it('the AD sets the shot it NAMED (by id) and only that shot', async () => {
        useSegments.setState({ segments: [shot({ id: 'seg-a' }), shot({ id: 'seg-b' })] } as never);
        // `promptRewrite` is checked against the shot's OWN model (shotChoices) — the default-picked
        // model for this shot refuses a second value (its own choice list is a single entry), so use
        // the setting it does offer. Any write proves identity-by-id; the refusal path is its own test.
        const res = await setShotSettings.run!({ segmentId: 'seg-b', promptRewrite: 'off' } as never);
        expect((res as { ok?: boolean }).ok, JSON.stringify(res)).not.toBe(false);
        const after = useSegments.getState().segments;
        expect(after.find((s) => s.id === 'seg-b')!.promptRewrite).toBe('off');
        expect(after.find((s) => s.id === 'seg-a')!.promptRewrite).toBeUndefined();
    });

    it('refuses loudly (never a silent no-op) when the shot does not have that setting', async () => {
        const res = await setShotSettings.run!({ segmentId: 'seg-tabs', promptRewrite: 'high' } as never);
        expect((res as { ok?: boolean }).ok).toBe(false);
        expect(String((res as { message?: string }).message ?? '').length).toBeGreaterThan(10);
        expect(useSegments.getState().segments[0].promptRewrite).toBeUndefined();
    });

    it('the strip is exactly the four tabs, in order, and lands on Inputs', async () => {
        const host = await renderPanel('seg-tabs');
        const strip = [...host.querySelectorAll<HTMLElement>('[role="tab"]')].map((b) => (b.textContent ?? '').trim());
        expect(strip).toEqual([...PROPERTY_TABS]);
        expect(strip).toEqual(['Inputs', 'Direction', 'Advanced', 'Tools']);
        const on = host.querySelector('[role="tab"][aria-selected="true"]');
        expect((on?.textContent ?? '').trim()).toBe('Inputs');
    });

    it('Inputs shows the input rows and nothing from another tab', async () => {
        const host = await renderPanel('seg-tabs');
        const inputs = await pickTab(host, 'Inputs');
        expect(inputs.textContent).toContain('Source video');
        // Owner GO 2026-11-13: the Inputs tab OPENS with the card's own Model / Duration / Aspect ratio / Resolution
        // pickers (the SAME components — see properties-no-card-dupes.test.ts + shot-card-panel-round2-lock).
        expect(inputs.textContent).toContain('Model');
        expect(inputs.textContent).toContain('Aspect ratio');
        expect(inputs.textContent).toContain('Resolution');
        // Advanced / Tools rows must NOT be here.
        expect(inputs.textContent).not.toContain('Frame rate');
        expect(inputs.textContent).not.toContain('Beat sync');
        expect(inputs.textContent).not.toContain('Change this shot');
    });

    it('Direction owns the sound row; no Sound tab exists and none of its rows leak elsewhere', async () => {
        const host = await renderPanel('seg-tabs');
        const dir = await pickTab(host, 'Direction');
        expect(dir.textContent).toContain('Synced sound');
        expect(dir.textContent).not.toContain('Change this shot');
        expect(dir.textContent).not.toContain('Frame rate');
        // The old tab is really gone from the strip, not just renamed away.
        expect([...host.querySelectorAll('[role="tab"]')].map((b) => b.textContent)).not.toContain('Sound');
    });

    it('Advanced is the old two folds as PLAIN rows — fps/avoid/seed/LoRA/bitrate/beat sync, no Take length', async () => {
        const host = await renderPanel('seg-tabs');
        const adv = await pickTab(host, 'Advanced');
        for (const k of ['Frame rate', 'Avoid', 'Seed', 'Style LoRA', 'Bitrate', 'Beat sync']) {
            expect(adv.textContent, `Advanced is missing "${k}"`).toContain(k);
        }
        expect(adv.textContent).not.toContain('Take length');
        // No fold: the rows are plain `.dv-row`s in the pane, not behind a `.seg-fold`.
        expect(adv.querySelector('.seg-fold')).toBeNull();
        expect(adv.querySelectorAll('.dv-row').length).toBeGreaterThan(4);
    });

    it('Tools lists the CLIP_TOOLS video grid with each tool\'s NAME beside its icon', async () => {
        const host = await renderPanel('seg-tabs');
        const tools = await pickTab(host, 'Tools');
        expect(tools.textContent).toContain('Change this shot');
        const rows = [...tools.querySelectorAll<HTMLElement>('.seg-settings__tool')];
        // FINISH vs UPSCALE (2026-12-08): the MENU rows (GPU recipes are engines inside their tool); Finish… only shows
        // when the take's model has a finish — this unmade test shot has none.
        const { CLIP_MENU_TOOLS } = await import('@/lib/clip-tools');
        expect(rows).toHaveLength(CLIP_MENU_TOOLS.filter((t) => t.on === 'video' && t.id !== 'make-it-4k').length);
        // Every row has a visible name, and it is that tool's name (not blank, not the icon only).
        for (const r of rows) {
            const nm = r.querySelector('.seg-settings__tool-name');
            expect(nm, 'a tool row renders no name').toBeTruthy();
            expect((nm!.textContent ?? '').trim().length).toBeGreaterThan(1);
        }
        expect(tools.textContent).toContain('New Take');
    });

    it('only the footer (ONE Make it button) is global — it is outside every tab pane', async () => {
        // t_1545ba5e: the footer is ONE thin full-width "Make it" — the old status line and Delete
        // button are gone (deleting a shot stays on the card/timeline: the canvas Delete key and the
        // card's right-click take menu).
        const host = await renderPanel('seg-tabs');
        const foot = host.querySelector('.seg-settings__foot')!;
        expect(foot.textContent).toContain('Make it');
        expect(foot.textContent).not.toContain('Delete');
        expect(foot.textContent).not.toContain('Draft updated');
        // The make button is the ONLY action in the footer.
        const btns = [...foot.querySelectorAll('.segment-card__btn')];
        expect(btns).toHaveLength(1);
        expect(btns[0].classList.contains('segment-card__btn--go')).toBe(true);
        // The footer is a SIBLING of the body/pane, never inside the tab body.
        expect(foot.closest('.seg-tabpane')).toBeNull();
        expect(foot.closest('.seg-settings__body')).toBeNull();
    });
});
