// @vitest-environment jsdom
/* t_ae17bfe7 — the red "2 Issues" badge: React Flow error 008
   "couldn't create edge for source handle id 'image-out'".

   CAUSE: the canvas auto-wire effect (MuybridgeNodeGraph.tsx ~:1124) creates the picture
   card AND its `image-out → pictures` edge in ONE pass, from a picture key with
   `imageUrl: null`. But `MuybridgeImportNode` rendered ALL of its <Handle>s only when
   `showMedia = imageUrl && !imgError` — so the edge pointed at a port that didn't exist
   yet, and a FAILED thumb (handleImgError → imageUrl null) left the card portless forever.

   FIX: the import card ALWAYS renders its handles, whatever the media state, and shows a
   placeholder body while loading/failed. The graph stays the source of truth — edge
   creation is never delayed.

   This is a REAL jsdom render of the actual `MuybridgeImportNode` inside a ReactFlowProvider
   (React Flow's <Handle> needs the store context), so it fails if the `{showMedia && …}`
   wrapper ever comes back around the handle block. */

import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlowProvider } from '@xyflow/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import MuybridgeImportNode from '../components/vpb/MuybridgeImportNode';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SOURCE = readFileSync(resolve(__dirname, '../components/vpb/MuybridgeImportNode.tsx'), 'utf8');

let host: HTMLElement;
let root: Root | null = null;

function mount(data: Record<string, unknown>) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
        root!.render(
            <ReactFlowProvider>
                {/* NodeProps shape the real canvas passes: id + data (type/position/etc. unused by the card). */}
                <MuybridgeImportNode id="auto-pic-seg-1-first" data={data as never}
                    type="importNode" selected={false} zIndex={0} isConnectable
                    dragging={false} draggable positionAbsoluteX={0} positionAbsoluteY={0} />
            </ReactFlowProvider>,
        );
    });
    return host;
}

/** The card's OWN output port ids found in the rendered DOM, as React Flow marks them. */
function renderedHandleIds(el: HTMLElement): string[] {
    return Array.from(el.querySelectorAll('.react-flow__handle'))
        .map(h => h.getAttribute('data-handleid') ?? h.getAttribute('data-handle-id') ?? '')
        .filter(Boolean);
}

afterEach(() => {
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
});

describe('MuybridgeImportNode — ports exist from mount (t_ae17bfe7)', () => {
    it('imageUrl null (the auto-wire birth state) still renders the image-out port', () => {
        const el = mount({ label: 'Picture', mediaKey: 'shot-img:abc', imageUrl: null });
        expect(renderedHandleIds(el)).toContain('image-out');
    });

    it('a FAILED thumb (real <img> onError → imageUrl cleared) still renders image-out', () => {
        // Start with a display URL so the card paints a real <img>, then fire its onError —
        // the card's own handler sets imgError=true and clears imageUrl (handleImgError).
        const el = mount({ label: 'Picture', mediaKey: 'shot-img:abc', imageUrl: 'blob:gone' });
        const img = el.querySelector('img.muybridge-import-card__media');
        expect(img).not.toBeNull();
        act(() => { img!.dispatchEvent(new Event('error', { bubbles: false })); });
        expect(renderedHandleIds(el)).toContain('image-out');
        // …and the body is the loud placeholder, not the empty "drop media" prompt.
        expect(el.textContent).toContain('Media in the Bin');
    });

    it('a complete, media-less card exposes the whole port set the wiring pass expects', () => {
        const el = mount({ label: 'Picture', mediaKey: 'shot-img:abc', imageUrl: null });
        const ids = renderedHandleIds(el);
        for (const id of ['image-out', 'image-in', 'sequence-in', 'sequence-out', 'in', 'out', 'prompt-in', 'frame-in']) {
            expect(ids, `port ${id} must exist even with no media`).toContain(id);
        }
    });
});

describe('MuybridgeImportNode — source contract: the handle block is NOT gated on showMedia', () => {
    it('no `{showMedia && (` wraps the Handle block', () => {
        // The bug's exact shape: the handle <> block sat inside `{showMedia && (`.
        expect(SOURCE).not.toMatch(/\{showMedia\s*&&\s*\(\s*<>/);
    });

    it('renders a loud placeholder while a mediaKey is held but no thumb resolved', () => {
        // The card must never show the empty "drop media" prompt over media that exists in the Bin.
        expect(SOURCE).toContain('Loading media…');
        expect(SOURCE).toContain('Media in the Bin');
    });
});
