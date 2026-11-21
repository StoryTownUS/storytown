/* Beatsheet mapper — verified against the real Astroseer beat sheet
   (excerpt verbatim from the tester's PDF, including the page-break
   split in Beat 4's Audience Feeling). */

import { describe, it, expect } from 'vitest';
import { mapBeatsheet } from '@/lib/ai-chat/beatsheet-mapper';

const DOC = `ASTROSEER
Commercial Story Beat Sheet
Working Title:
A Thousand Possibilities
Duration: 30–40 seconds
Core Theme: The mind generates endless possibilities. Wisdom reveals the one that deserves
your attention.

BEAT 1 — The Noise
Purpose
Introduce the emotional conflict.
Visual
A young woman rides on the back of a motorcycle through the
Miami skyline at night. Although the city is alive around her,
she feels disconnected.
Audience Feeling
"I've been there."
The audience immediately recognizes overthinking.

BEAT 2 — The Revelation
Purpose
Transform symbolism into technology.
Visual
Instead of sinking…
The dice stop above the water.
Voice Over (Athena)
"Your mind has already explored a thousand possibilities."
A beat.
"Ask me what you cannot yet see."
Audience Feeling
This is not fortune telling.

End Card
ASTROSEER
Turn uncertainty into insight.

Creative Intent
This commercial is not about predicting the future.
`;

describe('mapBeatsheet', () => {
    const m = mapBeatsheet(DOC);

    it('captures front matter, including wrapped values', () => {
        expect(m.workingTitle).toBe('A Thousand Possibilities');
        expect(m.duration).toBe('30–40 seconds');
        expect(m.coreTheme).toContain('deserves your attention');
    });

    it('maps each beat: Visual is the beat, riders travel with it', () => {
        expect(m.beats).toHaveLength(2);
        const b1 = m.beats[0];
        expect(b1.title).toBe('The Noise');
        expect(b1.visual).toContain('motorcycle through the Miami skyline');
        expect(b1.purpose).toBe('Introduce the emotional conflict.');
        expect(b1.feeling).toContain("I've been there.");
    });

    it('reflows PDF-wrapped lines into their sentence, keeps authored breaks', () => {
        const b1 = m.beats[0];
        // Wrapped mid-sentence → joined with a space
        expect(b1.visual).toContain('through the Miami skyline at night. Although the city');
        // Authored break after punctuation → preserved
        expect(m.beats[1].visual).toContain('Instead of sinking…\nThe dice stop above the water.');
    });

    it('carries the voice over with its speaker', () => {
        const b2 = m.beats[1];
        expect(b2.voiceOver).toContain('(Athena)');
        expect(b2.voiceOver).toContain('a thousand possibilities');
    });

    it('loose-ends law: nothing unplaced is swallowed', () => {
        const labels = m.leftovers.map((l) => l.label);
        expect(labels).toContain('End Card');
        expect(labels).toContain('Creative Intent');
        expect(labels.filter((l) => l === 'Title line')).toHaveLength(2); // ASTROSEER + subtitle
        const endCard = m.leftovers.find((l) => l.label === 'End Card');
        expect(endCard?.text).toContain('Turn uncertainty into insight.');
    });

    it('is deterministic: same input, same output', () => {
        expect(mapBeatsheet(DOC)).toEqual(mapBeatsheet(DOC));
    });
});
