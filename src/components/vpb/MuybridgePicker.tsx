/* ═══════════════════════════════════════════════════════════════
   `CardPicker` — the ONE dropdown a shot's job / duration / shape / size is picked from
   (t_5ddc632c, PORTALED t_5d349b63). Extracted from SegmentCard.tsx (t_4213c193) so the shot
   card BACK and the Properties panel can both draw it WITHOUT a module cycle
   (SegmentCard → SegmentSettings → SegmentCard). SegmentCard re-exports it, so the existing
   imports and the portal test are unchanged.

   ONE button showing the current word; opens the rows the panel's own builder returned. A row
   with `off` is GREYED with `why` as its tooltip — never hidden (Card KF-5).

   The LIST is PORTALED to `document.body` with `position: fixed`: the card's faces carry
   `overflow: hidden` (and the back a `rotateY` stacking context), which used to crop the open
   menu at the card's edge. Rendered outside that box, no card overflow can clip it. Closes on
   pick, a mousedown outside (`root` OR the portaled list), Escape (capture phase, focus back to the button), and re-places on resize /
   capture-phase scroll (the canvas pans without a scroll event on the card).
   ═══════════════════════════════════════════════════════════════ */
import { useCloseWhenCanvasHidden } from './ltx/CanvasHost';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
// Type-only: erased at compile, so it can't form a runtime cycle with SegmentSettings.
import type { PickChoice } from './SegmentSettings';

export type PickValue = string | number;

/** Exported for the portal test (`ad-segment-card-picker-portal.test.tsx`, t_5d349b63) — the
 *  card's own menu must escape the clipping face, which is a DOM fact worth locking down. */
export function CardPicker({ value, rows: flat, groups, label, display, title, onPick, className }: {
    value: PickValue | undefined;
    /** the rows — or `groups` (a title over its rows, e.g. the model list's "Your keys"); one of the two */
    rows?: PickChoice<PickValue>[];
    groups?: ReadonlyArray<{ title: string; rows: PickChoice<PickValue>[] }>;
    /** word shown on the button when the current value has no row */
    label: string;
    /** word ALWAYS shown on the button (the model menu says the chosen model's full name, not its row label) */
    display?: string;
    /** the button's hover text */
    title?: string;
    onPick: (v: PickValue) => void;
    className?: string;
}) {
    const rows = groups ? groups.flatMap(g => g.rows) : flat ?? [];
    const grouped = !!groups;   // a boolean dep: `groups` is a new array every render
    // AD-FIX K2 (MT-10): a list with Start from tags is wider and each tagged row is two lines (name, then tags).
    const tagged = rows.some(r => menuRowTwoLines(r, grouped));
    const [open, setOpen] = useState(false);
    useCloseWhenCanvasHidden(open, useCallback(() => setOpen(false), []));
    const [anchor, setAnchor] = useState<React.CSSProperties | null>(null);
    const root = useRef<HTMLSpanElement>(null);
    const listRef = useRef<HTMLSpanElement>(null);

    /** Button's page box → a fixed position for the list. Left-aligned with the button and at
     *  least as wide as it; flipped above when there is no room below; clamped to the viewport
     *  so the list is always fully visible even on a small card near a screen edge. */
    const place = useCallback(() => {
        const btn = root.current?.querySelector('button');
        if (!btn) return;
        const r = btn.getBoundingClientRect();
        const gap = 4;
        const width = Math.min(window.innerWidth - 12, Math.max(r.width, tagged ? TAGGED_MENU_WIDTH : grouped ? 200 : 150));
        // VIDEO-J4: inside a panel the list never covers its footer (Make it / New take) — its room ends at the foot.
        const foot = btn.closest('.seg-settings')?.querySelector('.seg-settings__foot')?.getBoundingClientRect();
        const floor = foot && foot.top > r.bottom ? foot.top : window.innerHeight;
        const below = floor - r.bottom - gap;
        const above = r.top - gap;
        const flipUp = below < 180 && above > below;
        const room = (flipUp ? above : below) - 6;
        setAnchor({
            position: 'fixed',
            left: Math.max(6, Math.min(r.left, window.innerWidth - width - 6)),
            top: flipUp ? undefined : r.bottom + gap,
            bottom: flipUp ? window.innerHeight - r.top + gap : undefined,
            width,
            maxHeight: Math.max(96, Math.min(grouped ? GROUPED_MENU_MAX_H : 240, room)),
            zIndex: 9999,
        });
    }, [grouped, tagged]);

    useLayoutEffect(() => { if (open) place(); }, [open, place]);

    useEffect(() => {
        if (!open) return;
        const away = (e: MouseEvent) => {
            const t = e.target as Node;
            if (!root.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false);
        };
        // FIX S1 (KC14-4): Escape closes THIS list first (capture phase — the panel around it can't swallow the key, and
        // the key goes no further, so the panel stays open) and gives focus back to its button.
        const key = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            setOpen(false);
            root.current?.querySelector('button')?.focus();
        };
        // The page can move under the pinned list (canvas pan/zoom, window resize): re-place it.
        const move = () => place();
        document.addEventListener('mousedown', away);
        window.addEventListener('keydown', key, true);
        window.addEventListener('resize', move);
        window.addEventListener('scroll', move, true);
        return () => {
            document.removeEventListener('mousedown', away);
            window.removeEventListener('keydown', key, true);
            window.removeEventListener('resize', move);
            window.removeEventListener('scroll', move, true);
        };
    }, [open, place]);

    if (!rows.length) return null;
    // Identity by value, never by position in the list.
    const on = rows.find(r => r.value === value) ?? rows.find(r => r.value === '' ) ?? rows[0];
    return (
        <span ref={root} className={`segment-card__takes nodrag nowheel ${className ?? ''}`}>
            <button type="button" className="segment-card__take-btn segment-card__model-btn" aria-haspopup="listbox"
                aria-expanded={open} title={title} onClick={() => setOpen(v => !v)}>
                {/* FIX N1 (KC9-6): the words are their own box so a long value ellipsises and the ▾ always shows */}
                <span className="segment-card__take-word">{display ?? on?.label ?? label}</span><span aria-hidden>▾</span>
            </button>
            {open && anchor && typeof document !== 'undefined' && createPortal(
                <span ref={listRef} className="segment-card__take-list segment-card__model-list st-ctx" role="listbox"
                    style={anchor}>
                    {(groups ?? [{ title: '', rows }]).map(g => (
                        <React.Fragment key={g.title || '-'}>
                            {g.title && <span className="segment-card__model-group" role="presentation">{g.title}</span>}
                            {g.rows.map(r => (
                                <button key={String(r.value)} type="button" role="option" disabled={r.off}
                                    title={r.off ? r.why : undefined}
                                    aria-selected={r.value === value}
                                    className={menuRowClass(r, value, grouped)}
                                    onClick={() => { if (!r.off) { onPick(r.value); setOpen(false); } }}>
                                    {menuRowTwoLines(r, grouped) ? <span className="segment-card__model-name">{r.label}</span> : r.label}
                                    {/* VIDEO-J2: a video engine's Start from tools, plain text (never a price) — on its own line (MT-10) */}
                                    {/* VIDEO-J4: a greyed row says WHY on its second line, plain words (also its tooltip) */}
                                    {grouped && r.off && r.why ? <span className="segment-card__model-tags segment-card__model-why" data-row-why="">{r.why}</span>
                                        : r.tags?.length ? <span className="segment-card__model-tags" data-start-tags="">{r.tags.join(' · ')}</span> : null}</button>
                            ))}
                        </React.Fragment>
                    ))}
                </span>,
                document.body)}
        </span>
    );
}

/** AD-FIX K2 (MT-10): the list width when rows carry Start from tags — fits "MiniMax H3 Max Reference" on one line and
 *  the Properties panel of a 15-inch laptop (the list is clamped to the window; tags wrap under the name). */
export const TAGGED_MENU_WIDTH = 240;
/** VIDEO-J4 (owner 2026-11-18): a grouped list (the model list) is tall enough for ~10 two-line rows, scrolling —
 *  still clamped to the room it has (the window, or above a panel's footer). */
export const GROUPED_MENU_MAX_H = 440;
/** A row is two lines when it has a second line: its Start from tags, or — in a grouped list (the model list) — a
 *  greyed row's reason. */
const menuRowTwoLines = (r: { tags?: string[]; off?: boolean; why?: string }, grouped?: boolean) => !!r.tags?.length || !!(grouped && r.off && r.why);
/** A menu row's classes: a tagged row is the two-line kind. Pure (tested). */
export function menuRowClass(r: { value: PickValue; tags?: string[]; off?: boolean; why?: string }, value: PickValue | undefined, grouped?: boolean): string {
    return `segment-card__take-row${menuRowTwoLines(r, grouped) ? ' segment-card__take-row--tagged' : ''}${r.value === value ? ' is-on' : ''}`;
}

export default CardPicker;
