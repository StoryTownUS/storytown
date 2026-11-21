'use client';
/* ═══════════════════════════════════════════════════════════════
   StCard — THE ONE CANVAS CARD (owner GO 2026-11-13: "a card is a container; it should be ONE
   thing — fix once, every kind gets it"). Every canvas card's root is this component
   (`data-st-card="<node type>"`); kinds differ ONLY by what they pass in:
     head    — `<StCardHead>`: number/name · kind mark · take ▾ · model (where the kind has them)
     media   — `<CardMedia>`: the ONE picture frame (real shape, never crop/stretch; sound = player row)
     back    — the kind's own controls; given → the card flips (double-click), front = head + media
     children— cable points (<Handle>s), overlays, a body under the media (no-flip kinds)
     light   — the zoomed-out look (canvas-speed's light card renders through here)
   States ride on the root: is-selected · is-busy · is-failed · is-flipped (CSS: st-card.css).
   Phase-2 kinds not on StCard yet: card/not-yet-one-card.ts (shrink-only, one-card-lock test).
   ═══════════════════════════════════════════════════════════════ */

import React, { forwardRef, Fragment, type HTMLAttributes, type ReactNode } from 'react';
import './st-card.css';

const cls = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

export interface StCardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
    /** The canvas node type (`segmentNode`, `importNode`, `upscaleNode`…) — written to `data-st-card`. */
    kind: string;
    selected?: boolean;
    busy?: boolean;
    failed?: boolean;
    /** Flip cards only: the back is showing. */
    flipped?: boolean;
    /** The zoomed-out light look (no head/back; media + name + handles only). */
    light?: boolean;
    head?: ReactNode;
    media?: ReactNode;
    /** The kind's own controls on the back face. Given → the card is a flip card. */
    back?: ReactNode;
    /** Extra classes on the flip box / faces (a kind's older CSS keys on them). */
    faceClass?: { flip?: string; front?: string; back?: string };
    children?: ReactNode;
}

/** The one card root. No flip: head · media · children. Flip: children (handles) · [front: head + media | back: head + back]. */
export const StCard = forwardRef<HTMLDivElement, StCardProps>(function StCard(
    { kind, selected, busy, failed, flipped, light, head, media, back, faceClass, className, children, ...rest }, ref,
) {
    const flips = back !== undefined && !light;
    return (
        <div
            ref={ref}
            data-st-card={kind}
            className={cls('st-card', light && 'st-card--light', flips && 'st-card--flips', selected && 'is-selected',
                busy && 'is-busy', failed && 'is-failed', flips && flipped && 'is-flipped', className)}
            {...rest}
        >
            {flips ? (
                <>
                    {children}
                    <div className={cls('st-card__flip', faceClass?.flip)}>
                        <div className={cls('st-card__face st-card__front', faceClass?.front)}>{head}{media}</div>
                        <div className={cls('st-card__face st-card__back', faceClass?.back)}>{head}{back}</div>
                    </div>
                </>
            ) : (
                <>{head}{media}{children}</>
            )}
        </div>
    );
});

export interface StCardHeadProps extends HTMLAttributes<HTMLDivElement> {
    /** Number / letter badge (or the editable name for a picture). */
    num?: ReactNode;
    /** The kind mark: "Shot", "Sound", "Picture", a tool's name… */
    mark?: ReactNode;
    /** The pickable parts after the mark (take ▾, job ▾, model ▾…) — `·` between each; empty ones skipped. */
    parts?: ReactNode[];
    /** Class on the `·` separators (a kind's older CSS keys on it). */
    sepClass?: string;
}

/** The ONE header line: num · mark · part · part … then any trailing children (status, ✕). */
export function StCardHead({ num, mark, parts, sepClass, className, children, ...rest }: StCardHeadProps) {
    return (
        <div className={cls('st-card__head', className)} {...rest}>
            {num}{mark}
            {parts?.filter(p => p !== null && p !== undefined && p !== false).map((p, i) => (
                <Fragment key={i}><span aria-hidden className={cls('st-card__sep', sepClass)}>·</span>{p}</Fragment>
            ))}
            {children}
        </div>
    );
}

export default StCard;
