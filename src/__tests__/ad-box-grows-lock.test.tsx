// @vitest-environment jsdom
/**
 * LOCK (owner 2026-11-14): the AD chat box grows with its words from ANY source (dictation sets the value
 * programmatically), up to ~8 lines then scrolls; Enter sends, Shift+Enter = new line, IME never sends;
 * the box shrinks back after send.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'fs';
import { useState } from 'react';
import { ADComposerText, COMPOSER_MAX_PX } from '@/components/assistant-director/ADComposerText';

// jsdom has no layout: scrollHeight = 22px padding + 20px per line (lines = newline-split, 40 chars a line).
Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLTextAreaElement) {
        const lines = this.value.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 40)), 0);
        return 22 + 20 * lines;
    },
});

let setOutside: (v: string) => void = () => {};
function Box({ onSend }: { onSend: () => void }) {
    const [v, setV] = useState('');
    setOutside = setV;
    return <ADComposerText data-testid="box" value={v} onChange={(e) => setV(e.target.value)} onSend={() => { onSend(); setV(''); }} />;
}
const px = (el: HTMLElement) => parseInt(el.style.height, 10);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
function render(ui: React.ReactElement): HTMLTextAreaElement {
    const host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(ui));
    return host.querySelector('textarea')!;
}
const set = (v: string) => act(() => setOutside(v));
/** Fires a keydown; returns false when the box prevented it (= it sent). */
function key(el: HTMLTextAreaElement, init: KeyboardEventInit): boolean {
    let ok = true;
    act(() => { ok = el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
    return ok;
}
function type(el: HTMLTextAreaElement, v: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    act(() => { setter.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); });
}
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; });

describe('AD box grows with the text', () => {
    it('the overlay composer is this textarea', () => {
        const o = readFileSync('src/components/assistant-director/AssistantDirectorOverlay.tsx', 'utf8');
        expect(o).toMatch(/<ADComposerText\s+ref=\{composerInputRef\}\s+className="ad-box-input"/);
        expect(o).not.toMatch(/<input\s+ref=\{composerInputRef\}/);
    });

    it('a programmatic value (dictation) grows the height, capped, then scrolls inside', () => {
        const el = render(<Box onSend={() => {}} />);
        expect(el.tagName).toBe('TEXTAREA');
        expect(px(el)).toBe(42); // one line
        set('word '.repeat(30)); // ~4 lines, as dictation sets it
        expect(px(el)).toBeGreaterThan(42);
        expect(px(el)).toBeLessThan(COMPOSER_MAX_PX);
        expect(el.style.overflowY).toBe('hidden');
        set('word '.repeat(400));
        expect(px(el)).toBe(COMPOSER_MAX_PX);
        expect(el.style.overflowY).toBe('auto');
    });

    it('Enter sends and the height resets; Shift+Enter and IME never send', () => {
        const sent = vi.fn();
        const el = render(<Box onSend={sent} />);
        set('word '.repeat(60));
        expect(px(el)).toBeGreaterThan(42);
        // Shift+Enter: not sent, not prevented (the textarea inserts the new line itself).
        expect(key(el, { key: 'Enter', shiftKey: true })).toBe(true);
        expect(key(el, { key: 'Enter', isComposing: true })).toBe(true);
        expect(sent).not.toHaveBeenCalled();
        type(el, 'line one\nline two');
        expect(el.value).toBe('line one\nline two'); // line breaks kept
        expect(key(el, { key: 'Enter' })).toBe(false);
        expect(sent).toHaveBeenCalledTimes(1);
        expect(el.value).toBe('');
        expect(px(el)).toBe(42);
    });
});
