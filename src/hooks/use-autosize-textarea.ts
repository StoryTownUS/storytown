/**
 * Auto-size a <textarea> to its text so it never clips (Story tab beats + treatment).
 *
 * Re-measures on mount, on every value change, and whenever the box's WIDTH changes
 * (panel narrowed → text wraps to more lines → the box grows). Height-only changes are
 * ignored so our own resize doesn't loop the ResizeObserver.
 */
import { useCallback, useLayoutEffect, useRef } from 'react';

/** Set the textarea's height to fit all of its text. */
export function autosizeTextarea(el: HTMLTextAreaElement | null | undefined): void {
    if (!el) return;
    el.style.height = '0';
    el.style.height = `${el.scrollHeight}px`;
}

/** Ref callback for a textarea that stays sized to `value` and to its own width. */
export function useAutosizeTextarea(value: string) {
    const elRef = useRef<HTMLTextAreaElement | null>(null);
    const roRef = useRef<ResizeObserver | null>(null);

    const ref = useCallback((el: HTMLTextAreaElement | null) => {
        roRef.current?.disconnect();
        roRef.current = null;
        elRef.current = el;
        if (!el) return;
        autosizeTextarea(el);
        if (typeof ResizeObserver === 'undefined') return;
        let lastWidth = el.clientWidth;
        const ro = new ResizeObserver(() => {
            const w = el.clientWidth;
            if (w === lastWidth) return;
            lastWidth = w;
            autosizeTextarea(el);
        });
        ro.observe(el);
        roRef.current = ro;
    }, []);

    useLayoutEffect(() => {
        autosizeTextarea(elRef.current);
    }, [value]);

    return ref;
}
