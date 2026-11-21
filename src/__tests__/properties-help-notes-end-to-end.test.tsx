/* ═══════════════════════════════════════════════════════════════
   t_264f7b09 (end to end) — the AD drives the shot's Properties, and every help sentence
   is a HOVER OVERLAY on its setting's name; the panel shows only names + values.

   SUPERSEDES the t_550fd851 end-to-end test (which asserted the notes were full-width LINES
   under their rows). Alejandro reversed that: "ALL explanation lines baked into the panel go
   away and become a hover overlay (tooltip on the setting's name)".

   This drives the REAL AD door the task names — `setShotSettings` from `ad-muybridge-tools.ts`
   — then renders the REAL panel (`SegmentSettings`) for that shot and asserts:
     1. the AD write landed on the shot it NAMED (by id, never position), and
     2. each quoted sentence is `data-tip` on its row's NAME (`.dv-row__k`), and NO `.dv-note`
        line survives anywhere.

   The live browser on CDP 9400 is off-limits per owner rule; the AD tool + real panel
   render is the sanctioned in-app equivalent.
   ═══════════════════════════════════════════════════════════════ */
// @vitest-environment jsdom

import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

/* The AD tool reads the shot from the segment store and writes it back there. */
vi.mock('@/components/vpb/ltx/muybridge-handle', () => ({
    showShotOnCanvas: vi.fn(),
    getMuybridgeReader: () => null,
    shotModelName: () => 'LTX 2 Fast',
}));

import { setShotSettings } from '@/lib/assistant-director/ad-muybridge-tools';
import { useSegments } from '@/stores/segment-store';
import SegmentSettings from '@/components/vpb/SegmentSettings';
import type { Segment } from '@/lib/segments';
import { saveProviderConfig } from '@/lib/providerStore';
import { initUserScope } from '@/lib/user-storage';

import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';

const shot = (over: Partial<Segment> = {}): Segment => ({
    id: 'seg-beat', timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5,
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

/* Render the REAL Properties panel for one shot and hand back the live DOM. */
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

/* Click a tab by its exact label so the rows behind it are on screen. */
async function pick(host: HTMLElement, label: string) {
    const btn = [...host.querySelectorAll<HTMLElement>('[role="tab"]')]
        .find((b) => (b.textContent ?? '').trim() === label);
    expect(btn, `no tab labelled "${label}"`).toBeTruthy();
    await act(async () => { btn!.click(); });
}

beforeEach(() => {
    document.body.innerHTML = '';
    // Real provider keys, so a sound-capable model is unlocked (the live key bag's door).
    // Nov 5 2026: keys are only saved for a signed-in account (c57401b0, keys never cross accounts on a
    // shared browser). Signed out, this save is refused, the shot has no ready model and every row below
    // reads 'Pick a model'. So sign a test user in first: the app is right, the test setup was stale.
    initUserScope('test-user-properties');
    saveProviderConfig({ falKey: 'test-key', openaiKey: 'test-key' } as never);
    useSegments.setState({ segments: [shot()] } as never);
});

describe('t_264f7b09 — AD drives Properties; help is a hover overlay on the name', () => {
    it('the AD writes the shot it NAMED (by id), and only that shot', async () => {
        useSegments.setState({ segments: [shot({ id: 'seg-a' }), shot({ id: 'seg-b' })] } as never);

        const res = await setShotSettings.run!({ segmentId: 'seg-b', sound: 'on' } as never);
        expect((res as { ok?: boolean }).ok).not.toBe(false);

        // Identity by id, never array position: seg-b changed, seg-a did not.
        const after = useSegments.getState().segments;
        expect(after.find((s) => s.id === 'seg-b')!.syncAudio).toBe(true);
        expect(after.find((s) => s.id === 'seg-a')!.syncAudio).toBeUndefined();
    });

    it('the quoted help sentences are data-tip overlays on their setting names', async () => {
        const host = await renderPanel('seg-beat');

        // Direction (Prompt rewrite, Prompt strength) + Advanced (Beat sync). Only ONE pane is
        // mounted at a time, so collect the name→tip map per tab.
        const tips = new Map<string, string>();
        for (const label of ['Direction', 'Advanced']) {
            await pick(host, label);
            for (const k of host.querySelectorAll<HTMLElement>('.dv-row__k[data-tip]')) {
                tips.set((k.textContent ?? '').trim(), k.getAttribute('data-tip') ?? '');
            }
        }
        for (const k of ['Prompt rewrite', 'Prompt strength', 'Beat sync']) {
            const tip = tips.get(k);
            expect(tip, `no overlay on "${k}"`).toBeTruthy();
            // a real sentence, not one word
            expect((tip ?? '').trim().split(/\s+/).length).toBeGreaterThan(3);
        }
        // the exact words the owner quoted
        expect(tips.get('Beat sync')).toContain('music beat');
        expect(tips.get('Prompt strength')).toContain('follows your words');
    });

    it('NO visible help line is left in any tab — the panel shows only names + values', async () => {
        const host = await renderPanel('seg-beat');
        for (const label of ['Inputs', 'Direction', 'Advanced', 'Tools']) {
            await pick(host, label);
            expect(host.querySelectorAll('.dv-note').length, `${label} still shows a note line`).toBe(0);
            // no row carries a native `title` bar either (that floated over the row above).
            expect(host.querySelectorAll('.dv-row[title]').length).toBe(0);
        }
        // The Tools tab's "Make the shot first" help rides the head as an overlay, not a line.
        await pick(host, 'Tools');
        expect(host.querySelector('.seg-settings__extras .dv-sect__head span.dv-tip')?.getAttribute('data-tip'))
            .toContain('Make the shot first');
    });

    it('the header is the shot NAME only — no "Properties" word, no job, no time, no ×', async () => {
        const host = await renderPanel('seg-beat');
        const head = host.querySelector('.seg-settings__head')!;
        expect(head.textContent ?? '').not.toContain('Properties');
        // t_1545ba5e: the name (`.segment-card__num`) is the WHOLE header.
        expect(head.querySelector('.segment-card__num')).toBeTruthy();
        expect(head.querySelector('.segment-card__k')).toBeNull();       // job gone
        expect(head.querySelector('.segment-card__range')).toBeNull();   // time gone
        expect(head.querySelector('.segment-card__flipbtn')).toBeNull(); // × gone
    });

    it('a greyed input row carries its "can\'t take" reason as an overlay on its NAME', async () => {
        const host = await renderPanel('seg-beat');
        await pick(host, 'Inputs');
        // Every greyed row's sentence lives on the name (never a `title` on the whole row).
        const off = [...host.querySelectorAll<HTMLElement>('.seg-asset.is-off .seg-asset__name[data-tip]')];
        expect(off.length).toBeGreaterThan(0);
        expect(host.querySelectorAll('.seg-asset.is-off[title]').length).toBe(0);
    });
});
