/* Shape classifier — verified against the real Astroseer tester docs
   (excerpts below are verbatim from the three PDFs). */

import { describe, it, expect } from 'vitest';
import { classifyDocumentShape } from '@/lib/ai-chat/shape-classifier';

const BEATSHEET = `ASTROSEER
Commercial Story Beat Sheet
Working Title:
A Thousand Possibilities

BEAT 1 — The Noise
Purpose
Introduce the emotional conflict.
Visual
A young woman rides on the back of a motorcycle through the Miami skyline at night.

BEAT 2 — The Mind Begins to Wander
Purpose
Show how the mind escapes reality.

BEAT 3 — Endless Possibilities

BEAT 4 — The Breaking Point

BEAT 5 — Wisdom Appears

BEAT 6 — The Choice

BEAT 7 — The Revelation

BEAT 8 — The Promise
`;

const VISUAL_BIBLE = `ASTROSEER — VISUAL BIBLE
Overall Philosophy
Reality slowly dissolves into myth.

1. CINEMATOGRAPHY
Reference
Dune
Arrival
Blade Runner 2049

2. LIGHTING
Miami
Blue.
Neon.

4. COLOR PALETTE
Miami
Blue
Cyan
`;

const TREATMENT = `ASTROSEER
Treatment
The film opens in motion.
Not with action, but with momentum.
A motorcycle glides effortlessly through the Miami night.
On the back of the motorcycle sits a young woman.
She isn't admiring the skyline. Her mind wanders through the lighting of a thousand cities.
`;

const SCREENPLAY = `FADE IN:

INT. KITCHEN - NIGHT

A woman stands at the counter.

EXT. STREET - DAY

She walks alone.
`;

describe('classifyDocumentShape', () => {
    it('recognizes the beatsheet: 8 beats, titles in order', () => {
        const r = classifyDocumentShape(BEATSHEET);
        expect(r.shape).toBe('beatsheet');
        if (r.shape === 'beatsheet') {
            expect(r.beatCount).toBe(8);
            expect(r.beatTitles[0]).toBe('The Noise');
            expect(r.beatTitles[7]).toBe('The Promise');
        }
    });

    it('recognizes the visual bible by its ALL-CAPS sections', () => {
        const r = classifyDocumentShape(VISUAL_BIBLE);
        expect(r.shape).toBe('visual-bible');
        if (r.shape === 'visual-bible') {
            expect(r.sections).toContain('CINEMATOGRAPHY');
            expect(r.sections).toContain('COLOR PALETTE');
        }
    });

    it('recognizes a screenplay by INT./EXT. headings', () => {
        const r = classifyDocumentShape(SCREENPLAY);
        expect(r.shape).toBe('screenplay');
    });

    it('classifies the treatment as prose (even when it mentions "lighting")', () => {
        expect(classifyDocumentShape(TREATMENT).shape).toBe('prose');
    });

    it('is deterministic: same input, same output', () => {
        expect(classifyDocumentShape(BEATSHEET)).toEqual(classifyDocumentShape(BEATSHEET));
    });
});
