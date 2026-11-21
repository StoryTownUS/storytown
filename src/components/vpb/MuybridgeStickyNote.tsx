'use client';
import { withLightBox, CARD_W } from './card/light-box';

import React, { memo, useEffect, useState } from 'react';
import { NodeProps } from '@xyflow/react';

export interface StickyNoteData {
    text: string;
    color: string; // hex background
    onTextChange?: (nodeId: string, text: string) => void;
    [key: string]: unknown;
}

const STICKY_COLORS = [
    { hex: 'rgba(255,235,130,0.85)', label: 'Yellow' },
    { hex: 'rgba(130,220,255,0.85)', label: 'Blue' },
    { hex: 'rgba(180,255,150,0.85)', label: 'Green' },
    { hex: 'rgba(255,180,200,0.85)', label: 'Pink' },
    { hex: 'rgba(220,190,255,0.85)', label: 'Purple' },
];

const MuybridgeStickyNote = memo(function MuybridgeStickyNote({ id, data }: NodeProps) {
    const d = data as StickyNoteData;
    const [text, setText] = useState(d.text || '');
    // Properties (CardPanel) draws this same card: follow the saved value when it changes there.
    useEffect(() => { setText(d.text || ''); }, [d.text]);
    const [color, setColor] = useState(d.color || STICKY_COLORS[0].hex);

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        setText(e.target.value);
        d.onTextChange?.(id, e.target.value);
    };

    return (
        <div className="muybridge-sticky-note" style={{ background: color }}>
            <div className="muybridge-sticky-colors">
                {STICKY_COLORS.map(c => (
                    <button
                        key={c.hex}
                        className={`muybridge-sticky-dot ${color === c.hex ? 'active' : ''}`}
                        style={{ background: c.hex }}
                        onClick={() => setColor(c.hex)}
                        title={c.label}
                    />
                ))}
            </div>
            <textarea
                className="muybridge-sticky-textarea"
                value={text}
                onChange={handleChange}
                placeholder="Type a note..."
                rows={4}
                spellCheck={false}
            />
        </div>
    );
});

/** LIGHT BOX (light-size round 2): the note is a FIXED box — the shared width × 110px (muybridge-card-family.css "Note"). */
export const STICKY_H = 110;
export default withLightBox(MuybridgeStickyNote, () => ({ w: CARD_W, rows: STICKY_H }));
