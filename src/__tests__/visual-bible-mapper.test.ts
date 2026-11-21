/* Visual bible mapper — verified against the real Astroseer visual
   bible (excerpts verbatim from the tester's PDF). Subjects anchor to
   the caller-provided live entity names; matching is fuzzy but shown. */

import { describe, it, expect } from 'vitest';
import { mapVisualBible, looksLikeSameName } from '@/lib/ai-chat/visual-bible-mapper';

const DOC = `ASTROSEER — VISUAL BIBLE
Overall Philosophy
Reality slowly dissolves into myth.
Nothing feels magical.

1. CINEMATOGRAPHY
Reference
Dune
Arrival
Blade Runner 2049
Characteristics:
Slow camera movements
Long lenses

2. LIGHTING
The lighting tells the emotional journey.
Miami
Blue.
Neon.
Cold.
Athena
Never spotlighted.
She simply exists inside perfect natural light.

4. COLOR PALETTE
Miami
Blue
Cyan
Chrome
Black
Beijing
Deep reds
Warm wood
Lantern light
Hospital
White
Soft green

5. COSTUME
The woman
Very contemporary.
Simple.
Athena
Inspired by classical Greece.

6. EDITING RHYTHM
Beginning:
2–3 second shots.
Then everything blends.
`;

const KNOWN = ['Miami Highway', 'Old Beijing', 'Operating Room', 'WOMAN', 'ATHENA'];

describe('mapVisualBible', () => {
    const m = mapVisualBible(DOC, KNOWN);

    it('captures philosophy and references', () => {
        expect(m.philosophy).toContain('Reality slowly dissolves into myth.');
        expect(m.references).toEqual(['Dune', 'Arrival', 'Blade Runner 2049']);
        expect(m.cinematography).toContain('Slow camera movements');
    });

    it('gathers each subject across sections', () => {
        const miami = m.subjects.find((s) => s.name === 'Miami')!;
        expect(miami.look.join(' ')).toContain('Blue. Neon. Cold.');
        expect(miami.look.join(' ')).toContain('Chrome Black');
        const athena = m.subjects.find((s) => s.name === 'Athena')!;
        expect(athena.look.some((l) => l.startsWith('Costume:'))).toBe(true);
    });

    it('recognizes known entity names as palette headers (Beijing)', () => {
        const beijing = m.subjects.find((s) => s.name === 'Beijing')!;
        expect(beijing.look.join(' ')).toContain('Deep reds Warm wood Lantern light');
    });

    it('unknown palette subjects become new-subject proposals (Hospital)', () => {
        const hospital = m.subjects.find((s) => s.name === 'Hospital')!;
        expect(hospital.look.join(' ')).toContain('White Soft green');
    });

    it('global sections go to globals, intro prose to leftovers', () => {
        expect(m.globals.map((g) => g.label)).toContain('Editing Rhythm');
        expect(m.leftovers.some((l) => l.text.includes('lighting tells the emotional journey'))).toBe(true);
    });

    it('is deterministic', () => {
        expect(mapVisualBible(DOC, KNOWN)).toEqual(mapVisualBible(DOC, KNOWN));
    });
});

describe('looksLikeSameName', () => {
    it('matches containment and word prefixes, rejects strangers', () => {
        expect(looksLikeSameName('Miami', 'Miami Highway')).toBe(true);
        expect(looksLikeSameName('Andalusia', 'Andalusian Country Road')).toBe(true);
        expect(looksLikeSameName('The woman', 'WOMAN')).toBe(true);
        expect(looksLikeSameName('Athena', 'ATHENA')).toBe(true);
        expect(looksLikeSameName('Hospital', 'Operating Room')).toBe(false);
        expect(looksLikeSameName('London', 'Old Beijing')).toBe(false);
    });
});
