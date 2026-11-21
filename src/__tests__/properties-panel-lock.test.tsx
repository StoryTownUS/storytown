// @vitest-environment jsdom
/* LOCK — PROPERTIES: one place, one way, for EVERY card (owner GO 2026-11-14, from his click-through of "AD Full Run").
   See LOCKS.md rows 2026-11-14.
     A. every registered card kind (canvas-node-types.ts), selected → Properties draws THAT card (its id + kind), never the
        card shown before; a double-click opens the bar. A new kind without a panel word / panel fails here (and in tsc).
     B. the shot's prompt box in Properties edits `seg.prompt` — the SAME field the AD reads (buildTimelineSnapshot).
     C. a sound shot: "Words to speak" box first; no Aspect ratio / Resolution in its panel or on any card back.
     D. failed newest take → the label names the take SHOWN and the try that failed (never "Take 5 — made with Aleph").
     E. the shot card's back: no "Properties" button, no editable control (only Make / Try saving again).
     F. ONE toggle: the Properties button + Shift+5 open/close the bar; select only follows, double-click opens. */
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()), showShotOnCanvas: vi.fn(), getMuybridgeReader: () => null,
}));

import { ReactFlow, ReactFlowProvider, type Node, type NodeProps } from '@xyflow/react';
import { nodeTypes } from '@/components/vpb/canvas-node-types';
import { CardPanelHost, panelFollow, PANEL_KIND_WORD } from '@/components/vpb/CardPanel';
import SegmentSettings from '@/components/vpb/SegmentSettings';
import { shownTakeLine, plainReason } from '@/components/vpb/TakeSettingsList';
import { useCardPanel, isPropertiesKey, PROPERTIES_KEY_LABEL } from '@/stores/card-panel-store';
import { useSegments } from '@/stores/segment-store';
import { buildTimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { saveProviderConfig } from '@/lib/providerStore';
import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';
import type { Segment } from '@/lib/segments';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const SRC = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(SRC, p), 'utf8');

const shot = (over: Partial<Segment> = {}): Segment => ({
    id: 'seg-a', timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5, source: { kind: 'words' }, prompt: 'rain on glass',
    status: 'empty', job: 'image-to-video', modelPick: 'fal-ltx', createdAt: 1, updatedAt: 1, mentions: [], ...over,
} as Segment);
const DATA: Record<string, Record<string, unknown>> = {
    cardNode: { shotIndex: 0, shotLabel: '1A', cssAspect: '16 / 9' },
    shotCard: { shotIndex: 0, shotLabel: '1A', cssAspect: '16 / 9' },
    importNode: { label: 'Café wide', mediaType: 'image' },
    segmentNode: { segmentId: 'seg-a' },
};
const editorStore = () => createEditorStore(createInitialEditorState({ assets: [], bins: {}, timelines: [], activeTimelineId: null } as never, { ...DEFAULT_LAYOUT }));

let host: HTMLDivElement | null = null; let root: Root | null = null; let slot: HTMLDivElement | null = null;
function mount(children: React.ReactNode) {
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(<EditorStoreProvider store={editorStore()}>{children}</EditorStoreProvider>); });
}
function mountCanvas(nodes: Node[]) {
    slot = document.createElement('div'); document.body.appendChild(slot);
    useCardPanel.setState({ slot, node: null });
    mount(
        <ReactFlowProvider>
            <div style={{ width: 1600, height: 1000 }}>
                <ReactFlow nodes={nodes} edges={[]} nodeTypes={nodeTypes as Record<string, React.ComponentType<NodeProps>>} />
            </div>
            <CardPanelHost />
        </ReactFlowProvider>,
    );
}
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); host = null; slot?.remove(); slot = null; useCardPanel.setState({ slot: null, node: null }); });
beforeAll(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterAll(() => { useSegments.setState({ segments: [], openId: null } as never); vi.restoreAllMocks(); });
beforeEach(() => {
    saveProviderConfig({ falKey: 'test-key', openaiKey: 'test-key' } as never);
    useSegments.setState({ segments: [shot(), shot({ id: 'seg-s', job: 'text-to-speech', prompt: 'I never thought I would see you again.' })], openId: null } as never);
});

const ALL_TYPES = Object.keys(nodeTypes);
const nodeOf = (type: string, i = 0): Node => ({ id: `n-${type}-${i}`, type, position: { x: i * 600, y: 0 }, data: { ...(DATA[type] ?? {}) } });

describe('A · every card kind: selected → ITS panel (id + kind), never the last one; double-click opens', () => {
    it('every registered kind has a panel word (a new kind without a panel fails)', () => {
        expect(ALL_TYPES.length).toBeGreaterThan(15);
        for (const t of ALL_TYPES) expect((PANEL_KIND_WORD as Record<string, string>)[t], `${t} has no Properties — add it to PANEL_KIND_WORD (CardPanel.tsx)`).toBeTruthy();
    });
    for (const type of ALL_TYPES.filter(t => t !== 'segmentNode')) {
        it(`${type}: the panel draws THIS card after another was shown`, () => {
            const prev = nodeOf('upscaleNode', 1); const me = nodeOf(type);
            mountCanvas([prev, me]);
            act(() => panelFollow([prev]));
            expect(slot!.querySelector('[data-panel-for]')?.getAttribute('data-panel-for')).toBe(prev.id);
            act(() => panelFollow([me]));
            const panels = slot!.querySelectorAll('[data-panel-for]');
            expect(panels.length).toBe(1);
            expect(panels[0].getAttribute('data-panel-for'), `${type} selected but the panel shows another card`).toBe(me.id);
            expect(panels[0].getAttribute('data-panel-kind')).toBe(type);
            expect(panels[0].textContent, `${type}'s panel says it has no Properties`).not.toMatch(/has no Properties yet/);
        });
    }
    it('segmentNode: select → that shot is the open one (SegmentSettings, marked with its card id); another kind clears it', () => {
        const before = useCardPanel.getState().openSeq;
        act(() => panelFollow([{ id: 'segment-seg-a', type: 'segmentNode', data: { segmentId: 'seg-a' } }]));
        expect(useSegments.getState().openId).toBe('seg-a');
        expect(useCardPanel.getState().openSeq, 'a single select must NOT open the bar').toBe(before);
        act(() => panelFollow([{ id: 'n-up', type: 'upscaleNode' }]));
        expect(useSegments.getState().openId, 'Upscale selected but the shot still owns the panel (owner bug 1)').toBeNull();
        expect(useCardPanel.getState().node).toEqual({ id: 'n-up', type: 'upscaleNode' });
        expect(read('components/vpb/SegmentSettings.tsx')).toContain('data-panel-for={`segment-${seg.id}`} data-panel-kind="segmentNode"');
    });
    it('double-click opens (openSeq bumps); none / many selected keeps what is shown', () => {
        const s0 = useCardPanel.getState().openSeq;
        act(() => panelFollow([{ id: 'n-g', type: 'gradeNode' }], true));
        expect(useCardPanel.getState().openSeq).toBe(s0 + 1);
        act(() => panelFollow([]));
        act(() => panelFollow([{ id: 'x', type: 'gradeNode' }, { id: 'y', type: 'upscaleNode' }]));
        expect(useCardPanel.getState().node?.id).toBe('n-g');
        const g = read('components/vpb/MuybridgeNodeGraph.tsx');
        expect(g).toContain('onSelectionChange={({ nodes: sel }) => panelFollow(sel)}');
        expect(g).toContain('onNodeDoubleClick={(_e, node) => panelFollow([node], true)}');
        expect(g).toContain('<CardPanelHost />');
        // the shot card no longer opens on select by itself, and its double-click reaches React Flow (never stopped)
        const card = read('components/vpb/SegmentCard.tsx');
        expect(card).not.toMatch(/if \(selected && seg && openId !== seg\.id\) open\(seg\.id\)/);
        expect(card).toContain('const toggle = () => setFlipped(f => !f);');
    });
});

async function renderSettings(segmentId: string): Promise<HTMLElement> {
    await act(async () => { mount(<SegmentSettings segmentId={segmentId} />); });
    return host!;
}

describe('B · the prompt box in Properties = the field the AD reads', () => {
    it('PROMPT FIRST, and typing in it changes seg.prompt, which the AD timeline read returns', async () => {
        const el = await renderSettings('seg-a');
        const box = el.querySelector<HTMLTextAreaElement>('[data-shot-prompt] textarea')!;
        expect(box, 'no prompt box in the panel').toBeTruthy();
        expect(box.getAttribute('aria-label')).toBe('Prompt');
        // first thing after the header: before the tabs
        const order = [...el.querySelectorAll('[data-shot-prompt], .seg-tabs')].map(n => (n as HTMLElement).className);
        expect(order[0]).toBe('seg-prompt');
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'the rider turns at the gate');
            box.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(useSegments.getState().segments.find(s => s.id === 'seg-a')!.prompt).toBe('the rider turns at the gate');
        const snap = buildTimelineSnapshot({ editorModel: { timelines: [{ id: 'tl1', name: 'T', tracks: [], clips: [] }], assets: [] }, session: { transport: { timelineInOutMap: {}, currentTime: 0 } } } as never,
            useSegments.getState().segments, { activeTimelineId: 'tl1' });
        expect(snap.segments.find(s => s.id === 'seg-a')!.prompt).toBe('the rider turns at the gate');
    });
});

describe('C · a sound shot: words first, no picture settings anywhere', () => {
    it('panel: "Words to speak" box, no Aspect ratio / Resolution', async () => {
        const el = await renderSettings('seg-s');
        expect(el.querySelector('[data-shot-prompt] textarea')?.getAttribute('aria-label')).toBe('Words to speak');
        expect(el.textContent).not.toMatch(/Aspect ratio|Resolution/);
        expect(el.textContent).not.toMatch(/Script to speak/);   // the old row with no box
    });
    it('card back: no shape / size setting for any shot (sound included)', () => {
        const card = read('components/vpb/SegmentCard.tsx');
        const back = card.slice(card.indexOf('const back = ('), card.indexOf('const media = ('));
        expect(back).not.toMatch(/Aspect ratio|Resolution|AspectPicker|ResolutionPicker/);
    });
});

describe('D · honest take label', () => {
    it('newest try failed → names the take SHOWN and the failed one, with the plain reason', () => {
        const line = shownTakeLine({ count: 4, active: 3, model: 'Aleph 2.0' }, { engine: 'Seedance 2.5', reason: 'Seedance 2.5 failed: the content filter refused this prompt' });
        expect(line).toBe('Showing Take 4 (Aleph 2.0) · Take 5 (Seedance 2.5) didn’t work: the content filter refused this prompt');
        expect(line).not.toMatch(/Take 5 — made with/);
        expect(shownTakeLine({ count: 2, active: 1, model: 'Kling 3' }, null)).toBe('Showing Take 2 (Kling 3)');
        expect(shownTakeLine(null, { reason: '' })).toBe('Didn’t work: the engine gave no reason');
        expect(plainReason('Kling · fal.ai failed: timeout')).toBe('timeout');
    });
    it('the card back, its header and the panel all use it', () => {
        const card = read('components/vpb/SegmentCard.tsx');
        expect(card).toContain('useShownTake(seg, plan?.chosen)');
        expect(card).toContain('data-take-line=""');
        expect(card).toMatch(/seg\.status === 'failed' && takes \? `Take \$\{takes\.count \+ 1\} didn\\u2019t work`/);
        expect(card).not.toContain('takeNumber=');   // the old "Take N — made with" title
        expect(read('components/vpb/SegmentSettings.tsx')).toContain('const { takes, line: takeLine } = useShownTake(seg, plan?.chosen);');
    });
});

describe('E · card backs: a read-only summary', () => {
    it('no "Properties" button and no editable control on the shot card back', () => {
        const card = read('components/vpb/SegmentCard.tsx');
        const back = card.slice(card.indexOf('const back = ('), card.indexOf('const media = ('));
        expect(back).not.toMatch(/>Properties</);
        expect(back).not.toMatch(/<textarea|<input|<select|<StSelect|<CardPicker|Picker\b|<ModelMenu/);
        expect(back).toContain('{makeLabel}');   // Make / New take stays where it was
    });
});

describe('F · ONE toggle: the Properties button + Shift+5', () => {
    it('Shift+5 is the key (free in the keymap), shown in the button title', () => {
        expect(PROPERTIES_KEY_LABEL).toBe('Shift+5');
        expect(isPropertiesKey({ shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, code: 'Digit5' })).toBe(true);
        expect(isPropertiesKey({ shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, code: 'Digit5' })).toBe(false);
        expect(isPropertiesKey({ shiftKey: true, ctrlKey: true, metaKey: false, altKey: false, code: 'Digit5' })).toBe(false);
        const keymap = read('vendor/ltx-editor/frontend/lib/keyboard-shortcuts.ts');
        // Avid's plain `5` = play — the matcher needs Shift to match too (`!!combo.shift !== e.shiftKey`), so Shift+5 is free.
        expect(keymap).not.toMatch(/k\('5', \{[^}]*shift: true|k\('%'/);
        expect(keymap).toContain('if (!!combo.shift !== e.shiftKey) return false');
        const tl = read('vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx');
        expect(tl).toContain("title={showPropertiesPanel ? 'Hide Properties (Shift+5)' : 'Show Properties (Shift+5)'}");
        expect(tl).toMatch(/onClick=\{\(\) => setShowPropertiesPanel\(v => !v\)\}/);
    });
    it('the editor toggles on Shift+5, opens on an "open" ask, and the bar lets Shift+5 through', () => {
        const ve = read('vendor/ltx-editor/frontend/views/VideoEditor.tsx');
        expect(ve).toMatch(/if \(!isPropertiesKey\(e\)\) return[\s\S]{0,300}actions\.setShowPropertiesPanel\(!showPropertiesPanel\)/);
        expect(ve).toContain('if (centerContent && panelOpenSeq) actions.setShowPropertiesPanel(true)');
        expect(ve).not.toMatch(/if \(centerContent && openSegmentId && openSegmentExists\) actions\.setShowPropertiesPanel\(true\)/);
        expect(read('vendor/ltx-editor/frontend/views/editor/PropertiesBar.tsx')).toContain('!isPropertiesKey(e)) e.stopPropagation()');
    });
});
