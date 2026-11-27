'use client';
/* ═══════════════════════════════════════════════════════════════
   ONE hover label for the whole app (2026-10-17).

   the owner: "you have different styles for the hover text … just one, and stay with it."
   There were three: the browser's own `title` box, the editor's white label
   (vendor/ltx-editor …/ui/tooltip.tsx) and the image tool's dark label. This makes every plain
   `title="…"` in the app show the SAME label as the editor's Tooltip (`.st-tip`, st-design.css):
   on hover (500 ms, like the editor), the title moves to `data-st-tip` so the browser box never
   shows, and one label is drawn above the element, nudged inside the window.
   ═══════════════════════════════════════════════════════════════ */
import { useEffect } from 'react';

const DELAY_MS = 500;
const GAP = 6;
const M = 8;

export default function HoverTips() {
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | null = null;
        let current: Element | null = null;
        const tip = document.createElement('div');
        tip.className = 'st-tip';
        tip.setAttribute('role', 'tooltip');
        tip.style.display = 'none';
        document.body.appendChild(tip);

        const hide = () => {
            if (timer) { clearTimeout(timer); timer = null; }
            tip.style.display = 'none';
            current = null;
        };
        const show = (el: Element) => {
            const text = el.getAttribute('data-st-tip');
            if (!text || !el.isConnected) return;
            tip.textContent = text;
            tip.style.display = 'block';
            const r = el.getBoundingClientRect();
            const t = tip.getBoundingClientRect();
            let top = r.top - GAP - t.height;
            if (top < M) top = r.bottom + GAP;                       // no room above → below
            let left = r.left + r.width / 2 - t.width / 2;
            left = Math.max(M, Math.min(left, window.innerWidth - M - t.width));
            tip.style.top = `${Math.round(top)}px`;
            tip.style.left = `${Math.round(left)}px`;
        };
        const onOver = (e: MouseEvent) => {
            const el = (e.target as Element | null)?.closest?.('[title],[data-st-tip]');
            if (!el || el === current) return;
            // take the browser's box away for good (React may put it back on re-render; we just move it again)
            const t = el.getAttribute('title');
            if (t !== null) {
                if (t.trim()) el.setAttribute('data-st-tip', t); else el.removeAttribute('data-st-tip');
                el.removeAttribute('title');
            }
            hide();
            if (!el.getAttribute('data-st-tip')) return;
            current = el;
            timer = setTimeout(() => show(el), DELAY_MS);
        };
        const onOut = (e: MouseEvent) => {
            if (!current) return;
            const to = e.relatedTarget as Node | null;
            if (to && current.contains(to)) return;
            hide();
        };
        document.addEventListener('mouseover', onOver, true);
        document.addEventListener('mouseout', onOut, true);
        document.addEventListener('mousedown', hide, true);
        window.addEventListener('scroll', hide, true);
        window.addEventListener('blur', hide);
        return () => {
            document.removeEventListener('mouseover', onOver, true);
            document.removeEventListener('mouseout', onOut, true);
            document.removeEventListener('mousedown', hide, true);
            window.removeEventListener('scroll', hide, true);
            window.removeEventListener('blur', hide);
            tip.remove();
        };
    }, []);
    return null;
}
