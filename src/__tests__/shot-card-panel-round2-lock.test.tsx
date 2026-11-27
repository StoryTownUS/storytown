// @vitest-environment jsdom
/* LOCK — Muybridge shot card + Properties panel, round 2 (owner GO 2026-11-13). One describe per owner point:
   1. Panel tabs: 4 equal columns, normal case (no caps / letter-spacing), house orange line on the selected one.
   2. Inputs tab opens with Model · Duration · Aspect ratio · Resolution — the CARD's own components (one store value).
   3. A card's controls always get their clicks: the face you can't see takes none (its cable strip sat over Properties).
   4. Every list on the card (model / take / job / length / shape / size) opens in the CardPicker portal on <body>.
   5. Honesty: the size list only offers sizes of the shape really sent; a shape change re-picks the same tier
      (smallest if none); the run (`videoCell` via `sizeInShape`) applies the same rule. */
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { PROPERTY_TABS, PropertyTabs } from '@/components/vpb/muybridge-properties-panel';
import { CardPicker } from '@/components/vpb/MuybridgePicker';
import { resolutionChoices, sizeAtShape, sizePatch, pickShotShape } from '@/components/vpb/SegmentSettings';
import { shotSentAspect, sizeInShape } from '@/components/vpb/ltx/video-cell';
import { useSegments } from '@/stores/segment-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import type { Segment } from '@/lib/segments';
import type { JobSpec, RankedModel } from '@/lib/capability-map';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VPB = resolve(__dirname, '../components/vpb');
const read = (f: string) => readFileSync(resolve(VPB, f), 'utf8');
const noComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const PANEL = read('SegmentSettings.tsx');
const CARD = read('SegmentCard.tsx');
const POLISH = noComments(read('SegmentSettings.css'));
const CARD_CSS = noComments(read('segment-card.css'));

let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; });

describe('1 · panel tabs: equal width, normal case, house underline', () => {
    it('the same four names, in order', () => {
        expect([...PROPERTY_TABS]).toEqual(['Inputs', 'Direction', 'Advanced', 'Tools']);
        root = createRoot(document.body.appendChild(document.createElement('div')));
        act(() => root!.render(<PropertyTabs value="Direction" onPick={() => {}} />));
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        expect(tabs.map(t => t.textContent)).toEqual(['Inputs', 'Direction', 'Advanced', 'Tools']);
        expect(tabs.filter(t => t.getAttribute('aria-selected') === 'true').map(t => t.textContent)).toEqual(['Direction']);
    });
    it('a grid of 4 equal columns with a gap (never touching), normal case, no letter-spacing, --st-sel line', () => {
        expect(CARD_CSS).toMatch(/\.seg-tabs\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*1fr\)/);
        const strip = POLISH.match(/\.seg-settings \.seg-tabs\s*\{([^}]*)\}/)?.[1] ?? '';
        expect(strip).toMatch(/display:\s*grid/);
        expect(strip).toMatch(/column-gap:\s*[1-9]/);
        const btn = POLISH.match(/\.seg-settings \.seg-tabs button\s*\{([^}]*)\}/)?.[1] ?? '';
        expect(btn).toMatch(/text-transform:\s*none/);
        expect(btn).toMatch(/letter-spacing:\s*normal/);
        expect(btn).toMatch(/min-width:\s*0/);
        expect(POLISH).toMatch(/\.seg-tabs button\.is-on\s*\{[^}]*border-bottom-color:\s*var\(--st-sel-line/);
    });
});

describe('2 · Inputs tab opens with the card\'s own pickers', () => {
    const inputs = PANEL.slice(PANEL.indexOf("{tab === 'Inputs' && ("), PANEL.indexOf("{tab === 'Direction' && ("));
    it('Model, Duration, Aspect ratio, Resolution — in that order, then the frames', () => {
        const at = ['<ModelMenu', '<DurationPicker', '<AspectPicker', '<ResolutionPicker', '<FramesRow'].map(k => inputs.indexOf(k));
        expect(at.every(i => i >= 0)).toBe(true);
        expect([...at].sort((a, b) => a - b)).toEqual(at);
    });
    it('the card never copies them (owner GO 2026-11-14: its back is read-only; only the header keeps ModelMenu)', () => {
        expect(CARD).toContain('<ModelMenu seg={seg} plan={plan}');
        for (const c of ['ModelMenu', 'DurationPicker', 'AspectPicker', 'ResolutionPicker']) {
            expect(CARD).not.toMatch(new RegExp(`(function|const) ${c}\\b`));
        }
    });
});

describe('3 · the hidden face takes no clicks (the cable strip covered "Properties")', () => {
    it('both directions: front while flipped, back while not — every child, over the zones\' own auto', () => {
        expect(CARD_CSS).toMatch(/\.segment-card\.is-flipped \.segment-front \*[^{]*\{\s*pointer-events:\s*none !important/);
        expect(CARD_CSS).toMatch(/\.segment-card:not\(\.is-flipped\) \.segment-back \*[^{]*\{\s*pointer-events:\s*none !important/);
    });
    it('the cable strips live ONLY inside the picture box, never on the card root or the back', () => {
        expect(CARD.match(/<CardZones\b/g)).toHaveLength(1);
        // ONE CARD: the picture box is the `media` the shot hands StCard (front face only); the back is `back`.
        const media = CARD.slice(CARD.indexOf('<CardMedia className="segment-front__media"'), CARD.indexOf('</CardMedia>'));
        expect(media).toContain('<CardZones');
        const back = CARD.slice(CARD.indexOf('const back = ('), CARD.indexOf('const media = ('));
        expect(back.length).toBeGreaterThan(0);
        expect(back).not.toContain('<CardZones');
    });
    it('the whole-card drop target only listens while a cable is in flight', () => {
        expect(CARD_CSS).toMatch(/html:not\(\.mb-connecting\) \.segment-card \.react-flow__handle\.seg-port-hub--in\s*\{\s*pointer-events:\s*none !important/);
    });
});

describe('4 · every card list opens in the portal (never clipped by the card face)', () => {
    it('no list is drawn inline on the card any more', () => {
        expect(CARD).not.toContain('segment-card__take-list');
        expect(PANEL.slice(PANEL.indexOf('export function ModelMenu'), PANEL.indexOf('export function DurationPicker'))).toContain('<CardPicker');
    });
    it('a grouped list (the model menu) portals to <body>, fixed, above everything, with its group titles', () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        host.innerHTML = '';
        root = createRoot(document.body);
        act(() => root!.render(
            <div className="segment-card is-flipped"><div className="segment-back" style={{ overflow: 'hidden' }}>
                <CardPicker value="b" label="no model" display="Model B" onPick={() => {}}
                    groups={[{ title: 'Your keys', rows: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }, { title: "Can't make this shot", rows: [{ value: 'c', label: 'C', off: true, why: 'no' }] }]} />
            </div></div>));
        const btn = document.querySelector('.segment-card button') as HTMLButtonElement;
        expect(btn.textContent).toContain('Model B');
        act(() => btn.click());
        const list = document.body.querySelector('.segment-card__take-list') as HTMLElement;
        expect(list).toBeTruthy();
        expect(list.closest('.segment-card')).toBeNull();
        expect(list.style.position).toBe('fixed');
        expect(Number(list.style.zIndex)).toBeGreaterThanOrEqual(9999);
        expect([...list.querySelectorAll('.segment-card__model-group')].map(g => g.textContent)).toEqual(['Your keys', "Can't make this shot"]);
        expect((list.querySelector('[aria-selected="true"]') as HTMLElement).textContent).toBe('B');
    });
});

describe('5 · honesty: the size list matches the shape really sent; card and run share the rule', () => {
    const ltxFast = { model: { manifestId: 'fal-ltx', modelId: 'ltx-2-5-fast' } } as unknown as RankedModel;
    const spec = { resolutions: ['720p', '1080p', '1440p', '4k'] } as unknown as JobSpec;
    it('a 2.39:1 film on LTX 2.5 Fast (16:9 / 9:16 only) is sent 16:9 — so every size offered is landscape', () => {
        const sent = shotSentAspect(ltxFast, 'text-to-video', '2.39:1');
        expect(sent).toBe('16:9');
        const rows = resolutionChoices(spec, 'fal-ltx', '1080p', false, 'ltx-2-5-fast', sent);
        const px = rows.map(r => r.label.match(/^(\d+)×(\d+)$/)).filter(Boolean) as RegExpMatchArray[];
        expect(px.length).toBeGreaterThan(0);
        for (const m of px) expect(Number(m[1])).toBeGreaterThan(Number(m[2]));
    });
    it('a portrait size left over from another shape re-picks the SAME tier at this shape', () => {
        const rows = resolutionChoices(spec, 'fal-ltx', '1080p', false, 'ltx-2-5-fast', '16:9');
        expect(sizeAtShape(rows, '1080×1920', '1080p')).toBe('');              // the 1080p row (the film's own size)
        expect(rows.find(r => r.value === '')!.label).toBe('1920×1080');
        expect(sizeAtShape(rows, '720p', '1080p')).toBe('720p');               // a size that fits stays
    });
    it('no size of that tier → the smallest the engine makes', () => {
        const rows = [{ value: '720p', label: '1280×720' }, { value: '1080p', label: '1920×1080' }];
        expect(sizeAtShape(rows, '2160×3840', '1080p')).toBe('720p');
    });
    it('the run applies the same rule: pixels of another shape become their tier at the sent shape', () => {
        expect(sizeInShape('1080×1920', '16:9')).toBe('1080p');
        expect(sizeInShape('1080×1920', '9:16')).toBe('1080×1920');
        expect(sizeInShape('1280×704', '16:9')).toBe('1280×704');             // rounding, not another shape
        expect(sizeInShape('720p', '2.39:1')).toBe('720p');
    });
    it('a pixel row writes the exact size + its tier; a tier row clears the pixels', () => {
        expect(sizePatch('1920×1088')).toEqual({ resolution: '1080p', size: '1920×1088' });
        expect(sizePatch('720p')).toEqual({ resolution: '720p', size: undefined });
        expect(sizePatch('')).toEqual({ resolution: undefined, size: undefined });
    });
    it('the shape door sets the PROJECT shape, the shot follows it, and its size is re-picked (one store write)', () => {
        const seg = { id: 'seg-r2', job: 'text-to-video', aspect: '9:16', size: '1080×1920', resolution: '1080p', duration: 5, prompt: '' } as unknown as Segment;
        useSegments.setState({ segments: [seg] } as never);
        const said = pickShotShape(seg, '2.39:1', { ranked: [], filmRes: '1080p' });
        expect(said).toBe('Project format changed to 2.39:1');
        expect(useOutputAspect.getState().aspect).toBe('2.39:1');
        const after = useSegments.getState().segments.find(s => s.id === 'seg-r2')!;
        expect(after.aspect).toBeUndefined();
        expect(after.size).toBeUndefined();     // the portrait pixels are gone — the 1080p row at the new shape
    });
});
