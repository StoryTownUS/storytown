/* Evidence dump for t_1545ba5e (the owner's Properties-panel chrome notes, 2026-10-24).
   No browser is allowed (CDP 9400 is the owner's screen), so this renders the REAL panel for a
   KEYFRAMES shot AND an IMAGE-TO-VIDEO shot and writes exactly what the header + footer show.
   Axon eyeballs the file; the assertions pin the t_1545ba5e rules on the live DOM. */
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

const OUT = '/tmp/t_1545ba5e-panel-chrome.txt';

const shot = (over: Partial<Segment> = {}): Segment => ({
    id: 'seg-kf', timelineId: 'tl1', trackId: 'V1', start: 7.5, duration: 8,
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

beforeEach(() => {
    document.body.innerHTML = '';
    saveProviderConfig({ falKey: 'test-key', openaiKey: 'test-key' } as never);
    // The shot's NAME comes from the canvas wiring pass — set it so the header shows a real label.
    useSegmentWired.setState({ byId: {} } as never);
});

describe('t_1545ba5e — panel chrome dump (header name only, one thin Make it)', () => {
    it('renders a Keyframes shot and an Image-to-Video shot', async () => {
        const blocks: string[] = [];
        const segs: Array<[string, Segment, string]> = [
            ['KEYFRAMES shot', shot(), '1DT1'],
            ['IMAGE-TO-VIDEO shot', shot({ id: 'seg-i2v', job: 'image-to-video' }), 'E'],
        ];
        for (const [label, seg, name] of segs) {
            useSegmentWired.setState({ byId: { [seg.id]: { label: name } } } as never);
            const host = await render(seg);
            const head = host.querySelector('.seg-settings__head') as HTMLElement;
            const foot = host.querySelector('.seg-settings__foot') as HTMLElement;
            const go = foot.querySelector('.segment-card__btn--go') as HTMLButtonElement;

            blocks.push(`══════ ${label} (${seg.job}) ══════`);
            blocks.push(`HEADER : "${(head.textContent ?? '').trim()}"  (shot NAME only)`);
            blocks.push(`  has job span (.segment-card__k)   : ${!!head.querySelector('.segment-card__k')}`);
            blocks.push(`  has time range (.segment-card__range): ${!!head.querySelector('.segment-card__range')}`);
            blocks.push(`  has close × (.segment-card__flipbtn): ${!!head.querySelector('.segment-card__flipbtn')}`);
            blocks.push(`FOOTER : "${(foot.textContent ?? '').trim()}"`);
            blocks.push(`  buttons in footer                : ${foot.querySelectorAll('.segment-card__btn').length}`);
            blocks.push(`  make verb                        : "${(go.querySelector('.seg-settings__make-verb')?.textContent ?? '').trim()}"`);
            blocks.push(`  disabled                         : ${go.disabled}`);
            blocks.push(`  hover reason (title)             : "${go.getAttribute('title') ?? ''}"`);
            blocks.push(`  model sub-line present           : ${!!foot.querySelector('.seg-settings__make-model')}`);
            blocks.push(`  'Draft updated' present           : ${(foot.textContent ?? '').includes('Draft updated')}`);
            blocks.push(`  'Delete' present                  : ${(foot.textContent ?? '').includes('Delete')}`);
            blocks.push('');

            // The t_1545ba5e rules, on the live DOM:
            // Owner 2026-11-13: the header reads "Shot <name>" (never a lone letter) — the kind word + the name.
            expect((head.textContent ?? '').trim()).toBe(`Shot ${name}`);
            expect(head.querySelector('.segment-card__k')).toBeNull();
            expect(head.querySelector('.segment-card__range')).toBeNull();
            expect(head.querySelector('.segment-card__flipbtn')).toBeNull();
            expect(foot.querySelectorAll('.segment-card__btn')).toHaveLength(1);
            expect(foot.querySelector('.seg-settings__make-model')).toBeNull();
            expect(foot.textContent ?? '').not.toContain('Delete');
        }
        fs.writeFileSync(OUT, blocks.join('\n') + '\n');
        expect(fs.readFileSync(OUT, 'utf8')).toContain('HEADER :');
    });
});
