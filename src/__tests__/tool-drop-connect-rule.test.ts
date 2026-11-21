/* TOOLS-B5 — the ONE rule for a wire dropped on a tool card's input (muybridge-connect.ts).
   Pure: no React, no canvas. The canvas, the zones' greyed state and the cable colour all read
   these functions, so their answers are pinned here. */
import { describe, it, expect } from 'vitest';
import {
    resolveToolInputConnection, resolveToolDrop, toolSourceHandle, toolInputKindOf, isToolInputHandle,
    inputList, MERGE_HANDLES, MATTE_HANDLES, FINISH_HANDLES, CONNECT_HUB_OUT, type ConnectNodeKind,
} from '../components/vpb/muybridge-connect';
import { cableMetal, dressEdge, CLIP_CABLE_COLOR, MATTE_CABLE_COLOR } from '../components/vpb/muybridge-edges';
import { GOLD } from '../components/vpb/cascade-palette';

const req = (sourceKind: ConnectNodeKind, targetHandle: string, sourceHandle: string | null = CONNECT_HUB_OUT) => ({
    sourceNodeId: 'src', targetNodeId: 'tool', sourceKind, sourceHandle, targetHandle,
});

describe('resolveToolDrop — a wire let go over a tool card', () => {
    it('on a zone → connects to EXACTLY that input (never the first free one)', () => {
        for (const h of [MERGE_HANDLES.fgIn, MERGE_HANDLES.bgIn, MERGE_HANDLES.matteIn]) {
            expect(resolveToolDrop({ zoneHandle: h, inputLabels: ['Foreground', 'Background', 'Matte'] }))
                .toEqual({ action: 'connect', targetHandle: h });
        }
    });
    it('outside every zone → nothing connects + a short note naming the zones', () => {
        expect(resolveToolDrop({ zoneHandle: null, inputLabels: ['Foreground', 'Background', 'Matte'] }))
            .toEqual({ action: 'note', message: 'Drop on Foreground, Background or Matte.' });
        expect(resolveToolDrop({ zoneHandle: undefined, inputLabels: ['Clip in'] }))
            .toEqual({ action: 'note', message: 'Drop on Clip in.' });
    });
    it('a handle that is NOT a tool input (e.g. the hub) is "outside a zone", never a guess', () => {
        expect(resolveToolDrop({ zoneHandle: 'in', inputLabels: ['Foreground', 'Background', 'Matte'] }).action).toBe('note');
    });
    it('inputList reads like a sentence', () => {
        expect(inputList(['A'])).toBe('A');
        expect(inputList(['A', 'B'])).toBe('A or B');
        expect(inputList(['A', 'B', 'C'])).toBe('A, B or C');
        expect(inputList([])).toBe('an input');
    });
});

describe('resolveToolInputConnection — a shot’s GOLD sequence handle into a tool', () => {
    it('Merge Background from a picture shot dragged off `sequence-out` → a CLIP cable from the hub', () => {
        const r = resolveToolInputConnection(req('picture', MERGE_HANDLES.bgIn, 'sequence-out'));
        expect(r).toEqual({ ok: true, meaning: 'picture', sourceHandle: CONNECT_HUB_OUT, targetHandle: MERGE_HANDLES.bgIn });
    });
    it('a segment shot off any grab spot (cable strip, gold dot, hub) → the hub `out`, never `sequence-out`', () => {
        for (const sh of ['sequence-out', 'cable-left', 'cable-right', CONNECT_HUB_OUT, null]) {
            const r = resolveToolInputConnection(req('shot', MATTE_HANDLES.clipIn, sh));
            expect(r.ok && r.sourceHandle).toBe(CONNECT_HUB_OUT);
        }
    });
    it('a finishing card input takes the gold-handle drag too', () => {
        const r = resolveToolInputConnection(req('picture', FINISH_HANDLES.clipIn, 'sequence-out'));
        expect(r.ok && r.targetHandle).toBe(FINISH_HANDLES.clipIn);
    });
    it('tool cards feed tools from their OWN clip outputs', () => {
        expect(toolSourceHandle('merge')).toBe(MERGE_HANDLES.clipOut);
        expect(toolSourceHandle('finishing')).toBe(FINISH_HANDLES.clipOut);
        expect(toolSourceHandle('matte')).toBe(MATTE_HANDLES.matteOut);
        expect(toolSourceHandle('picture', 'sequence-out')).toBe(CONNECT_HUB_OUT);
    });
});

describe('refusals are LOUD and say why', () => {
    it('a sound can’t go into Merge / Matte / a finishing card', () => {
        for (const kind of ['sound', 'scene-audio'] as ConnectNodeKind[]) {
            for (const [h, msg] of [
                [MERGE_HANDLES.fgIn, 'A sound can’t go into Merge.'],
                [MERGE_HANDLES.bgIn, 'A sound can’t go into Merge.'],
                [MATTE_HANDLES.clipIn, 'A sound can’t go into Matte.'],
                [FINISH_HANDLES.clipIn, 'A sound can’t go into this tool.'],
            ] as const) {
                expect(resolveToolInputConnection(req(kind, h))).toEqual({ ok: false, message: msg });
            }
        }
    });
    it('a card into its own input is refused', () => {
        const r = resolveToolInputConnection({ ...req('merge', MERGE_HANDLES.fgIn), sourceNodeId: 'm', targetNodeId: 'm' });
        expect(r.ok).toBe(false);
    });
    it('not a tool input → refused with a sentence, not silently', () => {
        const r = resolveToolInputConnection(req('picture', 'in'));
        expect(r.ok).toBe(false);
        expect(!r.ok && r.message).toBeTruthy();
    });
});

describe('the cable wears the INPUT’s colour', () => {
    it('toolInputKindOf / isToolInputHandle', () => {
        expect(toolInputKindOf(MERGE_HANDLES.fgIn)).toBe('clip');
        expect(toolInputKindOf(MERGE_HANDLES.bgIn)).toBe('clip');
        expect(toolInputKindOf(MERGE_HANDLES.matteIn)).toBe('matte');
        expect(toolInputKindOf(MATTE_HANDLES.clipIn)).toBe('clip');
        expect(toolInputKindOf(FINISH_HANDLES.clipIn)).toBe('clip');
        expect(toolInputKindOf('in')).toBeNull();
        expect(isToolInputHandle('pictures')).toBe(false);
    });
    it('into a clip input → purple; into the matte input → dashed chalk; elsewhere unchanged', () => {
        expect(cableMetal(CONNECT_HUB_OUT, MERGE_HANDLES.bgIn)).toMatchObject({ metal: { body: CLIP_CABLE_COLOR }, dashed: false });
        expect(cableMetal('sequence-out', MERGE_HANDLES.bgIn).metal.body).not.toBe(GOLD.body);
        expect(cableMetal(CONNECT_HUB_OUT, MERGE_HANDLES.matteIn)).toMatchObject({ metal: { body: MATTE_CABLE_COLOR }, dashed: true });
        expect(cableMetal('sequence-out', 'sequence-in').metal).toBe(GOLD);
    });
    it('dressEdge styles a tool-input cable by its input, with no gold/sequence class or label', () => {
        const e = dressEdge({ id: 'e', source: 's', target: 't', sourceHandle: CONNECT_HUB_OUT, targetHandle: MERGE_HANDLES.bgIn });
        expect((e.style as { stroke: string }).stroke).toBe(CLIP_CABLE_COLOR);
        expect(e.className).toContain('muybridge-edge--clip');
        expect(e.className).not.toContain('muybridge-edge--sequence');
        const m = dressEdge({ id: 'e2', source: 's', target: 't', sourceHandle: MATTE_HANDLES.matteOut, targetHandle: MERGE_HANDLES.matteIn });
        expect((m.style as { stroke: string; strokeDasharray?: string }).strokeDasharray).toBe('6 4');
        expect(m.className).toContain('muybridge-edge--matte');
    });
});
