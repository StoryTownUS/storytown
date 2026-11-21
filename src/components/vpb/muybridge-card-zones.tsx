'use client';
/* ═══════════════════════════════════════════════════════════════
   muybridge-card-zones.tsx — the card's THREE ZONES, over the PICTURE only.

   OWNER (Alejandro, 2026-10-25 / builds on t_3eb9a950):
     "MOVE in the centre, CABLE on the sides — inside the PICTURE only."
     · CENTRE of the picture  = MOVE the card  (plain React Flow node drag — NO handle).
     · LEFT / RIGHT strips    = START A CABLE (a REAL React Flow `source` handle sized
                                to the strip, ~20% of the picture width, min 24px).
     · On HOVER each zone shows ONE WORD, centred, small, soft tint:
       centre "Move" (move icon), sides "Cable" (cable icon). Nothing when not hovering.

   THE FRAME IS UNTOUCHABLE. The header line (Take ▾, engine, model, picture tools,
   time) and the foot (prompt, Make-it row, progress) keep their own buttons exactly
   as they are: NO menu strip, NO zone over the frame. A zone is rendered ONLY as a
   child of a card's own PICTURE box (`.segment-front__media`, `.muybridge-import-card__body`,
   `.mv2-poster`, `.muybridge-sound-node__wave`) — never on the card root.

   DROP-ANYWHERE STAYS (t_3eb9a950): while a cable is in flight the whole-card `in`
   hub turns back on (html.mb-connecting) and a drop ANYWHERE on the card still connects.
   The centre zone is pointer-events:none so a plain mouse-down falls through to the
   node and MOVES it — the same rule the hub follows.

   The long tooltips the owner retired from the hub handles are GONE — the one-word
   overlay on hover is the whole affordance now.

   Pure layout + two handles. No store, no state — the hover words are pure CSS
   (`:hover` on the zone), so nothing re-renders on mouse move.
   ═══════════════════════════════════════════════════════════════ */

import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { CursorMoveIcon } from '@hugeicons/core-free-icons';
import { iconly } from '@/components/icons/iconly-component';
import './muybridge-card-zones.css';

/** The owner's Iconly "plug" — the CABLE icon, same art as the cable pointer
 *  (`public/icons/cursors/cable.png`). `cursor.png` for the pointer, this for the word.
 *  Still (no animation) in the overlay; `.mb-zone__icon` pins it to ICON px. */
const CableIcon = iconly('plug');

/** Which side strips a card mounts. A shot card's LEFT side carries the green sound
 *  plug, so it keeps RIGHT only (owner: "the cable strip there is RIGHT side only"). */
export type CableSides = 'both' | 'right';

export interface CardZonesProps {
    /** Which side strips START a cable. Default 'both'. */
    sides?: CableSides;
    /** Extra class on the wrap (harmless; never a zone selector). */
    className?: string;
}

const ICON = 13;

/**
 * The three zones. Renders as an absolute overlay INSIDE a card's picture box:
 *   <div class="mb-zones">
 *     <div class="mb-zone mb-zone--cable mb-zone--left">  <Handle source id="cable-left"/>  Cable </div>
 *     <div class="mb-zone mb-zone--move">  Move  </div>          ← NO handle
 *     <div class="mb-zone mb-zone--cable mb-zone--right"> <Handle source id="cable-right"/> Cable </div>
 *   </div>
 *
 * The CENTRE zone carries NO `<Handle>`: it is only the hover word, and it lets the
 * pointer through (pointer-events:none in CSS) so React Flow drags the node.
 */
export const CardZones = React.memo(function CardZones({ sides = 'both', className }: CardZonesProps) {
    return (
        <div className={`mb-zones${className ? ` ${className}` : ''}`} aria-hidden>
            {sides === 'both' && (
                <div className="mb-zone mb-zone--cable mb-zone--left">
                    {/* A REAL source handle sized to the strip: dragging from here STARTS
                        a cable, exactly like the small `out` pip (the meaning is still read
                        from the two node kinds by the ONE rule in muybridge-connect). */}
                    <Handle
                        type="source"
                        position={Position.Left}
                        id="cable-left"
                        className="mb-zone__handle"
                    />
                    <span className="mb-zone__word">
                        <CableIcon className="mb-zone__icon" />
                        Cable
                    </span>
                </div>
            )}

            {/* CENTRE — MOVE. No handle: the node drag is React Flow's own gesture. */}
            <div className="mb-zone mb-zone--move">
                <span className="mb-zone__word">
                    <HugeiconsIcon icon={CursorMoveIcon} size={ICON} className="mb-zone__icon" />
                    Move
                </span>
            </div>

            <div className="mb-zone mb-zone--cable mb-zone--right">
                <Handle
                    type="source"
                    position={Position.Right}
                    id="cable-right"
                    className="mb-zone__handle"
                />
                <span className="mb-zone__word">
                    <CableIcon className="mb-zone__icon" />
                    Cable
                </span>
            </div>
        </div>
    );
});

export default CardZones;
