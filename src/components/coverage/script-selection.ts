'use client';

/* ═══════════════════════════════════════════════════════════════
   STEP 2b — Coverage's script is read-only HTML (not Slate). The right-click menu needs the words the user
   selected as a WordSelection over the ONE screenplay's lines, so it can call the SAME actions as Write
   (script-menu-actions.ts). Each script line is `[data-line-id] > .spe-line-text`; offsets count the text inside
   .spe-line-text only (the margin lines / size menus inside the row are not words).
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { WordSelection } from '@/components/screenplay/script-menu-actions';
import type { TechLine } from '@/lib/schema';
import { techRange } from '@/lib/technical-script/tech-lines';

/** One DOM point → {lineId, offset} inside that line's words. Points outside the words clamp to 0 / the end. */
export function linePointOf(node: Node | null, offset: number): { lineId: string; offset: number } | null {
    if (!node) return null;
    const el = (node.nodeType === 1 ? node as Element : node.parentElement);
    const lineEl = el?.closest?.('[data-line-id]');
    const lineId = lineEl?.getAttribute('data-line-id');
    if (!lineEl || !lineId) return null;
    const textEl = lineEl.querySelector('.spe-line-text');
    if (!textEl) return null;
    const len = (textEl.textContent ?? '').replace(/\u00A0/g, '').length;
    if (!textEl.contains(node)) {
        // before the words (margin) → 0; after → the end
        const before = !!(textEl.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING);
        return { lineId, offset: before ? 0 : len };
    }
    const r = document.createRange();
    r.setStart(textEl, 0);
    r.setEnd(node, offset);
    return { lineId, offset: Math.min(len, r.toString().replace(/\u00A0/g, '').length) };
}

/** The window's current selection inside the script → a WordSelection (null = nothing selected there). */
export function wordSelectionFromDom(sel: Selection | null, lines: readonly ScreenplayLine[]): WordSelection | null {
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    const a = linePointOf(range.startContainer, range.startOffset);
    const b = linePointOf(range.endContainer, range.endOffset);
    if (!a || !b) return null;
    const startIdx = lines.findIndex((l) => l.id === a.lineId);
    const endIdx = lines.findIndex((l) => l.id === b.lineId);
    if (startIdx < 0 || endIdx < 0) return null;
    const ws = startIdx < endIdx || (startIdx === endIdx && a.offset <= b.offset)
        ? { startIdx, startOffset: a.offset, endIdx, endOffset: b.offset }
        : { startIdx: endIdx, startOffset: b.offset, endIdx: startIdx, endOffset: a.offset };
    return ws.startIdx === ws.endIdx && ws.startOffset === ws.endOffset ? null : ws;
}

/** Step 3: the window's selection over the TECHNICAL script → the WHOLE lines it touches (a shot is never inside half
 *  a line), dividers left out. A drag that ends at the very start of the next line does not take that line. */
export function techLinesFromDom(sel: Selection | null, tls: readonly TechLine[]): string[] {
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return [];
    const range = sel.getRangeAt(0);
    const a = linePointOf(range.startContainer, range.startOffset);
    const b = linePointOf(range.endContainer, range.endOffset);
    if (!a || !b) return [];
    const ids = techRange(tls, a.lineId, b.lineId);
    return ids.length > 1 && b.offset === 0 && ids[ids.length - 1] === b.lineId ? ids.slice(0, -1) : ids;
}
