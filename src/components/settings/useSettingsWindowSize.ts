'use client';

/* useSettingsWindowSize — the Settings window is resizable (drag the corner, CSS `resize: both`)
   and REMEMBERS its size (Job 48). Pure rules live in `lib/settings-ui.ts`
   (clampWindowSize / loadWindowSize / saveWindowSize). */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { clampWindowSize, loadWindowSize, saveWindowSize, windowPlacement, clampWindowPosition, WINDOW_DEFAULT, type WindowSize } from '@/lib/settings-ui';

function viewport(): WindowSize {
    if (typeof window === 'undefined') return { width: 1440, height: 900 };
    return { width: window.innerWidth, height: window.innerHeight };
}

export function useSettingsWindowSize<T extends HTMLElement>() {
    const ref = useRef<T>(null);
    const [size] = useState<WindowSize>(() => clampWindowSize(loadWindowSize() ?? WINDOW_DEFAULT, viewport()));
    // Placed once at open (centred), then pinned top-left: the corner follows the pointer while resizing.
    const [place] = useState(() => windowPlacement(size, viewport()));
    const [pos, setPos] = useState({ left: place.left, top: place.top });

    /** Drag the window by its top bar (not when the press starts on a button, link or field). */
    const onMoveStart = useCallback((e: ReactPointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        if ((e.target as HTMLElement).closest('button, a, input, select, textarea, [role=button]')) return;
        const el = ref.current;
        if (!el) return;
        e.preventDefault();
        const start = { x: e.clientX, y: e.clientY, left: el.offsetLeft, top: el.offsetTop };
        const box = { width: el.offsetWidth, height: el.offsetHeight };
        const move = (ev: PointerEvent) => {
            setPos(clampWindowPosition({ left: start.left + ev.clientX - start.x, top: start.top + ev.clientY - start.y }, box, viewport()));
        };
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    }, []);

    useEffect(() => {
        const el = ref.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let last = `${size.width}x${size.height}`;
        const ro = new ResizeObserver(() => {
            const r = el.getBoundingClientRect();
            const next = clampWindowSize({ width: r.width, height: r.height }, viewport());
            const sig = `${next.width}x${next.height}`;
            if (sig === last) return;
            last = sig;
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => saveWindowSize(next), 250);
        });
        ro.observe(el);
        return () => { ro.disconnect(); if (timer) clearTimeout(timer); };
    }, [size.width, size.height]);

    return {
        ref,
        style: {
            position: 'absolute', left: pos.left, top: pos.top,
            width: size.width, height: size.height,
            // Resizing can reach the screen edge from wherever the window now sits.
            maxWidth: Math.max(560, viewport().width - pos.left - 24),
            maxHeight: Math.max(420, viewport().height - pos.top - 24),
        } as const,
        onMoveStart,
    };
}
