import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import { PictureSettingsRows, type PictureSettingsRowsProps } from '@/components/PictureSettingsRows';
import { recipeSizeText } from '@/lib/image-recipe';
import { PICTURE_SPECS, pictureSpec, pictureValuesToSend, type PictureSpec } from '@/lib/picture-settings';

/* No @testing-library (not installed — Axon, Job 27). Markup checks use react-dom/server; the
   interaction checks walk the element tree PictureSettingsRows returns (it is a pure function
   component, no hooks) and call the handlers directly. No new packages. */

type El = React.ReactElement<Record<string, unknown>>;

const html = (p: PictureSettingsRowsProps) => renderToStaticMarkup(<PictureSettingsRows {...p} />);

/** Every host element (div/input/button…) in the tree, function components expanded. */
function flatten(node: React.ReactNode, out: El[] = []): El[] {
    if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return out;
    if (Array.isArray(node)) { node.forEach(n => flatten(n, out)); return out; }
    const el = node as El;
    if (typeof el.type === 'function') return flatten((el.type as (p: unknown) => React.ReactNode)(el.props), out);
    if (typeof el.type === 'string') out.push(el);
    flatten(el.props?.children as React.ReactNode, out);
    return out;
}
const els = (p: PictureSettingsRowsProps) => flatten(PictureSettingsRows(p));
const textOf = (el: El): string => {
    const c = el.props.children;
    const parts = Array.isArray(c) ? c : [c];
    return parts.map(x => (typeof x === 'string' || typeof x === 'number') ? String(x) : (x && typeof x === 'object' && 'props' in (x as object)) ? textOf(x as El) : '').join('');
};
const byLabel = (p: PictureSettingsRowsProps, label: string) => els(p).find(e => e.type === 'input' && e.props['aria-label'] === label);
const button = (p: PictureSettingsRowsProps, name: string) => els(p).find(e => e.type === 'button' && textOf(e) === name);

/* A fake spec with one field of EVERY kind — the shape the 9 model bots' specs use. */
const fakeSpec: PictureSpec = {
    providerId: 'fake-model',
    source: 'https://example.com/api',
    fields: [
        { kind: 'slider', key: 's', label: 'Slide', sendAs: 'slide_as', min: 0, max: 10, step: 1, def: 5 },
        { kind: 'onoff', key: 'o', label: 'Switch', sendAs: 'switch_as', def: false },
        { kind: 'choice', key: 'c', label: 'Pick', sendAs: 'pick_as', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }], def: 'a' },
        { kind: 'text', key: 't', label: 'Words', sendAs: 'words_as', def: 'default words' },
        { kind: 'info', key: 'i', label: 'Fact', text: 'a fixed fact, never sent' },
    ],
};

describe('PictureSettingsRows — one row per field kind', () => {
    it('renders a row for every control kind — and NO row for info (Job 25)', () => {
        const rows = els({ spec: fakeSpec, sent: { s: 5, o: false, c: 'b', t: 'typed words' }, onChange: () => {} })
            .filter(e => String(e.props.className || '').split(' ').includes('iel-promptset-row'));
        expect(rows.map(r => r.props['data-kind'])).toEqual(['slider', 'onoff', 'choice', 'text']);
    });

    it('info text is never drawn — it stays in code as a maker fact for developers', () => {
        const out = html({ spec: fakeSpec, sent: {}, onChange: () => {} });
        expect(out).not.toContain('data-kind="info"');
        expect(out).not.toContain('a fixed fact, never sent');
    });

    it('no provider spec draws any of its info text', () => {
        for (const spec of Object.values(PICTURE_SPECS)) {
            const out = html({ spec, sent: pictureValuesToSend(spec.providerId, undefined) ?? {}, onChange: () => {} });
            expect(out).not.toContain('data-kind="info"');
            for (const f of spec.fields) {
                if (f.kind === 'info') expect(out).not.toContain(f.text);
            }
        }
    });

    it('a field hint shows as short plain text under its setting', () => {
        const spec = pictureSpec('fal-seedream-edit')!;
        const row = els({ spec, sent: pictureValuesToSend('fal-seedream-edit', undefined)!, onChange: () => {} })
            .find(e => e.props['data-kind'] === 'onoff')!;
        expect(renderToStaticMarkup(row)).toContain('Off needs fal.ai account approval.');
        for (const s of Object.values(PICTURE_SPECS)) for (const f of s.fields) {
            if (f.hint) expect(f.hint.split(/\s+/).length).toBeLessThanOrEqual(8);
        }
    });

    it('Thinking level is hidden for Nano Banana Pro and shown for Nano Banana 2', () => {
        const spec = pictureSpec('nano-banana')!;
        const sent = pictureValuesToSend('nano-banana', undefined)!;
        expect(html({ spec, sent, modelId: 'gemini-3-pro-image', onChange: () => {} })).not.toContain('Thinking level');
        expect(html({ spec, sent, modelId: 'gemini-3.1-flash-image', onChange: () => {} })).toContain('Thinking level');
        // Panel-only: what is sent is unchanged (the manifest gates the wire by model id).
        expect(sent.thinkingLevel).toBe('minimal');
    });

    it("the slider is centered on the maker's default; double-click resets to it", () => {
        const onChange = vi.fn();
        const p = { spec: fakeSpec, sent: {}, onChange };
        const slider = byLabel(p, 'Slide')!;
        expect(slider.props.value).toBe(50); // def 5 of 0–10 sits in the middle
        const num = els(p).find(e => e.props.className === 'iel-promptset-num')!;
        expect(textOf(num)).toBe('5');
        (slider.props.onDoubleClick as () => void)();
        expect(onChange).toHaveBeenCalledWith('s', 5);
    });

    it('onoff renders Off/On with the sent value highlighted; choice renders its options', () => {
        const onChange = vi.fn();
        const p = { spec: fakeSpec, sent: { o: true, c: 'b' }, onChange };
        (button(p, 'Off')!.props.onClick as () => void)();
        expect(onChange).toHaveBeenCalledWith('o', false);
        const beta = button(p, 'Beta')!;
        expect(beta.props.className).toContain('is-active');
        expect(button(p, 'Alpha')!.props.className).not.toContain('is-active');
        (beta.props.onClick as () => void)();
        expect(onChange).toHaveBeenCalledWith('c', 'b');
    });

    it("the text field shows the person's words and empty = the maker's default", () => {
        const onChange = vi.fn();
        const input = byLabel({ spec: fakeSpec, sent: {}, raw: { t: 'typed words' }, onChange }, 'Words');
        // the text input is labelled by <label htmlFor>, not aria-label — find it by id
        const textInput = input ?? els({ spec: fakeSpec, sent: {}, raw: { t: 'typed words' }, onChange }).find(e => e.type === 'input' && e.props.id === 'iel-psr-t')!;
        expect(textInput.props.value).toBe('typed words');
        (textInput.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '' } });
        expect(onChange).toHaveBeenCalledWith('t', undefined); // unset → maker's default is sent
        const empty = els({ spec: fakeSpec, sent: { t: 'default words' }, raw: {}, onChange }).find(e => e.type === 'input' && e.props.id === 'iel-psr-t')!;
        expect(empty.props.value).toBe('');
        expect(empty.props.placeholder).toBe('default words');
    });
});

describe('PictureSettingsRows — the real FLUX.1 Kontext spec', () => {
    it('shows exactly 2 rows: Prompt strength 3.5 centered, Prompt rewrite Off', () => {
        const spec = pictureSpec('fal-flux-kontext')!;
        const sent = pictureValuesToSend('fal-flux-kontext', undefined)!; // nothing chosen → maker's defaults
        const p = { spec, sent, onChange: () => {} };
        expect(els(p).filter(e => String(e.props.className || '').split(' ').includes('iel-promptset-row'))).toHaveLength(2);
        expect(byLabel(p, 'Prompt strength')!.props.value).toBe(50);
        expect(button(p, 'Off')!.props.className).toContain('is-active');
        expect(button(p, 'On')!.props.className).not.toContain('is-active');
    });
});

describe('recipe true size', () => {
    it('records the real pixels when the image can be decoded — not the asked target', () => {
        expect(recipeSizeText(832, 1248, '4K')).toBe('832×1248');
        expect(recipeSizeText(832, 1248)).toBe('832×1248');
    });
    it('falls back to the asked target, marked "(asked)", when the size is unknown', () => {
        expect(recipeSizeText(undefined, undefined, '4K')).toBe('4K (asked)');
        expect(recipeSizeText(null, null, '720p')).toBe('720p (asked)');
        expect(recipeSizeText(0, 0, '1080p')).toBe('1080p (asked)');
    });
});
