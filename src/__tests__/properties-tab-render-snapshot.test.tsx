/* Evidence render (t_264f7b09): no browser is allowed (CDP 9400 is the owner's screen), so this
   renders the REAL Properties panel for a Keyframes shot AND an Image-to-Video shot, tab by tab,
   and writes a plain-text dump of exactly what each tab shows. Axon can eyeball it, and the
   assertions pin the t_264f7b09 rules on the live DOM. */
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import fs from 'node:fs';

vi.mock('@/components/vpb/ltx/muybridge-handle', () => ({
    showShotOnCanvas: vi.fn(),
    getMuybridgeReader: () => null,
    shotModelName: () => 'LTX 2 Fast',
}));

import { useSegments } from '@/stores/segment-store';
import SegmentSettings from '@/components/vpb/SegmentSettings';
import type { Segment } from '@/lib/segments';
import { saveProviderConfig } from '@/lib/providerStore';
import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';

const OUT = '/tmp/t_264f7b09-tabs.txt';

const shot = (over: Partial<Segment> = {}): Segment => ({
    id: 'seg-kf', timelineId: 'tl1', trackId: 'V1', start: 0, duration: 7,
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

/** A compact, readable projection of a tab pane: rows as `NAME  <tip>` + the values. */
function digest(pane: HTMLElement | null): string {
    if (!pane) return '(no pane)';
    const out: string[] = [];
    for (const el of pane.querySelectorAll<HTMLElement>('.dv-row, .seg-asset, .dv-sect__head, .dv-note, .seg-notice')) {
        if (el.classList.contains('dv-sect__head')) { out.push(`\n[ ${(el.textContent ?? '').trim()} ]`); continue; }
        if (el.classList.contains('dv-note')) { out.push(`NOTE(line): ${(el.textContent ?? '').trim()}`); continue; }
        if (el.classList.contains('seg-notice')) { out.push(`NOTICE: ${(el.textContent ?? '').trim()}`); continue; }
        if (el.classList.contains('seg-asset')) {
            const n = el.querySelector('.seg-asset__name') as HTMLElement | null;
            const role = el.querySelector('.seg-asset__role') as HTMLElement | null;
            const tip = n?.getAttribute('data-tip') ?? n?.getAttribute('title') ?? '';
            out.push(`  INPUT ${n?.textContent ?? ''}${el.classList.contains('is-off') ? ' (greyed)' : ''} · ${role?.textContent ?? ''}${tip ? `  ⟪hover: ${tip}⟫` : ''}`);
            continue;
        }
        const k = el.querySelector('.dv-row__k') as HTMLElement | null;
        const v = el.querySelector('.dv-row__v') as HTMLElement | null;
        const tip = k?.getAttribute('data-tip') ?? '';
        out.push(`  ${k?.textContent ?? ''}${el.classList.contains('is-off') ? ' (greyed)' : ''} = ${(v?.textContent ?? '').trim().slice(0, 60)}${tip ? `  ⟪hover: ${tip}⟫` : ''}`);
    }
    return out.join('\n');
}

async function render(seg: Segment) {
    useSegments.setState({ segments: [seg] } as never);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
        root.render(
            <EditorStoreProvider store={editorStore()}>
                <SegmentSettings segmentId={seg.id} />
            </EditorStoreProvider>,
        );
    });
    return host;
}

async function tab(host: HTMLElement, label: string) {
    const btn = [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find(b => (b.textContent ?? '').trim() === label)!;
    await act(async () => { btn.click(); });
    return host.querySelector<HTMLElement>('.seg-tabpane');
}

beforeEach(() => {
    document.body.innerHTML = '';
    saveProviderConfig({ falKey: 'test-key', openaiKey: 'test-key' } as never);
});

describe('t_264f7b09 — evidence dump of every tab', () => {
    it('renders a Keyframes shot and an Image-to-Video shot, tab by tab', async () => {
        const blocks: string[] = [];
        for (const [label, seg] of [['KEYFRAMES shot', shot()], ['IMAGE-TO-VIDEO shot', shot({ id: 'seg-i2v', job: 'image-to-video' })]] as const) {
            const host = await render(seg);
            const head = host.querySelector('.seg-settings__head') as HTMLElement;
            blocks.push(`══════ ${label} (${seg.job}) ══════`);
            blocks.push(`HEADER (shot name only): ${(head.textContent ?? '').trim()}`);
            for (const t of ['Inputs', 'Direction', 'Advanced', 'Tools']) {
                blocks.push(`\n── ${t} ──`);
                blocks.push(digest(await tab(host, t)));
            }
            blocks.push('');
            // The t_264f7b09 rules, on the live DOM:
            expect(head.textContent ?? '').not.toContain('Properties');
            expect(host.querySelectorAll('.dv-note--in').length).toBe(0);
        }
        fs.writeFileSync(OUT, blocks.join('\n') + '\n');
        expect(fs.readFileSync(OUT, 'utf8')).toContain('HEADER (shot name only):');
    });
});
