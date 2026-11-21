/* ═══════════════════════════════════════════════════════════════
   Hook: usePagination — DOM-based page break engine

   ZOOM SOLUTION:
     STOP using getBoundingClientRect() which returns zoom-scaled
     screen pixels. Instead use offsetTop / offsetHeight which
     return values in the element's LOCAL coordinate system —
     logical pixels, completely unaffected by CSS zoom.

     Result: ZERO coordinate conversion. The pagination algorithm
     is 100% zoom-independent.

   APPROACH:
     1. Reset previous pushes
     2. Measure each element's offsetTop + offsetHeight (logical px)
     3. When cumulative content exceeds the page content area, break
     4. Walk back for valid break point (orphan/widow rules)
     5. Apply paddingTop (logical px) to ONLY first element after break
     6. DOM flow handles everything else
   ═══════════════════════════════════════════════════════════════ */

import { useState, useEffect, useRef, useCallback } from 'react';
import type { Descendant } from 'slate';

/* ─── Types ─── */

export interface DialogueMarker {
    type: 'more' | 'contd';
    top: number;
    characterName: string;
}

export interface UsePaginationReturn {
    pageRef: React.RefObject<HTMLDivElement | null>;
    pageBreaks: number[];
    dialogueMarkers: DialogueMarker[];
    GAP_HEIGHT: number;
}

/* ─── Constants (logical px, US Letter @ 96dpi) ─── */

const TOP_MARGIN    = 96;    // 1in — page padding-top
const BOTTOM_MARGIN = 80;    // ~0.83in — page padding-bottom
const GAP_HEIGHT    = 40;    // desk strip between pages
const PAGE_HEIGHT   = 1056;  // 11in
const PAGE_CONTENT_HEIGHT = PAGE_HEIGHT - TOP_MARGIN - BOTTOM_MARGIN; // 880px

/* ─── Break Rules ─── */

function canBreakAfter(idx: number, sv: Descendant[], max: number): boolean {
    if (idx < 0 || idx >= max) return true;
    const t = (i: number) => ((sv[i] as { type?: string })?.type || 'action');
    const thisT = t(idx);
    const nextT = idx + 1 < sv.length ? t(idx + 1) : '';
    // Scene heading must keep at least 1 element with it
    if (thisT === 'scene-heading') return false;
    // Character must keep with its dialogue
    if (thisT === 'character') return false;
    // Parenthetical must keep with following dialogue
    if (thisT === 'parenthetical' && (nextT === 'dialogue' || nextT === 'parenthetical')) return false;
    // Everything else is fine (transitions, actions, dialogue endings)
    return true;
}

function findCharName(idx: number, sv: Descendant[]): string {
    for (let k = idx; k >= 0; k--) {
        const n = sv[k] as { type?: string; children?: Array<{ text?: string }> };
        if (n.type === 'character') return n.children?.map(c => c.text || '').join('').trim() || '';
        if (n.type !== 'dialogue' && n.type !== 'parenthetical') break;
    }
    return '';
}

function isDlgSplit(idx: number, sv: Descendant[]): boolean {
    if (idx >= sv.length - 1) return false;
    const a = (sv[idx] as { type?: string }).type || 'action';
    const b = (sv[idx + 1] as { type?: string }).type || 'action';
    return a === 'dialogue' && (b === 'dialogue' || b === 'parenthetical');
}

/* ─── Page push (the space added above the first line of a new page) ─── */

type PushTarget = Pick<HTMLElement, 'setAttribute' | 'removeAttribute' | 'hasAttribute'> & {
    style: Pick<CSSStyleDeclaration, 'paddingTop' | 'setProperty' | 'removeProperty'>;
};

/** Push a line down to the top of the next page. Also publishes the push as
 *  `--page-push`, so things pinned to the top of the line (scene numbers, the
 *  Film Check flag) move down WITH the text instead of being left in the pushed
 *  space under the grey page gap (bug 2026-10-18: every scene that started a new
 *  page showed no number). */
export function applyPagePush(el: PushTarget, existingPaddingPx: number, pushPx: number): void {
    el.style.paddingTop = `${existingPaddingPx + pushPx}px`;
    el.style.setProperty('--page-push', `${pushPx}px`);
    el.setAttribute('data-page-push', String(pushPx));
}

export function clearPagePush(el: PushTarget): void {
    if (!el.hasAttribute('data-page-push')) return;
    el.style.paddingTop = '';
    el.style.removeProperty('--page-push');
    el.removeAttribute('data-page-push');
}

/* ─── Hook ─── */

export function usePagination(
    slateValue: Descendant[],
    zoom: number,
): UsePaginationReturn {
    const pageRef = useRef<HTMLDivElement>(null);
    const [pageBreaks, setPageBreaks] = useState<number[]>([]);
    const [dialogueMarkers, setDialogueMarkers] = useState<DialogueMarker[]>([]);

    const runPagination = useCallback(() => {
        const wrapper = pageRef.current;
        if (!wrapper) return;
        const page = wrapper.querySelector('.spe-page--slate') as HTMLDivElement | null;
        if (!page) return;
        const editable = page.querySelector('.spe-slate-editable') as HTMLElement | null;
        if (!editable) return;

        const children = Array.from(editable.children) as HTMLElement[];
        if (children.length === 0) return;

        // ── 1. Reset all pushes ──
        for (const child of children) clearPagePush(child);

        // Force synchronous reflow
        void page.offsetHeight;

        // ── 2. Measure using offsetTop / offsetHeight ──
        const editableOffset = editable.offsetTop;
        const elTop = (i: number) => editableOffset + children[i].offsetTop;
        const elBot = (i: number) => editableOffset + children[i].offsetTop + children[i].offsetHeight;

        let pageContentStart = TOP_MARGIN;
        let startIdx = 0;

        const breaks: number[] = [];
        const markers: DialogueMarker[] = [];

        for (let safety = 0; safety < 200 && startIdx < children.length; safety++) {
            const pageBottom = pageContentStart + PAGE_CONTENT_HEIGHT;

            // Find first element that overflows
            let ovf = -1;
            for (let i = startIdx; i < children.length; i++) {
                if (elBot(i) > pageBottom) {
                    ovf = i;
                    break;
                }
            }

            if (ovf === -1) break;

            // Oversized element: this single element is taller than the page
            // OR it's the first element on this page and it overflows.
            // Place the break at the page boundary — the element's content
            // continues on the next page. The gap overlay covers the margin area.
            if (ovf === startIdx) {
                // Break at the page boundary
                const gapTop = pageBottom + BOTTOM_MARGIN;
                breaks.push(gapTop);
                const nextPageStart = gapTop + GAP_HEIGHT + TOP_MARGIN;

                // Don't push this element — it stays. Move to next element or 
                // continue checking from this element on the next page if it's
                // still overflowing.
                const elemBottom = elBot(startIdx);
                if (elemBottom <= nextPageStart + PAGE_CONTENT_HEIGHT) {
                    // Element fits within the next page — start checking from the next element
                    startIdx = startIdx + 1;
                }
                // else: still overflows — startIdx stays the same (caught on next
                // iteration), but pageContentStart advances
                pageContentStart = nextPageStart;
                continue;
            }

            // Walk back for valid break point
            let brk = ovf - 1;
            const minB = Math.max(startIdx, ovf - 15);
            while (brk > minB && !canBreakAfter(brk, slateValue, children.length - 1)) brk--;
            if (brk <= minB && !canBreakAfter(brk, slateValue, children.length - 1)) brk = ovf - 1;

            const pushIdx = brk + 1;
            if (pushIdx >= children.length) break;

            // ── 3. Calculate gap and push (all in logical px) ──
            const lastBottom = elBot(brk);
            const nextTop = elTop(pushIdx);

            // Gap overlay position (relative to page)
            const gapTop = lastBottom + BOTTOM_MARGIN;
            breaks.push(gapTop);

            // Where next page content starts
            const nextPageStart = gapTop + GAP_HEIGHT + TOP_MARGIN;

            // Dialogue markers
            let contdExtra = 0;
            if (isDlgSplit(brk, slateValue)) {
                const cn = findCharName(brk, slateValue);
                if (cn) {
                    markers.push({ type: 'more', top: gapTop - 20, characterName: cn });
                    const clean = cn.replace(/\s*\(CONT'D\)\s*/gi, '').trim();
                    markers.push({ type: 'contd', top: gapTop + GAP_HEIGHT + 4, characterName: `${clean} (CONT'D)` });
                    contdExtra = 28;
                }
            }

            // ── 4. Apply push to first element after break ──
            const targetY = nextPageStart + contdExtra;
            const pushNeeded = targetY - nextTop;

            if (pushNeeded > 0) {
                const existing = parseFloat(getComputedStyle(children[pushIdx]).paddingTop) || 0;
                applyPagePush(children[pushIdx], existing, pushNeeded);
            }

            // Force reflow so next iteration measures correctly
            void page.offsetHeight;

            // Advance to next page
            pageContentStart = targetY;
            startIdx = pushIdx;
        }

        setPageBreaks(breaks);
        setDialogueMarkers(markers);

    // zoom is NOT used anywhere in the math — but the effect must
    // re-run when zoom changes so the gap overlays re-render.
    // The actual push values will be identical regardless of zoom.
    }, [slateValue, zoom]);

    useEffect(() => {
        const wrapper = pageRef.current;
        if (!wrapper) return;
        const page = wrapper.querySelector('.spe-page--slate') as HTMLDivElement | null;
        if (!page) return;

        // Initial run with double-rAF
        const timer = requestAnimationFrame(() => requestAnimationFrame(runPagination));

        // Re-run on resize
        let debounce: ReturnType<typeof setTimeout> | null = null;
        const ro = new ResizeObserver(() => {
            if (debounce) clearTimeout(debounce);
            debounce = setTimeout(() => {
                requestAnimationFrame(() => requestAnimationFrame(runPagination));
            }, 60);
        });
        ro.observe(page);

        return () => {
            cancelAnimationFrame(timer);
            if (debounce) clearTimeout(debounce);
            ro.disconnect();
        };
    }, [runPagination]);

    return { pageRef, pageBreaks, dialogueMarkers, GAP_HEIGHT };
}
