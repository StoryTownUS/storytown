/* ═══════════════════════════════════════════════════════════════
   t_1545ba5e — the Properties panel chrome, the owner's notes (2026-10-24):
     1. HEADER = the shot's NAME only. No job ('KEYFRAMES TO VIDEO'), no time range.
     2. NO close × in the header (the panel is a fixed docked drawer).
     3. FOOTER: no 'Draft updated.' status line, no 'Delete' button.
     4. 'Make it' = ONE thin, FULL-WIDTH button; the model-name sub-line is gone.
        The states stay: Make it / New take / Making… / disabled with reason on hover.

   No browser is allowed (CDP 9400 is the owner's screen), so this renders the REAL
   SegmentSettings panel in jsdom and asserts the live DOM, plus a source+CSS shape pass.
   ═══════════════════════════════════════════════════════════════ */
// @vitest-environment jsdom

import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('@/components/vpb/ltx/muybridge-handle', () => ({
    showShotOnCanvas: vi.fn(),
    getMuybridgeReader: () => null,
    shotModelName: () => 'LTX 2 Fast',
    removeShot: vi.fn(),
    pickShotJobFor: vi.fn(),
}));

import { useSegments } from '@/stores/segment-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import SegmentSettings from '@/components/vpb/SegmentSettings';
import type { Segment } from '@/lib/segments';
import { saveProviderConfig } from '@/lib/providerStore';
import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';

const ROOT = path.resolve(__dirname, '..');
const TSX = fs.readFileSync(path.join(ROOT, 'components/vpb/SegmentSettings.tsx'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'components/vpb/segment-card.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');

const shot = (over: Partial<Segment> = {}): Segment => ({
    id: 'seg-name', timelineId: 'tl1', trackId: 'V1', start: 7.5, duration: 8,
    source: { kind: 'words' }, prompt: 'a dancer in neon rain', status: 'empty',
    job: 'keyframes', modelPick: 'fal-ltx', createdAt: 1, updatedAt: 1,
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

beforeEach(() => {
    document.body.innerHTML = '';
    saveProviderConfig({ falKey: 'test-key', openaiKey: 'test-key' } as never);
});

describe('t_1545ba5e — header = shot name only, no ×, one thin Make it', () => {
    it('HEADER shows only the shot name (the wired label) — never the job or the time', async () => {
        useSegments.setState({ segments: [shot()] } as never);
        // The shot's own NAME comes from the canvas wiring pass (e.g. "1DT1"); the card header reads
        // the SAME `wired.label ?? wired.number` source.
        useSegmentWired.setState({ byId: { 'seg-name': { label: '1DT1', number: 'E' } } } as never);

        const host = await renderPanel('seg-name');
        const head = host.querySelector('.seg-settings__head') as HTMLElement;

        expect((head.querySelector('.segment-card__num')?.textContent ?? '').trim()).toBe('1DT1');
        // The job ('KEYFRAMES TO VIDEO') and the time ('0:07.5 – 0:15.5 · 8.0 s') are GONE.
        expect(head.textContent ?? '').not.toContain('KEYFRAMES');
        expect(head.textContent ?? '').not.toContain('TO VIDEO');
        expect(head.textContent ?? '').not.toMatch(/\d+:\d\d/);
        // No close × either.
        expect(head.querySelector('.segment-card__flipbtn')).toBeNull();
        expect(head.textContent ?? '').not.toContain('×');
    });

    it('the shot NAME falls back to its LETTER when it has no label (never a blank header)', async () => {
        useSegments.setState({ segments: [shot()] } as never);
        useSegmentWired.setState({ byId: { 'seg-name': { number: 'E' } } } as never);
        const host = await renderPanel('seg-name');
        expect((host.querySelector('.seg-settings__head .segment-card__num')?.textContent ?? '').trim()).toBe('E');
    });

    it('FOOTER is ONE thin full-width Make it — no status line, no Delete, no model sub-line', async () => {
        useSegments.setState({ segments: [shot()] } as never);
        useSegmentWired.setState({ byId: {} } as never);
        const host = await renderPanel('seg-name');
        const foot = host.querySelector('.seg-settings__foot') as HTMLElement;

        expect(foot).toBeTruthy();
        expect(foot.textContent ?? '').not.toContain('Draft updated');
        expect(foot.textContent ?? '').not.toContain('Delete');
        // Model sub-line is gone — no `.seg-settings__make-model` node anywhere.
        expect(host.querySelector('.seg-settings__make-model')).toBeNull();
        // ONE button, the go button, and it carries the verb.
        const btns = [...foot.querySelectorAll('.segment-card__btn')];
        expect(btns).toHaveLength(1);
        expect(btns[0].classList.contains('segment-card__btn--go')).toBe(true);
        expect((foot.querySelector('.seg-settings__make-verb')?.textContent ?? '').trim().length)
            .toBeGreaterThan(0);
    });

    it('the make button stays DISABLED with the reason on hover when the job is not connected', async () => {
        // 'retake' is not in CONNECTED_JOBS → `connected` false → disabled + title reason.
        useSegments.setState({ segments: [shot({ job: 'retake' })] } as never);
        const host = await renderPanel('seg-name');
        const go = host.querySelector('.seg-settings__foot .segment-card__btn--go') as HTMLButtonElement;
        expect(go.disabled).toBe(true);
        expect(go.getAttribute('title') ?? '').toContain('Not connected yet');
        expect((go.querySelector('.seg-settings__make-verb')?.textContent ?? '')).toContain('Not connected yet');
    });

    it('source: no Delete/status/close/× remains in the panel body or footer', () => {
        expect(TSX).not.toContain('removeShot');
        expect(TSX).not.toContain('Draft updated');
        expect(TSX).not.toContain('seg-settings__status');
        expect(TSX).not.toContain('seg-settings__make-model');
        expect(TSX).not.toContain('className="segment-card__flipbtn"');
        expect(TSX).not.toContain('open(null)');
    });

    it('CSS: the make button is full-width and low; the dead footer/header rules are gone', () => {
        // The LAST `.seg-settings__foot .segment-card__btn--go` rule wins (an earlier !important rule
        // only recolours the border). Full-width + low is what "one thin full-width button" needs.
        const rules = [...CSS.matchAll(/\.seg-settings__foot\s+\.segment-card__btn--go[^{]*\{([^}]*)\}/g)];
        const goRoot = rules.length ? rules[rules.length - 1][1] : '';
        expect(goRoot).toMatch(/width\s*:\s*100%/);
        expect(goRoot).toMatch(/flex\s*:\s*1/);
        expect(goRoot).toMatch(/height\s*:\s*28px/);
        expect(CSS).not.toMatch(/\.seg-settings__make-model\s*\{/);
        expect(CSS).not.toMatch(/\.seg-settings__status\s*\{/);
        expect(CSS).not.toMatch(/\.seg-settings__head\s+\.segment-card__flipbtn\s*\{/);
    });

    it('Delete stays reachable elsewhere: the canvas Delete key calls the ONE removeShot door', () => {
        // The panel Delete is gone, but deleting a shot stays on the canvas/timeline. The editor
        // keyboard (Delete/Backspace → deleteTimelineItems → removeShot; Ctrl+Z → timeline-undo's
        // undoTimelineEdit → deleteSegmentsById, AD-DOOR-2 lifted it out so the AD's undoEdit shares it)
        // and the card's right-click menu (TrackRulerMenu "Delete shot" → removeShot) both still exist.
        const keyboard = fs.readFileSync(
            path.join(ROOT, 'vendor/ltx-editor/frontend/views/editor/useEditorKeyboard.ts'), 'utf8');
        expect(keyboard).toContain('undoTimelineEdit');
        const undoFile = fs.readFileSync(
            path.join(ROOT, 'vendor/ltx-editor/frontend/views/editor/timeline-undo.ts'), 'utf8');
        expect(undoFile).toContain('deleteSegmentsById');
        const ruler = fs.readFileSync(
            path.join(ROOT, 'vendor/ltx-editor/frontend/views/editor/TrackRulerMenu.tsx'), 'utf8');
        expect(ruler).toContain('Delete shot');
        expect(ruler).toContain('removeShot(');
    });
});
